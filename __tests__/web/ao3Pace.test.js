import {
  BULK_GAP_MS,
  BULK_TIMEOUT_MS,
  DEFAULT_BLOCK_MS,
  MAX_BLOCK_MS,
  MIN_BLOCK_MS,
  MAX_WAIT_MS,
  RateLimitedError,
  RequestCancelledError,
  RequestTimeoutError,
  createPacer,
  followUp,
  retryAfterMs,
} from '../../main/web/ao3Pace';

// A fake clock: sleep advances time instead of waiting. Timers never fire on
// their own; a test fires them with fireTimers().
function clock(start = 1_000_000) {
  const c = { t: start, sleeps: [], timers: new Map(), nextTimer: 1 };
  c.now = () => c.t;
  c.sleep = async ms => {
    c.sleeps.push(ms);
    c.t += ms;
  };
  c.setTimer = (fn, ms) => {
    const id = c.nextTimer++;
    c.timers.set(id, { fn, ms });
    return id;
  };
  c.clearTimer = id => c.timers.delete(id);
  c.fireTimers = () => {
    const due = [...c.timers.values()];
    c.timers.clear();
    due.forEach(timer => timer.fn());
  };
  return c;
}

// What ky throws for an HTTP error status.
function kyError(status, retryAfter) {
  const err = new Error(`Request failed with status code ${status}`);
  err.name = 'HTTPError';
  err.response = {
    status,
    headers: { get: name => (name === 'Retry-After' ? retryAfter ?? null : null) },
  };
  return err;
}

// What WebviewFetcher throws: a status, no headers.
function webViewError(status) {
  const err = new Error(`${status} Too Many Requests`);
  err.status = status;
  err.response = { status, statusText: 'Too Many Requests', url: 'x' };
  return err;
}

describe('retryAfterMs', () => {
  const now = Date.parse('2026-12-21T03:00:00Z');

  it('reads seconds', () => {
    expect(retryAfterMs('120', now)).toBe(120_000);
    expect(retryAfterMs(' 45 ', now)).toBe(45_000);
  });

  it('reads an HTTP date', () => {
    expect(retryAfterMs('Mon, 21 Dec 2026 03:00:30 GMT', now)).toBe(30_000);
  });

  it('falls back to the default when missing or unreadable', () => {
    expect(retryAfterMs(null, now)).toBe(DEFAULT_BLOCK_MS);
    expect(retryAfterMs(undefined, now)).toBe(DEFAULT_BLOCK_MS);
    expect(retryAfterMs('', now)).toBe(DEFAULT_BLOCK_MS);
    expect(retryAfterMs('soon', now)).toBe(DEFAULT_BLOCK_MS);
    expect(retryAfterMs('-5', now)).toBe(DEFAULT_BLOCK_MS);
  });

  it('keeps the wait between the minimum and the maximum', () => {
    expect(retryAfterMs('0', now)).toBe(MIN_BLOCK_MS);
    expect(retryAfterMs('Mon, 21 Dec 2026 02:00:00 GMT', now)).toBe(MIN_BLOCK_MS);
    expect(retryAfterMs('86400', now)).toBe(MAX_BLOCK_MS);
  });
});

describe('interactive requests', () => {
  it('pass straight through when AO3 has not asked for a pause', async () => {
    const c = clock();
    const pacer = createPacer(c);
    await expect(pacer.run(async () => 'page')).resolves.toBe('page');
    expect(c.sleeps).toEqual([]);
  });

  it('turn a 429 into RateLimitedError and start a block', async () => {
    const c = clock();
    const pacer = createPacer(c);
    const onBlocked = jest.fn();
    const err = await pacer
      .run(async () => {
        throw kyError(429, '120');
      }, { url: 'u', onBlocked })
      .catch(e => e);
    expect(err).toBeInstanceOf(RateLimitedError);
    expect(err.startedPause).toBe(true);
    expect(err.retryAt).toBe(c.t + 120_000);
    expect(err.status).toBe(429);
    expect(err.url).toBe('u');
    expect(onBlocked).toHaveBeenCalledTimes(1);
    expect(onBlocked).toHaveBeenCalledWith(c.t + 120_000);
  });

  it('fail at once during a block without reaching AO3', async () => {
    const c = clock();
    const pacer = createPacer(c);
    const onBlocked = jest.fn();
    await pacer.run(async () => { throw kyError(429, '120'); }, { onBlocked }).catch(() => {});
    const task = jest.fn(async () => 'page');
    await expect(pacer.run(task, { onBlocked })).rejects.toBeInstanceOf(RateLimitedError);
    expect(task).not.toHaveBeenCalled();
    expect(onBlocked).toHaveBeenCalledTimes(1);
  });

  it('work again once the block has passed', async () => {
    const c = clock();
    const pacer = createPacer(c);
    await pacer.run(async () => { throw kyError(429, '120'); }).catch(() => {});
    c.t += 120_000;
    await expect(pacer.run(async () => 'page')).resolves.toBe('page');
  });

  it('use the default block for a WebView 429, which has no headers', async () => {
    const c = clock();
    const pacer = createPacer(c);
    const err = await pacer.run(async () => { throw webViewError(429); }).catch(e => e);
    expect(err).toBeInstanceOf(RateLimitedError);
    expect(err.retryAt).toBe(c.t + DEFAULT_BLOCK_MS);
  });

  it('tell where AO3 had led one before its limit was met', async () => {
    const pacer = createPacer(clock());
    const landed = Object.assign(webViewError(429), { response: { status: 429, url: 'made' } });
    const ask = () => pacer.run(async () => { throw landed; }, { url: 'u' }).catch(e => e);
    expect(await ask()).toMatchObject({ url: 'u', landedOn: 'made' });
    // The next one is not sent, so it has been led nowhere.
    expect((await ask()).landedOn).toBeUndefined();
  });

  it('leave other errors alone', async () => {
    const c = clock();
    const pacer = createPacer(c);
    const notFound = kyError(404);
    await expect(pacer.run(async () => { throw notFound; })).rejects.toBe(notFound);
    await expect(pacer.run(async () => 'page')).resolves.toBe('page');
  });

  it('never shorten a block that is already running', async () => {
    const c = clock();
    const pacer = createPacer(c);
    const onBlocked = jest.fn();
    await pacer.run(async () => { throw kyError(429, '120'); }, { onBlocked }).catch(() => {});
    const start = c.t;
    // A second 429 with a shorter wait, as from a request already in flight.
    expect(pacer.noteRateLimited('30')).toBe(false);
    expect(pacer.blockedUntil()).toBe(start + 120_000);
    expect(onBlocked).toHaveBeenCalledTimes(1);
  });
});

describe('bulk requests', () => {
  it('run one at a time, at least BULK_GAP_MS apart', async () => {
    const c = clock();
    const pacer = createPacer(c);
    const log = [];
    const task = name => async () => {
      log.push([`start ${name}`, c.t]);
      await c.sleep(500);
      log.push([`end ${name}`, c.t]);
      return name;
    };
    const results = await Promise.all([
      pacer.run(task('a'), { bulk: true }),
      pacer.run(task('b'), { bulk: true }),
      pacer.run(task('c'), { bulk: true }),
    ]);
    expect(results).toEqual(['a', 'b', 'c']);
    expect(log.map(([what]) => what)).toEqual([
      'start a', 'end a', 'start b', 'end b', 'start c', 'end c',
    ]);
    const starts = log.filter(([what]) => what.startsWith('start')).map(([, t]) => t);
    expect(starts[1] - starts[0]).toBeGreaterThanOrEqual(BULK_GAP_MS);
    expect(starts[2] - starts[1]).toBeGreaterThanOrEqual(BULK_GAP_MS);
  });

  it('do not wait before the first request', async () => {
    const c = clock();
    const pacer = createPacer(c);
    await pacer.run(async () => 'page', { bulk: true });
    expect(c.sleeps).toEqual([]);
  });

  it('wait out a block instead of failing', async () => {
    const c = clock();
    const pacer = createPacer(c);
    await pacer.run(async () => { throw kyError(429, '30'); }).catch(() => {});
    const blockEnd = c.t + 30_000;
    let startedAt = null;
    const value = await pacer.run(async () => {
      startedAt = c.t;
      return 'page';
    }, { bulk: true });
    expect(value).toBe('page');
    expect(startedAt).toBeGreaterThan(blockEnd);
  });

  it('retry once after a 429, after the block', async () => {
    const c = clock();
    const pacer = createPacer(c);
    const onBlocked = jest.fn();
    const starts = [];
    const task = jest.fn(async () => {
      starts.push(c.t);
      if (starts.length === 1) throw kyError(429, '45');
      return 'page';
    });
    await expect(pacer.run(task, { bulk: true, onBlocked })).resolves.toBe('page');
    expect(task).toHaveBeenCalledTimes(2);
    expect(starts[1] - starts[0]).toBeGreaterThan(45_000);
    expect(onBlocked).toHaveBeenCalledTimes(1);
  });

  it('give up after a second 429', async () => {
    const c = clock();
    const pacer = createPacer(c);
    const task = jest.fn(async () => { throw kyError(429, '45'); });
    await expect(pacer.run(task, { bulk: true })).rejects.toBeInstanceOf(RateLimitedError);
    expect(task).toHaveBeenCalledTimes(2);
  });

  it('fail without reaching AO3 when the block is longer than MAX_WAIT_MS', async () => {
    const c = clock();
    const pacer = createPacer(c);
    await pacer.run(async () => { throw kyError(429, '720'); }).catch(() => {});
    const task = jest.fn(async () => 'page');
    await expect(pacer.run(task, { bulk: true })).rejects.toBeInstanceOf(RateLimitedError);
    expect(task).not.toHaveBeenCalled();
  });

  it('keep going after a request fails for another reason', async () => {
    const c = clock();
    const pacer = createPacer(c);
    const broken = new Error('offline');
    const first = pacer.run(async () => { throw broken; }, { bulk: true });
    const second = pacer.run(async () => 'page', { bulk: true });
    await expect(first).rejects.toBe(broken);
    await expect(second).resolves.toBe('page');
  });

  it('give up on a request that never answers, and let the next one run', async () => {
    const c = clock();
    const pacer = createPacer(c);
    const stuck = pacer.run(() => new Promise(() => {}), { bulk: true, url: 'u' });
    const next = pacer.run(async () => 'page', { bulk: true });
    await Promise.resolve();
    await Promise.resolve();
    expect([...c.timers.values()].map(timer => timer.ms)).toEqual([BULK_TIMEOUT_MS]);
    c.fireTimers();
    const err = await stuck.catch(e => e);
    expect(err).toBeInstanceOf(RequestTimeoutError);
    expect(err.url).toBe('u');
    await expect(next).resolves.toBe('page');
  });

  it('clear the timeout when a request answers', async () => {
    const c = clock();
    const pacer = createPacer(c);
    await pacer.run(async () => 'page', { bulk: true });
    await pacer.run(async () => { throw new Error('offline'); }, { bulk: true }).catch(() => {});
    expect(c.timers.size).toBe(0);
  });

  it('do not hold up interactive requests', async () => {
    const c = clock();
    const pacer = createPacer(c);
    let release;
    const slow = pacer.run(
      () => new Promise(resolve => { release = resolve; }),
      { bulk: true },
    );
    await Promise.resolve();
    await expect(pacer.run(async () => 'screen')).resolves.toBe('screen');
    release('bulk');
    await expect(slow).resolves.toBe('bulk');
  });
});

// A page that AO3 does not give a guest is asked for again with the session (requestManager.js).
describe('a bulk request that needs a second one', () => {
  const guestThen = second => async () => followUp(second);

  it('sends it in the same turn, before the rest of the queue and after the gap', async () => {
    const c = clock();
    const pacer = createPacer(c);
    const sent = [];
    const task = (name, answer) => async () => {
      sent.push([name, c.t]);
      return answer;
    };
    const first = pacer.run(task('guest', followUp(task('session', 'page'))), { bulk: true });
    const next = pacer.run(task('next', 'other page'), { bulk: true });
    await expect(first).resolves.toBe('page');
    await expect(next).resolves.toBe('other page');
    expect(sent.map(([name]) => name)).toEqual(['guest', 'session', 'next']);
    expect(sent[1][1] - sent[0][1]).toBeGreaterThanOrEqual(BULK_GAP_MS);
    expect(sent[2][1] - sent[1][1]).toBeGreaterThanOrEqual(BULK_GAP_MS);
  });

  it('waits out a pause that came between the two', async () => {
    const c = clock();
    const pacer = createPacer(c);
    let sentAt;
    const waiting = pacer.run(async () => {
      pacer.noteRateLimited('45');
      return followUp(async () => {
        sentAt = c.t;
        return 'page';
      });
    }, { bulk: true });
    const pauseEnd = c.t + 45_000;
    await expect(waiting).resolves.toBe('page');
    expect(sentAt).toBeGreaterThan(pauseEnd);
  });

  it('tries the second once more after a 429, and the first not again', async () => {
    const c = clock();
    const pacer = createPacer(c);
    const onBlocked = jest.fn();
    const second = jest.fn(async () => 'page');
    second.mockRejectedValueOnce(kyError(429, '45'));
    const first = jest.fn(guestThen(second));
    await expect(pacer.run(first, { bulk: true, onBlocked })).resolves.toBe('page');
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(2);
    expect(onBlocked).toHaveBeenCalledTimes(1);
  });

  it('gives up on a second that never answers', async () => {
    const c = clock();
    const pacer = createPacer(c);
    const stuck = pacer.run(guestThen(() => new Promise(() => {})), { bulk: true, url: 'u' });
    await new Promise(r => setImmediate(r));
    expect([...c.timers.values()].map(timer => timer.ms)).toEqual([BULK_TIMEOUT_MS]);
    c.fireTimers();
    await expect(stuck).rejects.toBeInstanceOf(RequestTimeoutError);
    await expect(pacer.run(async () => 'next', { bulk: true })).resolves.toBe('next');
  });

  it('does not send it any more once the caller has cancelled', async () => {
    const pacer = createPacer(clock());
    const ac = new AbortController();
    const second = jest.fn();
    const cancelled = pacer.run(async () => {
      ac.abort();
      return followUp(second);
    }, { bulk: true, signal: ac.signal });
    await expect(cancelled).rejects.toBeInstanceOf(RequestCancelledError);
    expect(second).not.toHaveBeenCalled();
  });
});

describe('a wall clock set back', () => {
  const HOUR = 60 * 60 * 1000;

  it('does not stretch the gap between bulk requests', async () => {
    const c = clock();
    const pacer = createPacer(c);
    await pacer.run(async () => 'a', { bulk: true });
    c.t -= HOUR;
    await expect(pacer.run(async () => 'b', { bulk: true })).resolves.toBe('b');
    expect(Math.max(...c.sleeps)).toBeLessThanOrEqual(BULK_GAP_MS);
  });

  it('does not stretch a pause, and reports its end in the new wall time', async () => {
    const c = clock();
    const pacer = createPacer(c);
    await pacer.run(async () => { throw kyError(429, '120'); }).catch(() => {});
    c.t -= HOUR;
    const err = await pacer.run(async () => 'page').catch(e => e);
    expect(err).toBeInstanceOf(RateLimitedError);
    expect(err.retryAt).toBe(c.t + 120_000);
    expect(pacer.blockedUntil()).toBe(c.t + 120_000);
    c.t += 120_000;
    await expect(pacer.run(async () => 'page')).resolves.toBe('page');
    expect(pacer.blockedUntil()).toBe(0);
  });

  it('while a bulk request waits out a pause, does not make it wait again', async () => {
    const c = clock();
    // The wait runs its full length on the device's timer, but the wall clock
    // moves back an hour meanwhile.
    c.sleep = async ms => {
      c.sleeps.push(ms);
      c.t += ms - HOUR;
    };
    const pacer = createPacer(c);
    await pacer.run(async () => { throw kyError(429, '30'); }).catch(() => {});
    await expect(pacer.run(async () => 'page', { bulk: true })).resolves.toBe('page');
    expect(c.sleeps).toHaveLength(1);
    expect(c.sleeps[0]).toBeLessThanOrEqual(MAX_WAIT_MS);
  });
});

describe('a cancelled bulk request', () => {
  it('is dropped from the queue before it reaches AO3', async () => {
    const c = clock();
    const pacer = createPacer(c);
    let release;
    const first = pacer.run(() => new Promise(resolve => { release = resolve; }), { bulk: true });
    const ac = new AbortController();
    const dropped = jest.fn(async () => 'dropped');
    const cancelled = pacer.run(dropped, { bulk: true, url: 'u', signal: ac.signal });
    const next = pacer.run(async () => 'next', { bulk: true });
    await new Promise(r => setImmediate(r));
    expect(typeof release).toBe('function');
    ac.abort();
    release('first');
    await expect(first).resolves.toBe('first');
    const err = await cancelled.catch(e => e);
    expect(err).toBeInstanceOf(RequestCancelledError);
    expect(err.url).toBe('u');
    expect(dropped).not.toHaveBeenCalled();
    await expect(next).resolves.toBe('next');
  });

  it('stops waiting out a pause at once', async () => {
    const c = clock();
    c.sleep = ms => {
      c.sleeps.push(ms);
      return new Promise(() => {}); // a long pause
    };
    const pacer = createPacer(c);
    await pacer.run(async () => { throw kyError(429, '300'); }).catch(() => {});
    const ac = new AbortController();
    const task = jest.fn(async () => 'page');
    const waiting = pacer.run(task, { bulk: true, signal: ac.signal });
    await new Promise(r => setImmediate(r));
    expect(c.sleeps).toHaveLength(1);
    ac.abort();
    await expect(waiting).rejects.toBeInstanceOf(RequestCancelledError);
    expect(task).not.toHaveBeenCalled();
  });

  it('is not stopped once it was sent', async () => {
    const c = clock();
    const pacer = createPacer(c);
    const ac = new AbortController();
    let release;
    const sent = pacer.run(() => new Promise(resolve => { release = resolve; }), { bulk: true, signal: ac.signal });
    await new Promise(r => setImmediate(r));
    expect(typeof release).toBe('function');
    ac.abort();
    release('page');
    await expect(sent).resolves.toBe('page');
  });
});
