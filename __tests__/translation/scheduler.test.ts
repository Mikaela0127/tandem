import {
  createScheduler,
  requestTimeoutMs,
  RETRY_AFTER_MAX_MS,
  Scheduler,
  SchedulerJob,
  SchedulerState,
} from '../../main/translation/scheduler';
import { BatchResult, ErrorKind, TranslationError } from '../../main/translation/providers/types';

// ---------------------------------------------------------------------------
// Test harness: a fake clock with injected timers (no real timers anywhere).

const START = 1_700_000_000_000;

async function flush(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

// `t` is elapsed (monotonic) time, which drives the timers as real setTimeout does;
// `now()` is the wall clock, which jumpWall() can move without firing any timer.
function fakeClock() {
  let t = START;
  let wallOffset = 0;
  let nextId = 1;
  let timers: { id: number; at: number; fn: () => void }[] = [];
  return {
    now: () => t + wallOffset,
    // A manual clock change or an NTP correction: the wall clock jumps, timers do not.
    jumpWall(ms: number) {
      wallOffset += ms;
    },
    setTimer: (fn: () => void, ms: number): unknown => {
      const id = nextId++;
      timers.push({ id, at: t + Math.max(0, ms), fn });
      return id;
    },
    clearTimer: (h: unknown) => {
      timers = timers.filter(x => x.id !== h);
    },
    // Moves time forward, firing due timers in order and flushing promises between.
    async advance(ms: number) {
      const end = t + ms;
      for (;;) {
        await flush();
        timers.sort((a, b) => a.at - b.at || a.id - b.id);
        const next = timers[0];
        if (!next || next.at > end) break;
        timers.shift();
        t = Math.max(t, next.at);
        next.fn();
      }
      t = end;
      await flush();
    },
    pendingTimers: () => timers.length,
  };
}

type Clock = ReturnType<typeof fakeClock>;

interface Call {
  signal: AbortSignal;
  resolve: (r: BatchResult) => void;
  reject: (e: unknown) => void;
}

// A job whose every run() call is recorded and settled by the test.
function job(key: string, over: Partial<SchedulerJob> = {}) {
  const calls: Call[] = [];
  const j: SchedulerJob = {
    key,
    chapterId: 'ch1',
    priority: 0,
    sourceChars: 100,
    run: (signal: AbortSignal) =>
      new Promise<BatchResult>((resolve, reject) => calls.push({ signal, resolve, reject })),
    ...over,
  };
  return { job: j, calls };
}

function result(model = 'm'): BatchResult {
  return { translations: new Map([[0, '译文']]), finish: 'complete', model };
}

type Tracked<T> = { status: 'pending' | 'fulfilled' | 'rejected'; value?: T; error?: any };

function track<T>(p: Promise<T>): Tracked<T> {
  const r: Tracked<T> = { status: 'pending' };
  p.then(
    v => {
      r.status = 'fulfilled';
      r.value = v;
    },
    e => {
      r.status = 'rejected';
      r.error = e;
    },
  );
  return r;
}

function make(
  limits: { concurrency: number; rpm: number } = { concurrency: 2, rpm: 6000 },
  random: () => number = () => 0,
): { s: Scheduler; clock: Clock; states: SchedulerState[] } {
  const clock = fakeClock();
  const s = createScheduler({
    limits,
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    random,
  });
  const states: SchedulerState[] = [];
  s.subscribe(st => states.push(st));
  return { s, clock, states };
}

const err = (kind: ErrorKind, init: ConstructorParameters<typeof TranslationError>[1] = {}) =>
  new TranslationError(kind, init);

// Unhandled rejections: Jest fails the test in which one surfaces (a listener on
// `process` inside the test sandbox never sees them). Late results after a cancel or a
// timeout are checked explicitly below: no state change and no leftover timers.

// ---------------------------------------------------------------------------

describe('timeout formula', () => {
  test('30 s plus 15 ms per character, at most 120 s', () => {
    expect(requestTimeoutMs(0)).toBe(30_000);
    expect(requestTimeoutMs(1000)).toBe(45_000);
    expect(requestTimeoutMs(6000)).toBe(120_000);
    expect(requestTimeoutMs(100_000)).toBe(120_000);
    expect(requestTimeoutMs(-5)).toBe(30_000);
    expect(requestTimeoutMs(NaN)).toBe(30_000);
  });
});

describe('concurrency and order', () => {
  test('at most `concurrency` requests in flight', async () => {
    const { s, clock } = make({ concurrency: 2, rpm: 6000 });
    const jobs = [1, 2, 3, 4, 5].map(i => job(`k${i}`));
    const tracked = jobs.map(j => track(s.submit(j.job)));
    await clock.advance(0);
    expect(jobs.map(j => j.calls.length)).toEqual([1, 1, 0, 0, 0]);
    jobs[0].calls[0].resolve(result());
    await clock.advance(0);
    expect(tracked[0].status).toBe('fulfilled');
    expect(jobs.map(j => j.calls.length)).toEqual([1, 1, 1, 0, 0]);
  });

  test('lower priority number first, FIFO within a priority', async () => {
    const { s, clock } = make({ concurrency: 1, rpm: 6000 });
    const order: string[] = [];
    const mk = (key: string, priority: number) => {
      const j = job(key, { priority });
      const run = j.job.run;
      j.job.run = sig => {
        order.push(key);
        return run(sig);
      };
      return j;
    };
    const jobs = [mk('a', 5), mk('b', 1), mk('c', 5), mk('d', 0), mk('e', 1)];
    jobs.forEach(j => track(s.submit(j.job)));
    for (let i = 0; i < jobs.length; i++) {
      // Past the burst of 3, each request waits for a token (rpm 6000: 10 ms).
      await clock.advance(10);
      const running = jobs.find(j => j.calls.length === 1 && !(j as any).done);
      (running as any).done = true;
      running!.calls[0].resolve(result());
    }
    await clock.advance(0);
    expect(order).toEqual(['d', 'b', 'e', 'a', 'c']);
  });

  test('jobs submitted in one tick are ordered by priority before dispatch', async () => {
    const { s, clock } = make({ concurrency: 1, rpm: 6000 });
    const low = job('low', { priority: 9 });
    const high = job('high', { priority: 0 });
    track(s.submit(low.job));
    track(s.submit(high.job));
    await clock.advance(0);
    expect(high.calls).toHaveLength(1);
    expect(low.calls).toHaveLength(0);
  });
});

describe('token bucket', () => {
  test('burst of 3, then rpm pacing', async () => {
    const { s, clock } = make({ concurrency: 10, rpm: 60 });
    const jobs = Array.from({ length: 6 }, (_, i) => job(`k${i}`));
    jobs.forEach(j => track(s.submit(j.job)));
    await clock.advance(0);
    const started = () => jobs.filter(j => j.calls.length > 0).length;
    expect(started()).toBe(3);
    await clock.advance(999);
    expect(started()).toBe(3);
    await clock.advance(1);
    expect(started()).toBe(4);
    await clock.advance(1000);
    expect(started()).toBe(5);
    await clock.advance(1000);
    expect(started()).toBe(6);
  });

  test('slow rpm: one request every 60/rpm seconds after the burst', async () => {
    const { s, clock } = make({ concurrency: 10, rpm: 6 });
    const jobs = Array.from({ length: 5 }, (_, i) => job(`k${i}`));
    jobs.forEach(j => track(s.submit(j.job)));
    await clock.advance(0);
    const started = () => jobs.filter(j => j.calls.length > 0).length;
    expect(started()).toBe(3);
    await clock.advance(9_999);
    expect(started()).toBe(3);
    await clock.advance(1);
    expect(started()).toBe(4);
  });

  test('rpm below the burst size caps the burst', async () => {
    const { s, clock } = make({ concurrency: 10, rpm: 1 });
    const jobs = Array.from({ length: 3 }, (_, i) => job(`k${i}`));
    jobs.forEach(j => track(s.submit(j.job)));
    await clock.advance(0);
    expect(jobs.filter(j => j.calls.length > 0)).toHaveLength(1);
    jobs[0].calls[0].resolve(result());
    await clock.advance(59_999);
    expect(jobs.filter(j => j.calls.length > 0)).toHaveLength(1);
    await clock.advance(1);
    expect(jobs.filter(j => j.calls.length > 0)).toHaveLength(2);
  });
});

describe('timeout', () => {
  test('aborts the request itself and reports timeout, not aborted', async () => {
    const { s, clock } = make({ concurrency: 1, rpm: 6000 });
    // The adapter turns the abort into an 'aborted' error, as errorFromThrown would
    // when the signal carries no reason.
    const calls: AbortSignal[] = [];
    const j: SchedulerJob = {
      key: 'k',
      chapterId: 'c',
      priority: 0,
      sourceChars: 1000,
      run: signal =>
        new Promise<BatchResult>((_res, rej) => {
          calls.push(signal);
          signal.addEventListener('abort', () => rej(err('aborted')));
        }),
    };
    const t = track(s.submit(j));
    await clock.advance(44_999);
    expect(calls).toHaveLength(1);
    expect(calls[0].aborted).toBe(false);
    await clock.advance(1);
    expect(calls[0].aborted).toBe(true);
    // Timeouts are retried twice (after 1 s and 2 s), each with its own timeout.
    await clock.advance(1_000);
    expect(calls).toHaveLength(2);
    await clock.advance(45_000 + 2_000);
    expect(calls).toHaveLength(3);
    await clock.advance(45_000);
    expect(t.status).toBe('rejected');
    expect(t.error).toBeInstanceOf(TranslationError);
    expect(t.error.kind).toBe('timeout');
    expect(s.state()).toEqual({ status: 'running' });
  });

  test('a request that ignores its signal still frees its slot at the timeout', async () => {
    const { s, clock, states } = make({ concurrency: 1, rpm: 6000 });
    const stuck = job('stuck', { sourceChars: 0 });
    const next = job('next', { priority: 1 });
    const t = track(s.submit(stuck.job));
    track(s.submit(next.job));
    await clock.advance(30_000);
    expect(next.calls).toHaveLength(1);
    // The late resolution of the timed-out attempt goes nowhere and throws nothing.
    stuck.calls[0].resolve(result());
    await clock.advance(0);
    expect(t.status).toBe('pending'); // waiting for its retry
    expect(next.calls).toHaveLength(1);
    expect(states).toEqual([]);
    // Finishing everything leaves no timer behind.
    next.calls[0].resolve(result());
    await clock.advance(1_000);
    stuck.calls[1].resolve(result());
    await clock.advance(0);
    expect(t.status).toBe('fulfilled');
    expect(clock.pendingTimers()).toBe(0);
  });

  test('timeout is capped at 120 s', async () => {
    const { s, clock } = make({ concurrency: 1, rpm: 6000 });
    const big = job('big', { sourceChars: 50_000 });
    track(s.submit(big.job));
    await clock.advance(119_999);
    expect(big.calls[0].signal.aborted).toBe(false);
    await clock.advance(1);
    expect(big.calls[0].signal.aborted).toBe(true);
  });
});

describe('retries', () => {
  test.each<[string, TranslationError | Error, ErrorKind]>([
    ['network', err('network'), 'network'],
    ['overloaded (503)', err('overloaded', { status: 503 }), 'overloaded'],
    ['overloaded (529)', err('overloaded', { status: 529 }), 'overloaded'],
    ['timeout (408)', err('timeout', { status: 408 }), 'timeout'],
    ['thrown TypeError (React Native fetch failure)', new TypeError('Network request failed'), 'network'],
    ['thrown TypeError (whatwg-fetch failure)', new TypeError('Failed to fetch'), 'network'],
  ])('%s: retried after 1 s and 2 s, then rejected', async (_name, failure, kind) => {
    const { s, clock } = make({ concurrency: 1, rpm: 6000 });
    const j = job('k');
    const t = track(s.submit(j.job));
    await clock.advance(0);
    j.calls[0].reject(failure);
    await clock.advance(999);
    expect(j.calls).toHaveLength(1);
    await clock.advance(1);
    expect(j.calls).toHaveLength(2);
    j.calls[1].reject(failure);
    await clock.advance(1_999);
    expect(j.calls).toHaveLength(2);
    await clock.advance(1);
    expect(j.calls).toHaveLength(3);
    j.calls[2].reject(failure);
    await clock.advance(10_000);
    expect(j.calls).toHaveLength(3);
    expect(t.status).toBe('rejected');
    expect(t.error).toBeInstanceOf(TranslationError);
    expect(t.error.kind).toBe(kind);
    if (failure instanceof TranslationError) expect(t.error).toBe(failure);
    else expect(t.error.providerMessage).toBeUndefined();
    expect(s.state()).toEqual({ status: 'running' });
  });

  test('a retry that succeeds resolves the job', async () => {
    const { s, clock } = make();
    const j = job('k');
    const t = track(s.submit(j.job));
    await clock.advance(0);
    j.calls[0].reject(err('overloaded', { status: 502 }));
    await clock.advance(1_000);
    j.calls[1].resolve(result('ok'));
    await clock.advance(0);
    expect(t.status).toBe('fulfilled');
    expect(t.value!.model).toBe('ok');
  });

  test('jitter adds up to 10%', async () => {
    const { s, clock } = make({ concurrency: 1, rpm: 6000 }, () => 0.5);
    const j = job('k');
    track(s.submit(j.job));
    await clock.advance(0);
    j.calls[0].reject(err('network'));
    await clock.advance(1_049);
    expect(j.calls).toHaveLength(1);
    await clock.advance(1);
    expect(j.calls).toHaveLength(2);
    j.calls[1].reject(err('network'));
    await clock.advance(2_099);
    expect(j.calls).toHaveLength(2);
    await clock.advance(1);
    expect(j.calls).toHaveLength(3);
  });

  test('a job waiting to retry does not block other jobs', async () => {
    const { s, clock } = make({ concurrency: 1, rpm: 6000 });
    const a = job('a');
    const b = job('b', { priority: 5 });
    track(s.submit(a.job));
    track(s.submit(b.job));
    await clock.advance(0);
    a.calls[0].reject(err('network'));
    await clock.advance(0);
    expect(b.calls).toHaveLength(1);
  });

  test.each<ErrorKind>(['refusal', 'content_filter', 'bad_output', 'context_length', 'aborted'])(
    '%s: not retried and the queue keeps running',
    async kind => {
      const { s, clock } = make({ concurrency: 1, rpm: 6000 });
      const a = job('a');
      const b = job('b', { priority: 1 });
      const ta = track(s.submit(a.job));
      const tb = track(s.submit(b.job));
      await clock.advance(0);
      a.calls[0].reject(err(kind));
      await clock.advance(10_000);
      expect(a.calls).toHaveLength(1);
      expect(ta.status).toBe('rejected');
      expect(ta.error.kind).toBe(kind);
      expect(b.calls).toHaveLength(1);
      b.calls[0].resolve(result());
      await clock.advance(0);
      expect(tb.status).toBe('fulfilled');
      expect(s.state()).toEqual({ status: 'running' });
    },
  );

  test('a synchronous throw from run is handled', async () => {
    const { s, clock } = make();
    const t = track(
      s.submit({
        key: 'k',
        chapterId: 'c',
        priority: 0,
        sourceChars: 1,
        run: () => {
          throw err('bad_output');
        },
      }),
    );
    await clock.advance(0);
    expect(t.status).toBe('rejected');
    expect(t.error.kind).toBe('bad_output');
  });

  test.each<[string, unknown]>([
    ['a TypeError from an adapter bug', new TypeError("Cannot read properties of undefined (reading 'foo')")],
    ['an Error whose text carries a header value', new Error('Invalid header value: Bearer sk-test-123')],
    ['a thrown string', 'sk-test-123'],
    ['undefined', undefined],
  ])('%s: not retried, rejected as bad_output without the raw message', async (_name, thrown) => {
    const { s, clock } = make({ concurrency: 1, rpm: 6000 });
    const j = job('k');
    const t = track(s.submit(j.job));
    await clock.advance(0);
    j.calls[0].reject(thrown);
    await clock.advance(10_000);
    expect(j.calls).toHaveLength(1);
    expect(t.error).toBeInstanceOf(TranslationError);
    expect(t.error.kind).toBe('bad_output');
    expect(t.error.providerMessage).toBe('Unexpected error in the translation request');
    expect(JSON.stringify([t.error.message, t.error.providerMessage])).not.toMatch(/sk-test|foo/);
    expect(s.state()).toEqual({ status: 'running' });
  });

  test('thrown AbortError and TimeoutError keep their meaning', async () => {
    const { s, clock } = make({ concurrency: 2, rpm: 6000 });
    const a = job('a');
    const b = job('b');
    const ta = track(s.submit(a.job));
    track(s.submit(b.job));
    await clock.advance(0);
    a.calls[0].reject(Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' }));
    b.calls[0].reject(Object.assign(new Error('signal timed out'), { name: 'TimeoutError' }));
    await clock.advance(1_000);
    expect(ta.error.kind).toBe('aborted');
    expect(a.calls).toHaveLength(1);
    expect(b.calls).toHaveLength(2); // a timeout is retried
  });
});

describe('stop errors', () => {
  test.each<[ErrorKind, number | undefined]>([
    ['auth', 401],
    ['auth', 403],
    ['payment', 402],
    ['payment', 429], // e.g. insufficient balance answered with 429
    ['bad_request', 400],
    ['not_found', 404],
  ])('%s (%s): never retried, queue stops until resume()', async (kind, status) => {
    const { s, clock, states } = make({ concurrency: 1, rpm: 6000 });
    const a = job('a');
    const b = job('b', { priority: 1 });
    const ta = track(s.submit(a.job));
    const tb = track(s.submit(b.job));
    await clock.advance(0);
    const e = err(kind, { status });
    a.calls[0].reject(e);
    await clock.advance(60_000);
    expect(a.calls).toHaveLength(1);
    expect(b.calls).toHaveLength(0);
    expect(ta.error).toBe(e);
    expect(tb.status).toBe('rejected');
    expect(tb.error).toBe(e);
    expect(s.state()).toEqual({ status: 'stopped', error: e });
    expect(states[states.length - 1]).toEqual({ status: 'stopped', error: e });

    const tc = track(s.submit(job('c').job));
    await clock.advance(0);
    expect(tc.status).toBe('rejected');
    expect(tc.error).toBe(e);

    s.resume();
    expect(s.state()).toEqual({ status: 'running' });
    const d = job('d');
    const td = track(s.submit(d.job));
    await clock.advance(0);
    d.calls[0].resolve(result());
    await clock.advance(0);
    expect(td.status).toBe('fulfilled');
  });

  test('in-flight jobs finishing after a stop still return their results', async () => {
    const { s, clock } = make({ concurrency: 2, rpm: 6000 });
    const a = job('a');
    const b = job('b');
    track(s.submit(a.job));
    const tb = track(s.submit(b.job));
    await clock.advance(0);
    a.calls[0].reject(err('auth', { status: 401 }));
    await clock.advance(0);
    b.calls[0].resolve(result());
    await clock.advance(0);
    expect(tb.status).toBe('fulfilled');
    expect(s.state().status).toBe('stopped');
  });

  test('a retryable failure while stopped rejects with the stop error', async () => {
    const { s, clock } = make({ concurrency: 2, rpm: 6000 });
    const a = job('a');
    const b = job('b');
    track(s.submit(a.job));
    const tb = track(s.submit(b.job));
    await clock.advance(0);
    const stop = err('payment', { status: 402 });
    a.calls[0].reject(stop);
    await clock.advance(0);
    b.calls[0].reject(err('network'));
    await clock.advance(5_000);
    expect(b.calls).toHaveLength(1);
    expect(tb.error).toBe(stop);
  });
});

describe('quota', () => {
  test('rejects queued and new jobs until resetAt, then runs again', async () => {
    const { s, clock, states } = make({ concurrency: 1, rpm: 6000 });
    const resetAt = START + 3_600_000;
    const q = err('quota', { status: 429, resetAt });
    const a = job('a');
    const b = job('b', { priority: 1 });
    const ta = track(s.submit(a.job));
    const tb = track(s.submit(b.job));
    await clock.advance(0);
    a.calls[0].reject(q);
    await clock.advance(0);
    expect(ta.error).toBe(q);
    expect(tb.error).toBe(q);
    expect(a.calls).toHaveLength(1);
    expect(b.calls).toHaveLength(0);
    expect(s.state()).toEqual({ status: 'quota', resetAt, error: q });

    const tc = track(s.submit(job('c').job));
    await clock.advance(0);
    expect(tc.error).toBe(q);

    await clock.advance(3_600_000 - 1);
    expect(s.state().status).toBe('quota');
    await clock.advance(1);
    // The reset timer turned the queue back on and told the subscribers.
    expect(states[states.length - 1]).toEqual({ status: 'running' });
    const d = job('d');
    const td = track(s.submit(d.job));
    await clock.advance(0);
    d.calls[0].resolve(result());
    await clock.advance(0);
    expect(td.status).toBe('fulfilled');
  });

  test('unknown resetAt stays until resume()', async () => {
    const { s, clock } = make({ concurrency: 1, rpm: 6000 });
    const q = err('quota', { status: 403, code: '403001' });
    const a = job('a');
    track(s.submit(a.job));
    await clock.advance(0);
    a.calls[0].reject(q);
    await clock.advance(40 * 24 * 3_600_000);
    expect(s.state()).toEqual({ status: 'quota', error: q });
    const tb = track(s.submit(job('b').job));
    await clock.advance(0);
    expect(tb.error).toBe(q);
    s.resume();
    expect(s.state()).toEqual({ status: 'running' });
    const c = job('c');
    track(s.submit(c.job));
    await clock.advance(0);
    expect(c.calls).toHaveLength(1);
  });

  test('jobs waiting for a retry are rejected by a quota error', async () => {
    const { s, clock } = make({ concurrency: 2, rpm: 6000 });
    const a = job('a');
    const b = job('b');
    track(s.submit(a.job));
    const tb = track(s.submit(b.job));
    await clock.advance(0);
    b.calls[0].reject(err('network'));
    await clock.advance(0);
    const q = err('quota', { resetAt: START + 1_000_000 });
    a.calls[0].reject(q);
    await clock.advance(5_000);
    expect(b.calls).toHaveLength(1);
    expect(tb.error).toBe(q);
  });

  test('a stop error overrides quota', async () => {
    const { s, clock } = make({ concurrency: 2, rpm: 6000 });
    const a = job('a');
    const b = job('b');
    track(s.submit(a.job));
    track(s.submit(b.job));
    await clock.advance(0);
    a.calls[0].reject(err('quota'));
    await clock.advance(0);
    const auth = err('auth', { status: 401 });
    b.calls[0].reject(auth);
    await clock.advance(0);
    expect(s.state()).toEqual({ status: 'stopped', error: auth });
  });
});

describe('rate limits (429)', () => {
  test('Retry-After pauses the whole queue; one request probes before the rest resume', async () => {
    const { s, clock, states } = make({ concurrency: 2, rpm: 6000 });
    const jobs = ['a', 'b', 'c', 'd'].map((k, i) => job(k, { priority: i }));
    const tracked = jobs.map(j => track(s.submit(j.job)));
    await clock.advance(0);
    expect(jobs.map(j => j.calls.length)).toEqual([1, 1, 0, 0]);
    jobs[0].calls[0].reject(err('rate_limit', { status: 429, retryAfterMs: 7_000 }));
    await clock.advance(0);
    expect(s.state()).toEqual({ status: 'paused', until: START + 7_000 });
    expect(states).toContainEqual({ status: 'paused', until: START + 7_000 });
    // b finishes during the pause: its result is returned, but nothing new starts.
    jobs[1].calls[0].resolve(result());
    await clock.advance(6_999);
    expect(tracked[1].status).toBe('fulfilled');
    expect(jobs.map(j => j.calls.length)).toEqual([1, 1, 0, 0]);
    await clock.advance(1);
    expect(s.state()).toEqual({ status: 'running' });
    // Exactly one probe: the requeued job a (oldest at the best priority).
    expect(jobs.map(j => j.calls.length)).toEqual([2, 1, 0, 0]);
    await clock.advance(5_000);
    expect(jobs.map(j => j.calls.length)).toEqual([2, 1, 0, 0]);
    jobs[0].calls[1].resolve(result());
    await clock.advance(0);
    expect(tracked[0].status).toBe('fulfilled');
    // Concurrency was halved from 2 to 1.
    expect(jobs.map(j => j.calls.length)).toEqual([2, 1, 1, 0]);
  });

  test('without Retry-After: 5 s doubling per consecutive pause, stop after 5 pauses', async () => {
    const { s, clock, states } = make({ concurrency: 1, rpm: 6000 });
    const a = job('a');
    const other = job('other', { priority: 1 });
    const ta = track(s.submit(a.job));
    const tOther = track(s.submit(other.job));
    await clock.advance(0);
    const expected = [5_000, 10_000, 20_000, 40_000, 80_000];
    for (let i = 0; i < expected.length; i++) {
      const start = clock.now();
      a.calls[i].reject(err('rate_limit', { status: 429 }));
      await clock.advance(0);
      expect(s.state()).toEqual({ status: 'paused', until: start + expected[i] });
      await clock.advance(expected[i] - 1);
      expect(a.calls).toHaveLength(i + 1);
      await clock.advance(1);
      expect(a.calls).toHaveLength(i + 2); // the probe
      expect(other.calls).toHaveLength(0);
    }
    const last = err('rate_limit', { status: 429 });
    a.calls[5].reject(last);
    await clock.advance(0);
    expect(s.state()).toEqual({ status: 'stopped', error: last });
    expect(ta.error).toBe(last);
    expect(tOther.error).toBe(last);
    expect(states.filter(x => x.status === 'paused')).toHaveLength(5);
    const tNew = track(s.submit(job('new').job));
    await clock.advance(0);
    expect(tNew.error).toBe(last);

    // resume(): running again, and one request probes first.
    s.resume();
    const x = job('x');
    const y = job('y');
    track(s.submit(x.job));
    track(s.submit(y.job));
    await clock.advance(0);
    expect(x.calls).toHaveLength(1);
    expect(y.calls).toHaveLength(0);
    x.calls[0].resolve(result());
    await clock.advance(0);
    expect(y.calls).toHaveLength(1);
  });

  test('a success resets the consecutive pause count', async () => {
    const { s, clock } = make({ concurrency: 1, rpm: 6000 });
    const a = job('a');
    track(s.submit(a.job));
    await clock.advance(0);
    a.calls[0].reject(err('rate_limit'));
    await clock.advance(5_000);
    a.calls[1].reject(err('rate_limit'));
    await clock.advance(0);
    expect(s.state()).toEqual({ status: 'paused', until: clock.now() + 10_000 });
    await clock.advance(10_000);
    a.calls[2].resolve(result());
    await clock.advance(0);
    const b = job('b');
    track(s.submit(b.job));
    await clock.advance(0);
    b.calls[0].reject(err('rate_limit'));
    await clock.advance(0);
    expect(s.state()).toEqual({ status: 'paused', until: clock.now() + 5_000 });
  });

  test('429s from requests sent before the pause do not count as new pauses', async () => {
    const { s, clock } = make({ concurrency: 3, rpm: 6000 });
    const jobs = ['a', 'b', 'c'].map(k => job(k));
    jobs.forEach(j => track(s.submit(j.job)));
    await clock.advance(0);
    expect(jobs.map(j => j.calls.length)).toEqual([1, 1, 1]);
    jobs[0].calls[0].reject(err('rate_limit'));
    await clock.advance(0);
    expect(s.state()).toEqual({ status: 'paused', until: START + 5_000 });
    jobs[1].calls[0].reject(err('rate_limit'));
    jobs[2].calls[0].reject(err('rate_limit', { retryAfterMs: 8_000 }));
    await clock.advance(0);
    // Not doubled; a longer Retry-After from the same burst extends the pause.
    expect(s.state()).toEqual({ status: 'paused', until: START + 8_000 });
    await clock.advance(8_000);
    expect(jobs.map(j => j.calls.length)).toEqual([2, 1, 1]); // one probe
  });

  test('a Retry-After over 15 minutes pauses for 15 minutes, also from the same burst', async () => {
    const { s, clock } = make({ concurrency: 2, rpm: 6000 });
    const jobs = ['a', 'b'].map(k => job(k));
    jobs.forEach(j => track(s.submit(j.job)));
    await clock.advance(0);
    expect(RETRY_AFTER_MAX_MS).toBe(900_000);
    jobs[0].calls[0].reject(err('rate_limit', { status: 429, retryAfterMs: 2 * 3_600_000 }));
    await clock.advance(0);
    expect(s.state()).toEqual({ status: 'paused', until: START + RETRY_AFTER_MAX_MS });
    // A request sent before the pause may extend it, but by no more than the cap.
    await clock.advance(1_000);
    jobs[1].calls[0].reject(err('rate_limit', { status: 429, retryAfterMs: 86_400_000 }));
    await clock.advance(0);
    expect(s.state()).toEqual({ status: 'paused', until: START + 1_000 + RETRY_AFTER_MAX_MS });
    await clock.advance(RETRY_AFTER_MAX_MS - 1);
    expect(jobs.map(j => j.calls.length)).toEqual([1, 1]);
    await clock.advance(1);
    expect(s.state()).toEqual({ status: 'running' });
    expect(jobs.map(j => j.calls.length)).toEqual([2, 1]); // one probe
  });

  test('the probe hitting 429 again starts a longer pause', async () => {
    const { s, clock } = make({ concurrency: 2, rpm: 6000 });
    const a = job('a');
    const b = job('b', { priority: 1 });
    track(s.submit(a.job));
    track(s.submit(b.job));
    await clock.advance(0);
    a.calls[0].reject(err('rate_limit'));
    b.calls[0].reject(err('rate_limit'));
    await clock.advance(5_000);
    expect(a.calls).toHaveLength(2);
    expect(b.calls).toHaveLength(1);
    a.calls[1].reject(err('rate_limit'));
    await clock.advance(0);
    expect(s.state()).toEqual({ status: 'paused', until: clock.now() + 10_000 });
  });

  test.each<'network' | 'aborted' | 'timeout'>(['network', 'aborted', 'timeout'])(
    'a probe ending in %s does not release the queue',
    async kind => {
      const { s, clock } = make({ concurrency: 4, rpm: 1e9 });
      const jobs = ['a', 'b', 'c', 'd', 'e', 'f'].map((k, i) => job(k, { priority: i }));
      const tracked = jobs.map(j => track(s.submit(j.job)));
      const counts = () => jobs.map(j => j.calls.length);
      await clock.advance(0);
      await clock.advance(1);
      expect(counts()).toEqual([1, 1, 1, 1, 0, 0]);
      jobs[0].calls[0].reject(err('rate_limit', { status: 429, retryAfterMs: 1_000 }));
      await clock.advance(0);
      for (const j of jobs.slice(1, 4)) j.calls[0].resolve(result()); // sent before the pause
      await clock.advance(1_000);
      // Concurrency is 2 now, but only the probe (a) is in flight.
      expect(counts()).toEqual([2, 1, 1, 1, 0, 0]);
      if (kind === 'timeout') await clock.advance(requestTimeoutMs(100));
      else jobs[0].calls[1].reject(err(kind));
      await clock.advance(0);
      // Inconclusive: the next request probes, alone.
      expect(counts()).toEqual([2, 1, 1, 1, 1, 0]);
      expect(s.state()).toEqual({ status: 'running' });
      await clock.advance(5_000); // a's retry delay passes; the probe still holds the queue
      expect(counts()).toEqual([2, 1, 1, 1, 1, 0]);
      jobs[4].calls[0].resolve(result());
      await clock.advance(1);
      // The probe succeeded: the rest resume at concurrency 2.
      expect(jobs[5].calls).toHaveLength(1);
      if (kind === 'aborted') {
        expect(tracked[0].error.kind).toBe('aborted');
        expect(jobs[0].calls).toHaveLength(2);
      } else {
        expect(jobs[0].calls).toHaveLength(3);
      }
    },
  );

  test('a success sent before the pause does not reset the pause count', async () => {
    const { s, clock } = make({ concurrency: 2, rpm: 6000 });
    const a = job('a');
    const b = job('b', { priority: 1 });
    const ta = track(s.submit(a.job));
    const tb = track(s.submit(b.job));
    await clock.advance(0);
    a.calls[0].reject(err('rate_limit', { status: 429 }));
    await clock.advance(0);
    b.calls[0].resolve(result()); // sent before the pause, succeeds during it
    await clock.advance(5_000);
    expect(tb.status).toBe('fulfilled');
    const expected = [10_000, 20_000, 40_000, 80_000];
    for (let i = 0; i < expected.length; i++) {
      expect(a.calls).toHaveLength(i + 2); // the probe
      a.calls[i + 1].reject(err('rate_limit', { status: 429 }));
      await clock.advance(0);
      expect(s.state()).toEqual({ status: 'paused', until: clock.now() + expected[i] });
      await clock.advance(expected[i]);
    }
    const last = err('rate_limit', { status: 429 });
    a.calls[5].reject(last);
    await clock.advance(0);
    expect(s.state()).toEqual({ status: 'stopped', error: last });
    expect(ta.error).toBe(last);
  });

  test('resume() while a probe is in flight changes nothing', async () => {
    const { s, clock, states } = make({ concurrency: 4, rpm: 1e9 });
    const jobs = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((k, i) => job(k, { priority: i }));
    jobs.forEach(j => track(s.submit(j.job)));
    const counts = () => jobs.map(j => j.calls.length);
    await clock.advance(0);
    await clock.advance(1);
    jobs[0].calls[0].reject(err('rate_limit', { status: 429, retryAfterMs: 1_000 }));
    await clock.advance(0);
    for (const j of jobs.slice(1, 4)) j.calls[0].resolve(result());
    await clock.advance(1_000);
    expect(counts()).toEqual([2, 1, 1, 1, 0, 0, 0]);
    const seen = states.length;
    s.resume();
    await clock.advance(0);
    expect(counts()).toEqual([2, 1, 1, 1, 0, 0, 0]);
    expect(states).toHaveLength(seen);
    expect(s.state()).toEqual({ status: 'running' });
    jobs[0].calls[1].resolve(result());
    await clock.advance(1);
    expect(counts()).toEqual([2, 1, 1, 1, 1, 1, 0]);
  });

  test('a cancelled probe lets another request probe', async () => {
    const { s, clock } = make({ concurrency: 2, rpm: 6000 });
    const a = job('a', { chapterId: 'ch1' });
    const b = job('b', { chapterId: 'ch2', priority: 1 });
    const c = job('c', { chapterId: 'ch2', priority: 2 });
    track(s.submit(a.job));
    track(s.submit(b.job));
    track(s.submit(c.job));
    await clock.advance(0);
    a.calls[0].reject(err('rate_limit'));
    await clock.advance(0);
    b.calls[0].resolve(result()); // sent before the pause
    await clock.advance(5_000);
    expect([a.calls.length, b.calls.length, c.calls.length]).toEqual([2, 1, 0]);
    s.cancelChapter('ch1');
    await clock.advance(0);
    expect(c.calls).toHaveLength(1); // the new probe
  });

  test('concurrency halves on a pause and recovers one step per 20 successes', async () => {
    const { s, clock } = make({ concurrency: 4, rpm: 1e9 });
    const open: Call[] = [];
    let n = 0;
    let successes = 0;
    const add = (count: number) => {
      for (let i = 0; i < count; i++) {
        const j = job(`k${n++}`);
        const run = j.job.run;
        j.job.run = sig => {
          const p = run(sig);
          open.push(j.calls[j.calls.length - 1]);
          return p;
        };
        track(s.submit(j.job));
      }
    };
    const finishAll = async () => {
      const calls = open.splice(0);
      for (const c of calls) c.resolve(result());
      successes += calls.length;
      await clock.advance(0);
    };
    add(10);
    // Burst of 3; the fourth token follows a moment later.
    await clock.advance(0);
    expect(open).toHaveLength(3);
    await clock.advance(1);
    expect(open).toHaveLength(4);
    // One 429: a pause, then concurrency 2.
    open.shift()!.reject(err('rate_limit', { retryAfterMs: 1_000 }));
    await clock.advance(0);
    await finishAll(); // the other three (sent before the pause) succeed
    expect(open).toHaveLength(0);
    await clock.advance(1_000);
    expect(open).toHaveLength(1); // the probe
    await finishAll();
    await clock.advance(1);
    expect(open).toHaveLength(2);
    add(30);
    // Successes since the cut so far: 3 stale requests + the probe = 4.
    while (successes < 19) {
      open.shift()!.resolve(result());
      successes++;
      await clock.advance(1);
      expect(open).toHaveLength(2);
    }
    open.shift()!.resolve(result()); // the 20th success since the cut
    successes++;
    await clock.advance(1);
    expect(open).toHaveLength(3);
  });

  test('concurrency never drops below 1', async () => {
    const { s, clock } = make({ concurrency: 1, rpm: 6000 });
    const a = job('a');
    const b = job('b', { priority: 1 });
    track(s.submit(a.job));
    track(s.submit(b.job));
    await clock.advance(0);
    a.calls[0].reject(err('rate_limit', { retryAfterMs: 100 }));
    await clock.advance(100);
    a.calls[1].resolve(result());
    await clock.advance(10);
    expect(b.calls).toHaveLength(1);
  });
});

describe('cancellation', () => {
  test("cancelChapter aborts the chapter's queued and in-flight jobs only", async () => {
    const { s, clock } = make({ concurrency: 2, rpm: 6000 });
    const a = job('a', { chapterId: 'ch1' });
    const b = job('b', { chapterId: 'ch2' });
    const c = job('c', { chapterId: 'ch1' });
    const d = job('d', { chapterId: 'ch2' });
    const [ta, tb, tc, td] = [a, b, c, d].map(j => track(s.submit(j.job)));
    await clock.advance(0);
    expect([a, b, c, d].map(j => j.calls.length)).toEqual([1, 1, 0, 0]);
    s.cancelChapter('ch1');
    await clock.advance(0);
    expect(a.calls[0].signal.aborted).toBe(true);
    expect(ta.status).toBe('rejected');
    expect(ta.error).toBeInstanceOf(TranslationError);
    expect(ta.error.kind).toBe('aborted');
    expect(tc.error.kind).toBe('aborted');
    expect(c.calls).toHaveLength(0);
    expect(b.calls[0].signal.aborted).toBe(false);
    // a's slot is free again: d starts.
    expect(d.calls).toHaveLength(1);
    // a's late result goes to nobody and throws nothing; a late rejection neither.
    a.calls[0].resolve(result());
    await clock.advance(0);
    b.calls[0].resolve(result());
    d.calls[0].resolve(result());
    await clock.advance(0);
    expect(tb.status).toBe('fulfilled');
    expect(td.status).toBe('fulfilled');
    expect(ta.error.kind).toBe('aborted');
    expect(s.state()).toEqual({ status: 'running' });
    expect(clock.pendingTimers()).toBe(0);
  });

  test('a cancelled in-flight job that later rejects is not retried', async () => {
    const { s, clock } = make({ concurrency: 1, rpm: 6000 });
    const a = job('a');
    track(s.submit(a.job));
    await clock.advance(0);
    s.cancelChapter('ch1');
    a.calls[0].reject(err('network'));
    await clock.advance(10_000);
    expect(a.calls).toHaveLength(1);
    expect(s.state()).toEqual({ status: 'running' });
    expect(clock.pendingTimers()).toBe(0);
  });

  test('cancelling a job waiting for a retry stops the retry', async () => {
    const { s, clock } = make({ concurrency: 1, rpm: 6000 });
    const a = job('a');
    const t = track(s.submit(a.job));
    await clock.advance(0);
    a.calls[0].reject(err('overloaded', { status: 503 }));
    await clock.advance(0);
    s.cancelChapter('ch1');
    await clock.advance(10_000);
    expect(a.calls).toHaveLength(1);
    expect(t.error.kind).toBe('aborted');
  });

  test('finishSent lets a sent request finish for its onDetachedResult; queued jobs are dropped', async () => {
    const { s, clock } = make({ concurrency: 1, rpm: 6000 });
    const kept: BatchResult[] = [];
    const a = job('a', { onDetachedResult: r => kept.push(r) });
    const b = job('b', { onDetachedResult: r => kept.push(r) });
    const c = job('c', { chapterId: 'ch2' });
    const [ta, tb, tc] = [a, b, c].map(j => track(s.submit(j.job)));
    await clock.advance(0);
    expect([a, b, c].map(j => j.calls.length)).toEqual([1, 0, 0]);
    s.cancelChapter('ch1', { finishSent: true });
    await clock.advance(0);
    // The waiters let go at once; the request itself is not aborted and keeps its slot.
    expect(ta.error.kind).toBe('aborted');
    expect(tb.error.kind).toBe('aborted');
    expect(a.calls[0].signal.aborted).toBe(false);
    expect(c.calls).toHaveLength(0);
    const r = result('late');
    a.calls[0].resolve(r);
    await clock.advance(0);
    expect(kept).toEqual([r]);
    expect(b.calls).toHaveLength(0);
    expect(c.calls).toHaveLength(1);
    c.calls[0].resolve(result());
    await clock.advance(0);
    expect(tc.status).toBe('fulfilled');
    expect(s.state()).toEqual({ status: 'running' });
    expect(clock.pendingTimers()).toBe(0);
  });

  test('the same batch asked for again while its detached request is in flight takes it back', async () => {
    const { s, clock } = make({ concurrency: 2, rpm: 6000 });
    const kept: BatchResult[] = [];
    const a = job('a', { onDetachedResult: r => kept.push(r) });
    track(s.submit(a.job));
    await clock.advance(0);
    s.cancelChapter('ch1', { finishSent: true });
    // The reader came back: the same key from a new session.
    const again = job('a', { chapterId: 'ch1#2' });
    const t = track(s.submit(again.job));
    await clock.advance(0);
    expect(again.calls).toHaveLength(0); // nothing sent a second time
    const r = result('once');
    a.calls[0].resolve(r);
    await clock.advance(0);
    expect(t.status).toBe('fulfilled');
    expect(t.value).toBe(r);
    expect(kept).toEqual([]); // it had a waiter again, so it was not a detached result
    expect(clock.pendingTimers()).toBe(0);
  });

  test('taken back and let go again, a request still finishes for its onDetachedResult', async () => {
    const { s, clock } = make({ concurrency: 1, rpm: 6000 });
    const kept: BatchResult[] = [];
    const a = job('a', { onDetachedResult: r => kept.push(r) });
    track(s.submit(a.job));
    await clock.advance(0);
    s.cancelChapter('ch1', { finishSent: true });
    const again = job('a', { chapterId: 'ch1#2' });
    const t = track(s.submit(again.job));
    s.cancelChapter('ch1#2', { finishSent: true });
    await clock.advance(0);
    expect(t.error.kind).toBe('aborted');
    const r = result('late');
    a.calls[0].resolve(r);
    await clock.advance(0);
    expect(kept).toEqual([r]);
    expect(again.calls).toHaveLength(0);
  });

  test('a detached request that fails or times out is dropped and frees its slot', async () => {
    const { s, clock } = make({ concurrency: 1, rpm: 6000 });
    const kept: BatchResult[] = [];
    const a = job('a', { onDetachedResult: r => kept.push(r) });
    const b = job('b', { chapterId: 'ch2' });
    track(s.submit(a.job));
    await clock.advance(0);
    s.cancelChapter('ch1', { finishSent: true });
    track(s.submit(b.job));
    a.calls[0].reject(err('overloaded', { status: 503 }));
    await clock.advance(0);
    // An error of a request nobody waits for is not retried; this one changes no state.
    expect(s.state()).toEqual({ status: 'running' });
    expect(a.calls).toHaveLength(1);
    expect(b.calls).toHaveLength(1);
    const d = job('d', { onDetachedResult: r => kept.push(r) });
    track(s.submit(d.job));
    b.calls[0].resolve(result());
    await clock.advance(0);
    expect(d.calls).toHaveLength(1);
    s.cancelChapter('ch1', { finishSent: true });
    await clock.advance(requestTimeoutMs(100));
    expect(d.calls[0].signal.aborted).toBe(true);
    d.calls[0].resolve(result());
    await clock.advance(0);
    expect(kept).toEqual([]);
    expect(clock.pendingTimers()).toBe(0);
  });

  test("a detached request's provider-wide errors still count: a 429 pauses, a wrong key stops", async () => {
    const { s, clock } = make({ concurrency: 1, rpm: 6000 });
    const a = job('a');
    track(s.submit(a.job));
    await clock.advance(0);
    s.cancelChapter('ch1', { finishSent: true });
    a.calls[0].reject(err('rate_limit', { status: 429, retryAfterMs: 30_000 }));
    await clock.advance(0);
    expect(s.state().status).toBe('paused');
    expect(a.calls).toHaveLength(1);
    await clock.advance(30_000);
    const b = job('b', { chapterId: 'ch2' });
    track(s.submit(b.job));
    await clock.advance(0);
    s.cancelChapter('ch2', { finishSent: true });
    b.calls[0].reject(err('auth', { status: 401 }));
    await clock.advance(0);
    expect(s.state().status).toBe('stopped');
    expect(b.calls).toHaveLength(1);
  });

  test('a detached probe that meets another 429 pauses the queue again', async () => {
    const { s, clock } = make({ concurrency: 2, rpm: 6000 });
    const a = job('a', { chapterId: 'ch2' });
    track(s.submit(a.job));
    await clock.advance(0);
    a.calls[0].reject(err('rate_limit', { status: 429 }));
    await clock.advance(0);
    s.cancelChapter('ch2'); // a, waiting to be retried, is dropped
    expect(s.state().status).toBe('paused');
    const p = job('p');
    const q = job('q', { chapterId: 'ch3' });
    track(s.submit(p.job));
    track(s.submit(q.job));
    await clock.advance(5_000);
    // After the pause p probes alone.
    expect([p.calls.length, q.calls.length]).toEqual([1, 0]);
    s.cancelChapter('ch1', { finishSent: true });
    p.calls[0].reject(err('rate_limit', { status: 429 }));
    await clock.advance(0);
    expect(s.state().status).toBe('paused');
    expect(q.calls).toHaveLength(0);
    await clock.advance(10_000);
    // q probes next; its success lets the queue run.
    expect(q.calls).toHaveLength(1);
    q.calls[0].resolve(result());
    await clock.advance(0);
    expect(s.state()).toEqual({ status: 'running' });
    expect(p.calls).toHaveLength(1);
  });

  test('a later plain cancel of the same chapter aborts its detached requests', async () => {
    const { s, clock } = make({ concurrency: 1, rpm: 6000 });
    const kept: BatchResult[] = [];
    const a = job('a', { onDetachedResult: r => kept.push(r) });
    const b = job('b', { chapterId: 'ch2' });
    track(s.submit(a.job));
    await clock.advance(0);
    s.cancelChapter('ch1', { finishSent: true });
    track(s.submit(b.job));
    s.cancelChapter('ch3');
    await clock.advance(0);
    expect(a.calls[0].signal.aborted).toBe(false);
    expect(b.calls).toHaveLength(0);
    s.cancelChapter('ch1');
    await clock.advance(0);
    expect(a.calls[0].signal.aborted).toBe(true);
    expect(b.calls).toHaveLength(1);
    a.calls[0].resolve(result());
    await clock.advance(0);
    expect(kept).toEqual([]);
  });

  test('a detached request still shared with another chapter stays theirs', async () => {
    const { s, clock } = make({ concurrency: 1, rpm: 6000 });
    const kept: BatchResult[] = [];
    const a = job('a', { onDetachedResult: r => kept.push(r) });
    const ta = track(s.submit(a.job));
    const tShared = track(s.submit({ ...a.job, chapterId: 'ch2' }));
    await clock.advance(0);
    s.cancelChapter('ch1', { finishSent: true });
    a.calls[0].resolve(result());
    await clock.advance(0);
    expect(ta.error.kind).toBe('aborted');
    expect(tShared.status).toBe('fulfilled');
    expect(kept).toEqual([]);
  });

  test('disposing the scheduler aborts detached requests too', async () => {
    const { s, clock } = make({ concurrency: 1, rpm: 6000 });
    const kept: BatchResult[] = [];
    const a = job('a', { onDetachedResult: r => kept.push(r) });
    track(s.submit(a.job));
    await clock.advance(0);
    s.cancelChapter('ch1', { finishSent: true });
    s.dispose();
    expect(a.calls[0].signal.aborted).toBe(true);
    a.calls[0].resolve(result());
    await clock.advance(0);
    expect(kept).toEqual([]);
    expect(clock.pendingTimers()).toBe(0);
  });

  test('a cancel does not stop the queue for later submits of the same chapter', async () => {
    const { s, clock } = make();
    s.cancelChapter('ch1');
    const a = job('a');
    const t = track(s.submit(a.job));
    await clock.advance(0);
    a.calls[0].resolve(result());
    await clock.advance(0);
    expect(t.status).toBe('fulfilled');
  });
});

describe('one in-flight request per key', () => {
  test('a second submit with the same key shares the request', async () => {
    const { s, clock } = make();
    const a1 = job('same');
    const a2 = job('same');
    const t1 = track(s.submit(a1.job));
    const t2 = track(s.submit(a2.job));
    await clock.advance(0);
    expect(a1.calls).toHaveLength(1);
    expect(a2.calls).toHaveLength(0);
    const r = result();
    a1.calls[0].resolve(r);
    await clock.advance(0);
    expect(t1.value).toBe(r);
    expect(t2.value).toBe(r);
  });

  test('a shared failure rejects every submitter', async () => {
    const { s, clock } = make();
    const a1 = job('same');
    const t1 = track(s.submit(a1.job));
    const t2 = track(s.submit(job('same').job));
    await clock.advance(0);
    a1.calls[0].reject(err('refusal'));
    await clock.advance(0);
    expect(t1.error.kind).toBe('refusal');
    expect(t2.error.kind).toBe('refusal');
  });

  test('after the request settles, the same key runs again', async () => {
    const { s, clock } = make();
    const a = job('same');
    track(s.submit(a.job));
    await clock.advance(0);
    a.calls[0].resolve(result());
    await clock.advance(0);
    track(s.submit(a.job));
    await clock.advance(0);
    expect(a.calls).toHaveLength(2);
  });

  test('shared across chapters: cancelling one chapter keeps the request for the other', async () => {
    const { s, clock } = make();
    const a = job('same', { chapterId: 'ch1' });
    const ta = track(s.submit(a.job));
    const tb = track(s.submit(job('same', { chapterId: 'ch2' }).job));
    await clock.advance(0);
    s.cancelChapter('ch1');
    await clock.advance(0);
    expect(ta.error.kind).toBe('aborted');
    expect(a.calls[0].signal.aborted).toBe(false);
    a.calls[0].resolve(result());
    await clock.advance(0);
    expect(tb.status).toBe('fulfilled');
  });

  test('shared across chapters: cancelling both aborts the request', async () => {
    const { s, clock } = make();
    const a = job('same', { chapterId: 'ch1' });
    track(s.submit(a.job));
    track(s.submit(job('same', { chapterId: 'ch2' }).job));
    await clock.advance(0);
    s.cancelChapter('ch1');
    s.cancelChapter('ch2');
    await clock.advance(0);
    expect(a.calls[0].signal.aborted).toBe(true);
  });

  test.each<[string, TranslationError]>([
    ['quota', err('quota', { status: 429, resetAt: START + 3_600_000 })],
    ['stopped', err('auth', { status: 401 })],
  ])('while %s, a submit for a key already in flight shares that request', async (_name, e) => {
    const { s, clock } = make({ concurrency: 2, rpm: 6000 });
    const a = job('a');
    const b = job('b');
    track(s.submit(a.job));
    const tb = track(s.submit(b.job));
    await clock.advance(0);
    a.calls[0].reject(e);
    await clock.advance(0);
    expect(s.state().status).toBe(_name);
    const tb2 = track(s.submit(job('b', { chapterId: 'ch2' }).job));
    const tc = track(s.submit(job('c').job)); // a new key is still refused
    await clock.advance(0);
    expect(tc.error).toBe(e);
    expect(tb2.status).toBe('pending');
    const r = result();
    b.calls[0].resolve(r);
    await clock.advance(0);
    expect(b.calls).toHaveLength(1);
    expect(tb.value).toBe(r);
    expect(tb2.value).toBe(r);
  });

  test('while blocked, a shared in-flight request that fails rejects with the block error', async () => {
    const { s, clock } = make({ concurrency: 2, rpm: 6000 });
    const a = job('a');
    const b = job('b');
    track(s.submit(a.job));
    track(s.submit(b.job));
    await clock.advance(0);
    const stop = err('payment', { status: 402 });
    a.calls[0].reject(stop);
    await clock.advance(0);
    const tb2 = track(s.submit(job('b', { chapterId: 'ch2' }).job));
    b.calls[0].reject(err('network'));
    await clock.advance(5_000);
    expect(b.calls).toHaveLength(1);
    expect(tb2.error).toBe(stop);
  });

  test('a shared queued job takes the better priority', async () => {
    const { s, clock } = make({ concurrency: 1, rpm: 6000 });
    const first = job('first');
    const mid = job('mid', { priority: 5 });
    const shared = job('shared', { priority: 9 });
    track(s.submit(first.job));
    await clock.advance(0);
    track(s.submit(mid.job));
    track(s.submit(shared.job));
    track(s.submit(job('shared', { priority: 1, chapterId: 'ch2' }).job));
    first.calls[0].resolve(result());
    await clock.advance(0);
    expect(shared.calls).toHaveLength(1);
    expect(mid.calls).toHaveLength(0);
  });
});

describe('wall clock changes', () => {
  const HOUR = 3_600_000;

  test('pacing continues after the clock moves backwards', async () => {
    const { s, clock } = make({ concurrency: 10, rpm: 60 });
    const jobs = Array.from({ length: 5 }, (_, i) => job(`k${i}`));
    jobs.forEach(j => track(s.submit(j.job)));
    const started = () => jobs.filter(j => j.calls.length > 0).length;
    await clock.advance(0);
    expect(started()).toBe(3);
    clock.jumpWall(-HOUR);
    await clock.advance(1_000);
    expect(started()).toBe(4);
    await clock.advance(1_000);
    expect(started()).toBe(5);
  });

  test('a rate-limit pause is not stretched by the clock moving backwards', async () => {
    const { s, clock, states } = make({ concurrency: 1, rpm: 6000 });
    const a = job('a');
    track(s.submit(a.job));
    await clock.advance(0);
    a.calls[0].reject(err('rate_limit', { status: 429, retryAfterMs: 7_000 }));
    await clock.advance(0);
    expect(s.state()).toEqual({ status: 'paused', until: START + 7_000 });
    clock.jumpWall(-HOUR);
    // The reported end of the pause follows the wall clock.
    expect(s.state()).toEqual({ status: 'paused', until: START - HOUR + 7_000 });
    expect(states[states.length - 1]).toEqual({ status: 'paused', until: START - HOUR + 7_000 });
    await clock.advance(6_999);
    expect(a.calls).toHaveLength(1);
    await clock.advance(1);
    expect(a.calls).toHaveLength(2);
    expect(s.state()).toEqual({ status: 'running' });
  });

  test('a retry delay is not stretched by the clock moving backwards', async () => {
    const { s, clock } = make({ concurrency: 1, rpm: 6000 });
    const a = job('a');
    track(s.submit(a.job));
    await clock.advance(0);
    a.calls[0].reject(err('network'));
    await clock.advance(0);
    clock.jumpWall(-HOUR);
    await clock.advance(1_000);
    expect(a.calls).toHaveLength(2);
  });

  test('a quota reset time is compared with the wall clock', async () => {
    const { s, clock } = make({ concurrency: 1, rpm: 6000 });
    const q = err('quota', { status: 429, resetAt: START + HOUR });
    const a = job('a');
    track(s.submit(a.job));
    await clock.advance(0);
    a.calls[0].reject(q);
    await clock.advance(0);
    expect(s.state().status).toBe('quota');
    clock.jumpWall(HOUR);
    expect(s.state()).toEqual({ status: 'running' });
  });
});

describe('state, subscribe, dispose', () => {
  test('subscribe reports changes and unsubscribe stops them; a throwing listener is ignored', async () => {
    const { s, clock } = make({ concurrency: 1, rpm: 6000 });
    const seen: string[] = [];
    s.subscribe(() => {
      throw new Error('listener bug');
    });
    const off = s.subscribe(st => seen.push(st.status));
    const a = job('a');
    track(s.submit(a.job));
    await clock.advance(0);
    a.calls[0].reject(err('rate_limit', { retryAfterMs: 1_000 }));
    await clock.advance(1_000);
    expect(seen).toEqual(['paused', 'running']);
    off();
    a.calls[1].reject(err('auth', { status: 401 }));
    await clock.advance(0);
    expect(seen).toEqual(['paused', 'running']);
    expect(s.state().status).toBe('stopped');
  });

  test('dispose rejects queued and in-flight jobs, aborts requests and clears timers', async () => {
    const { s, clock } = make({ concurrency: 1, rpm: 6000 });
    const a = job('a');
    const b = job('b');
    const ta = track(s.submit(a.job));
    const tb = track(s.submit(b.job));
    await clock.advance(0);
    s.dispose();
    await clock.advance(0);
    expect(ta.error.kind).toBe('aborted');
    expect(tb.error.kind).toBe('aborted');
    expect(a.calls[0].signal.aborted).toBe(true);
    expect(clock.pendingTimers()).toBe(0);
    a.calls[0].resolve(result());
    const tc = track(s.submit(job('c').job));
    await clock.advance(0);
    expect(tc.error.kind).toBe('aborted');
  });
});
