// Per-provider request scheduler (translation design 6.4, quota handling 4.4).
//
// One scheduler per provider configuration, shared by every chapter. It owns
// concurrency, pacing (token bucket), priorities, per-request timeouts, retries,
// rate-limit pauses, free-quota and stop states, chapter cancellation, and the
// "one in-flight request per cache key" rule. Adapters never retry on their own.

import { BatchResult, ErrorKind, Limits, TranslationError } from './providers/types';

export interface SchedulerJob {
  key: string; // cache key; jobs with the same key share one request
  chapterId: string;
  priority: number; // lower runs first; FIFO within a priority
  sourceChars: number; // drives the per-request timeout
  run: (signal: AbortSignal) => Promise<BatchResult>;
  // Called with the result of a request that was already sent when its chapter was
  // cancelled with `finishSent` (see cancelChapter), so the caller can keep what was
  // paid for. Such a request is never retried; of its errors only those about the
  // provider as a whole (rate limit, quota, a halting error) change the queue's state.
  onDetachedResult?: (result: BatchResult) => void;
}

export interface CancelOptions {
  // Let requests already sent run to completion, without anyone waiting for them;
  // their results go to the job's onDetachedResult. Queued jobs are dropped either way.
  finishSent?: boolean;
}

export type SchedulerState =
  | { status: 'running' }
  | { status: 'paused'; until: number }
  | { status: 'quota'; resetAt?: number; error: TranslationError }
  | { status: 'stopped'; error: TranslationError };

export interface Scheduler {
  submit(job: SchedulerJob): Promise<BatchResult>;
  cancelChapter(chapterId: string, options?: CancelOptions): void;
  state(): SchedulerState;
  subscribe(listener: (s: SchedulerState) => void): () => void;
  resume(): void;
  dispose(): void;
}

export interface SchedulerOptions {
  limits: Pick<Limits, 'concurrency' | 'rpm'>;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (h: unknown) => void;
  random?: () => number;
}

// Timeout per request: 30 s plus 15 ms per source character, at most 120 s.
export const TIMEOUT_BASE_MS = 30_000;
export const TIMEOUT_PER_CHAR_MS = 15;
export const TIMEOUT_MAX_MS = 120_000;
// Network errors, timeouts, 408 and 5xx: up to 2 retries after 1 s and 2 s (+<=10%).
const RETRY_DELAYS_MS = [1_000, 2_000];
const RETRY_JITTER = 0.1;
// How often a request is sent before such an error is the last word.
export const MAX_TRIES = RETRY_DELAYS_MS.length + 1;
// 429 without Retry-After: 5 s doubling per consecutive pause, at most 5 minutes.
// With the stop after 5 consecutive pauses the longest pause is 80 s, so the cap only
// matters if MAX_CONSECUTIVE_PAUSES is raised; it is kept as the design's bound.
const RATE_LIMIT_BASE_MS = 5_000;
const RATE_LIMIT_MAX_MS = 300_000;
// A provider's Retry-After counts for at most 15 minutes: a misbehaving server or proxy
// must not hold the queue for hours until the reader thinks of tapping resume.
export const RETRY_AFTER_MAX_MS = 900_000;
const MAX_CONSECUTIVE_PAUSES = 5;
// Concurrency, halved on each pause, regains one slot per this many successes.
const SUCCESSES_PER_RECOVERY = 20;
const BURST = 3;

const RETRYABLE: ReadonlySet<ErrorKind> = new Set<ErrorKind>(['network', 'timeout', 'overloaded']);
const STOPPING: ReadonlySet<ErrorKind> = new Set<ErrorKind>([
  'auth',
  'payment',
  'bad_request',
  'not_found',
]);
// 'context_length' (a batch too large, 413 included) is not here: it rejects only
// that job, and the caller splits the batch (design 5.4, 6.2 step 4).
// Outcomes of a probe that say nothing about whether the rate limit has lifted.
const PROBE_INCONCLUSIVE: ReadonlySet<ErrorKind> = new Set<ErrorKind>([
  'rate_limit',
  'aborted',
  'network',
  'timeout',
]);

// providerMessage for a thrown value that is not a TranslationError or a known fetch
// failure. The raw text is never passed on: the scheduler holds no secrets to redact
// with, and such text may echo a header value (the key).
const UNEXPECTED_MESSAGE = 'Unexpected error in the translation request';
// Messages of the TypeError that fetch throws when the network fails: React Native
// ('Network request failed'), whatwg-fetch and Chromium ('Failed to fetch'), WebKit
// ('Load failed'), Firefox ('NetworkError when attempting to fetch resource.').
const FETCH_FAILURE = /^(network request failed|failed to fetch|load failed|networkerror when attempting to fetch resource\.?)$/i;

// Maps a thrown value that is not a TranslationError. Adapters are meant to wrap their
// own errors (with the key in `secrets`); this is the fallback for anything that slips
// through, such as a programming error in an adapter, which is not worth retrying.
function errorFromUnknown(e: unknown): TranslationError {
  const name = (e as { name?: unknown } | null | undefined)?.name;
  const message = (e as { message?: unknown } | null | undefined)?.message;
  if (name === 'AbortError') return new TranslationError('aborted');
  if (name === 'TimeoutError') return new TranslationError('timeout');
  if (e instanceof TypeError && typeof message === 'string' && FETCH_FAILURE.test(message.trim())) {
    return new TranslationError('network');
  }
  return new TranslationError('bad_output', { providerMessage: UNEXPECTED_MESSAGE });
}

/** Whether the scheduler sends a request that ended like this again, and counts how often. */
export const isRetried = (e: unknown): boolean =>
  RETRYABLE.has((e instanceof TranslationError ? e : errorFromUnknown(e)).kind);

// The pause a 429 asks for (Retry-After or retry-after-ms), capped at RETRY_AFTER_MAX_MS,
// or null when the error carries no usable value.
function retryAfterPause(error: TranslationError): number | null {
  const ms = error.retryAfterMs;
  return ms != null && Number.isFinite(ms) && ms >= 0 ? Math.min(ms, RETRY_AFTER_MAX_MS) : null;
}

export function requestTimeoutMs(sourceChars: number): number {
  const chars = Number.isFinite(sourceChars) && sourceChars > 0 ? sourceChars : 0;
  return Math.min(TIMEOUT_MAX_MS, TIMEOUT_BASE_MS + TIMEOUT_PER_CHAR_MS * chars);
}

interface Waiter {
  chapterId: string;
  priority: number;
  resolve: (r: BatchResult) => void;
  reject: (e: TranslationError) => void;
}

interface Attempt {
  controller: AbortController;
  timer: unknown;
  done: boolean;
  // Set before the scheduler aborts for a timeout: React Native's AbortSignal may not
  // carry `reason`, so the scheduler remembers why it aborted.
  timedOut: boolean;
  epoch: number; // pause epoch at dispatch (see onRateLimit)
}

interface Entry {
  key: string;
  priority: number;
  seq: number;
  sourceChars: number;
  run: (signal: AbortSignal) => Promise<BatchResult>;
  onDetachedResult?: (result: BatchResult) => void;
  // Cancelled while in flight with `finishSent`: out of `entries`, still holding its
  // slot until the request ends or times out. A later cancel of the same chapter
  // without `finishSent` aborts it after all.
  detached?: boolean;
  detachedFrom?: string;
  waiters: Waiter[];
  retries: number;
  notBefore: number; // elapsed-clock time (see tick)
  attempt?: Attempt; // set while in flight
}

type Outcome = { ok: true; value: BatchResult } | { ok: false; error: TranslationError };

export function createScheduler(opts: SchedulerOptions): Scheduler {
  const now = opts.now ?? (() => Date.now());
  const setTimer = opts.setTimer ?? ((fn: () => void, ms: number): unknown => setTimeout(fn, ms));
  const clearTimer =
    opts.clearTimer ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));
  const random = opts.random ?? Math.random;

  const rawConcurrency = opts.limits.concurrency;
  const maxConcurrency =
    Number.isFinite(rawConcurrency) && rawConcurrency >= 1 ? Math.floor(rawConcurrency) : 1;
  const rpm = opts.limits.rpm > 0 ? opts.limits.rpm : 1; // NaN, 0, negative -> 1
  const unpaced = !Number.isFinite(rpm);
  const capacity = Math.max(1, Math.min(BURST, rpm));
  const tokensPerMs = rpm / 60_000;

  // Elapsed clock: advances with `now()` but never runs backwards, so a wall clock set
  // back (by hand or by an NTP correction) cannot stall pacing, pauses or retries.
  // Pacing, pause ends and retry times use it; only a quota's resetAt (a wall-clock
  // time from the provider) is compared with `now()` itself.
  let wall = now();
  let elapsed = 0;
  function tick(): number {
    const w = now();
    if (w > wall) elapsed += w - wall;
    if (Number.isFinite(w)) wall = w;
    return elapsed;
  }

  let current: SchedulerState = { status: 'running' };
  let pauseEnd = 0; // elapsed-clock end of the current pause
  const listeners = new Set<(s: SchedulerState) => void>();
  const entries = new Map<string, Entry>();
  const detachedEntries = new Set<Entry>();
  let seq = 0;
  let inFlight = 0;
  let effConcurrency = maxConcurrency;
  let successesSinceCut = 0;
  let consecutivePauses = 0;
  let pauseEpoch = 0;
  let probing = false;
  let probeAttempt: Attempt | null = null;
  let tokens = capacity;
  let lastRefill = 0;
  let wakeHandle: unknown = null;
  let wakeAt = Infinity;
  let pumpScheduled = false;
  let pumping = false;
  let pumpAgain = false;
  let disposed = false;

  // --- state -------------------------------------------------------------------

  function setState(s: SchedulerState): void {
    current = s;
    for (const l of Array.from(listeners)) {
      try {
        l(s);
      } catch {
        // A listener's failure must not break the queue.
      }
    }
  }

  // The wall-clock time at which the current pause ends, for the state.
  function pauseUntil(t: number): number {
    return wall + (pauseEnd - t);
  }

  function enterPaused(t: number, end: number): void {
    pauseEnd = end;
    setState({ status: 'paused', until: pauseUntil(t) });
  }

  // Time-driven transitions: a pause that has ended, a quota that has reset.
  function refreshState(): boolean {
    const t = tick();
    if (current.status === 'paused') {
      if (t >= pauseEnd) {
        probing = true;
        setState({ status: 'running' });
        return true;
      }
      // The wall clock moved: report the pause end in the new wall time.
      const until = pauseUntil(t);
      if (until !== current.until) setState({ status: 'paused', until });
      return false;
    }
    if (current.status === 'quota' && current.resetAt != null && wall >= current.resetAt) {
      setState({ status: 'running' });
      return true;
    }
    return false;
  }

  function blockingError(): TranslationError | null {
    refreshState();
    if (current.status === 'stopped' || current.status === 'quota') return current.error;
    return null;
  }

  function enterStopped(error: TranslationError): void {
    if (current.status === 'stopped') return;
    probing = false;
    setState({ status: 'stopped', error });
    rejectQueued(error);
  }

  function enterQuota(error: TranslationError): void {
    if (current.status === 'stopped') return;
    probing = false;
    setState(
      error.resetAt != null
        ? { status: 'quota', resetAt: error.resetAt, error }
        : { status: 'quota', error },
    );
    rejectQueued(error);
  }

  // --- token bucket ------------------------------------------------------------

  function refill(t: number): void {
    if (unpaced) return;
    if (t > lastRefill) {
      tokens = Math.min(capacity, tokens + (t - lastRefill) * tokensPerMs);
      lastRefill = t;
    }
  }

  function hasToken(t: number): boolean {
    if (unpaced) return true;
    refill(t);
    return tokens >= 1 - 1e-9;
  }

  function takeToken(t: number): void {
    if (unpaced) return;
    refill(t);
    tokens = Math.max(0, tokens - 1);
  }

  function tokenReadyAt(t: number): number {
    if (unpaced) return t;
    refill(t);
    if (tokens >= 1 - 1e-9) return t;
    return t + Math.ceil((1 - tokens) / tokensPerMs);
  }

  // --- entries -----------------------------------------------------------------

  function settle(entry: Entry, outcome: Outcome): void {
    if (entries.get(entry.key) === entry) entries.delete(entry.key);
    const waiters = entry.waiters;
    entry.waiters = [];
    for (const w of waiters) {
      if (outcome.ok) w.resolve(outcome.value);
      else w.reject(outcome.error);
    }
  }

  function rejectQueued(error: TranslationError): void {
    for (const entry of Array.from(entries.values())) {
      if (!entry.attempt) settle(entry, { ok: false, error });
    }
  }

  // Puts an entry back in the queue, or rejects it when the queue is blocked.
  function requeue(entry: Entry, notBefore: number): void {
    const blocked = blockingError();
    if (blocked) {
      settle(entry, { ok: false, error: blocked });
      return;
    }
    entry.notBefore = notBefore;
  }

  function pickNext(t: number): Entry | undefined {
    let best: Entry | undefined;
    for (const e of entries.values()) {
      if (e.attempt || e.notBefore > t) continue;
      if (!best || e.priority < best.priority || (e.priority === best.priority && e.seq < best.seq)) {
        best = e;
      }
    }
    return best;
  }

  // --- dispatch ----------------------------------------------------------------

  function dispatch(entry: Entry, t: number): void {
    takeToken(t);
    const controller = new AbortController();
    const attempt: Attempt = {
      controller,
      timer: null,
      done: false,
      timedOut: false,
      epoch: pauseEpoch,
    };
    entry.attempt = attempt;
    inFlight++;
    if (probing) probeAttempt = attempt;

    attempt.timer = setTimer(() => {
      if (attempt.done) return;
      attempt.timedOut = true;
      abortQuietly(controller);
      // Complete now rather than waiting for `run` to notice the abort: a request
      // that ignores its signal must not hold a slot forever.
      complete(entry, attempt, { ok: false, error: new TranslationError('timeout') });
    }, requestTimeoutMs(entry.sourceChars));

    let p: Promise<BatchResult>;
    try {
      p = Promise.resolve(entry.run(controller.signal));
    } catch (e) {
      p = Promise.reject(e);
    }
    // Both branches are handled, so a late result or rejection (after a timeout or a
    // chapter cancel) is dropped without an unhandled rejection.
    p.then(
      value => complete(entry, attempt, { ok: true, value }),
      e => complete(entry, attempt, { ok: false, error: toTranslationError(e, attempt) }),
    );
  }

  function toTranslationError(e: unknown, attempt: Attempt): TranslationError {
    if (attempt.timedOut) return new TranslationError('timeout');
    if (e instanceof TranslationError) return e;
    return errorFromUnknown(e);
  }

  function release(entry: Entry, attempt: Attempt): boolean {
    if (attempt.done) return false;
    attempt.done = true;
    clearTimer(attempt.timer);
    inFlight--;
    if (entry.attempt === attempt) entry.attempt = undefined;
    const wasProbe = probeAttempt === attempt;
    if (wasProbe) probeAttempt = null;
    return wasProbe;
  }

  function complete(entry: Entry, attempt: Attempt, outcome: Outcome): void {
    if (attempt.done) return;
    const wasProbe = release(entry, attempt);
    if (disposed) return;
    if (entry.detached) {
      detachedEntries.delete(entry);
      if (!outcome.ok) {
        // Nobody waits for it, so it is not retried; what it says about the provider
        // still counts, as it would for any other request.
        const kind = outcome.error.kind;
        if (wasProbe && !PROBE_INCONCLUSIVE.has(kind)) probing = false;
        if (kind === 'rate_limit') onRateLimit(outcome.error, attempt);
        else if (kind === 'quota') enterQuota(outcome.error);
        else if (STOPPING.has(kind)) enterStopped(outcome.error);
      } else {
        onSuccess(attempt, wasProbe);
      }
      if (outcome.ok && entry.onDetachedResult) {
        try {
          entry.onDetachedResult(outcome.value);
        } catch {
          // The caller's bookkeeping must not break the queue.
        }
      }
      pump();
      return;
    }
    if (entries.get(entry.key) !== entry) {
      pump();
      return;
    }
    if (outcome.ok) {
      onSuccess(attempt, wasProbe);
      settle(entry, outcome);
    } else {
      onError(entry, attempt, outcome.error, wasProbe);
    }
    pump();
  }

  function onSuccess(attempt: Attempt, wasProbe: boolean): void {
    if (wasProbe) probing = false;
    // Only a request sent after the latest pause began shows the limit has lifted.
    if (attempt.epoch === pauseEpoch) consecutivePauses = 0;
    if (effConcurrency < maxConcurrency) {
      successesSinceCut++;
      if (successesSinceCut >= SUCCESSES_PER_RECOVERY) {
        effConcurrency++;
        successesSinceCut = 0;
      }
    }
  }

  function onError(entry: Entry, attempt: Attempt, error: TranslationError, wasProbe: boolean): void {
    const kind = error.kind;
    if (wasProbe && !PROBE_INCONCLUSIVE.has(kind)) probing = false;

    if (kind === 'rate_limit') {
      onRateLimit(error, attempt);
      requeue(entry, 0);
      return;
    }
    if (kind === 'quota') {
      settle(entry, { ok: false, error });
      enterQuota(error);
      return;
    }
    if (STOPPING.has(kind)) {
      settle(entry, { ok: false, error });
      enterStopped(error);
      return;
    }
    if (RETRYABLE.has(kind) && entry.retries < RETRY_DELAYS_MS.length) {
      const base = RETRY_DELAYS_MS[entry.retries];
      entry.retries++;
      const jitter = Math.min(Math.max(random(), 0), 1) * RETRY_JITTER;
      requeue(entry, tick() + Math.round(base * (1 + jitter)));
      return;
    }
    // refusal, content_filter, bad_output, context_length, aborted, or retries used up.
    settle(entry, { ok: false, error });
  }

  function onRateLimit(error: TranslationError, attempt: Attempt): void {
    if (current.status === 'stopped' || current.status === 'quota') return;
    const t = tick();
    const retryAfter = retryAfterPause(error);
    if (attempt.epoch !== pauseEpoch) {
      // Sent before the current pause began: part of the same burst. Requeue without
      // counting another pause; honour a longer Retry-After if the queue is paused.
      if (current.status === 'paused' && retryAfter != null) {
        const end = t + retryAfter;
        if (end > pauseEnd) enterPaused(t, end);
      }
      return;
    }
    if (consecutivePauses >= MAX_CONSECUTIVE_PAUSES) {
      enterStopped(error);
      return;
    }
    consecutivePauses++;
    pauseEpoch++;
    probing = false;
    effConcurrency = Math.max(1, Math.floor(effConcurrency / 2));
    successesSinceCut = 0;
    const delay =
      retryAfter ?? Math.min(RATE_LIMIT_MAX_MS, RATE_LIMIT_BASE_MS * 2 ** (consecutivePauses - 1));
    enterPaused(t, t + delay);
  }

  // --- pump and timers ---------------------------------------------------------

  function schedulePump(): void {
    if (pumpScheduled || disposed) return;
    pumpScheduled = true;
    // Deferred so that jobs submitted in one tick are ordered by priority first.
    Promise.resolve().then(() => {
      pumpScheduled = false;
      pump();
    });
  }

  function pump(): void {
    if (disposed) return;
    if (pumping) {
      pumpAgain = true;
      return;
    }
    pumping = true;
    try {
      do {
        pumpAgain = false;
        refreshState();
        while (current.status === 'running') {
          if (inFlight >= effConcurrency) break;
          if (probing && probeAttempt) break;
          const t = tick();
          const next = pickNext(t);
          if (!next) break;
          if (!hasToken(t)) break;
          dispatch(next, t);
        }
      } while (pumpAgain && !disposed);
      scheduleNextWake();
    } finally {
      pumping = false;
    }
  }

  // All times here are on the elapsed clock; a quota reset is converted from wall time.
  function scheduleNextWake(): void {
    if (disposed) return;
    const t = tick();
    let at = Infinity;
    if (current.status === 'paused') {
      at = pauseEnd;
    } else if (current.status === 'quota') {
      // Checked again when the wake fires, in case the wall clock moved meanwhile.
      if (current.resetAt != null) at = t + Math.max(0, current.resetAt - wall);
    } else if (current.status === 'running') {
      let anyReady = false;
      for (const e of entries.values()) {
        if (e.attempt) continue;
        if (e.notBefore > t) at = Math.min(at, e.notBefore);
        else anyReady = true;
      }
      const slotFree = inFlight < effConcurrency && !(probing && probeAttempt);
      if (anyReady && slotFree) at = Math.min(at, tokenReadyAt(t));
    }
    if (at < Infinity) setWake(at);
  }

  function setWake(at: number): void {
    if (wakeHandle != null && wakeAt <= at) return;
    if (wakeHandle != null) clearTimer(wakeHandle);
    wakeAt = at;
    wakeHandle = setTimer(() => {
      wakeHandle = null;
      wakeAt = Infinity;
      // Timers run on real elapsed time: a wake firing proves its delay has passed,
      // even when the wall clock moved backwards meanwhile and tick() saw no progress.
      if (tick() < at) elapsed = at;
      pump();
    }, Math.max(0, at - tick()));
  }

  // --- public API --------------------------------------------------------------

  function submit(job: SchedulerJob): Promise<BatchResult> {
    if (disposed) return Promise.reject(new TranslationError('aborted'));
    const existing = entries.get(job.key) ?? reattach(job.key);
    // While the queue is blocked (quota, stopped) new work is refused, but a request
    // for this key that is already in flight is shared: it sends nothing new, and its
    // result (or the block error, if it fails) reaches every submitter.
    const blocked = blockingError();
    if (blocked && !existing?.attempt) return Promise.reject(blocked);
    return new Promise<BatchResult>((resolve, reject) => {
      const waiter: Waiter = { chapterId: job.chapterId, priority: job.priority, resolve, reject };
      if (existing) {
        existing.waiters.push(waiter);
        if (job.priority < existing.priority) existing.priority = job.priority;
      } else {
        entries.set(job.key, {
          key: job.key,
          priority: job.priority,
          seq: seq++,
          sourceChars: job.sourceChars,
          run: job.run,
          onDetachedResult: job.onDetachedResult,
          waiters: [waiter],
          retries: 0,
          notBefore: 0,
        });
      }
      schedulePump();
    });
  }

  // The same batch asked for again (the reader came back to the chapter) while its
  // request, let go by cancelChapter with `finishSent`, is still in flight: it is taken
  // back instead of being sent a second time. Its result then reaches the new waiter;
  // its own onDetachedResult is kept in case it is let go again.
  function reattach(key: string): Entry | undefined {
    for (const entry of detachedEntries) {
      if (entry.key !== key || !entry.attempt) continue;
      detachedEntries.delete(entry);
      entry.detached = false;
      entry.detachedFrom = undefined;
      entry.priority = Infinity; // set by the new waiter
      entries.set(key, entry);
      return entry;
    }
    return undefined;
  }

  function cancelChapter(chapterId: string, options?: CancelOptions): void {
    if (disposed) return;
    const error = new TranslationError('aborted');
    if (!options?.finishSent) {
      for (const entry of Array.from(detachedEntries)) {
        if (entry.detachedFrom !== chapterId) continue;
        detachedEntries.delete(entry);
        const attempt = entry.attempt;
        if (attempt) {
          release(entry, attempt);
          abortQuietly(attempt.controller);
        }
      }
    }
    for (const entry of Array.from(entries.values())) {
      const dropped = entry.waiters.filter(w => w.chapterId === chapterId);
      if (dropped.length === 0) continue;
      entry.waiters = entry.waiters.filter(w => w.chapterId !== chapterId);
      for (const w of dropped) w.reject(error);
      if (entry.waiters.length > 0) {
        // Still wanted by another chapter: keep it, at the best remaining priority.
        entry.priority = Math.min(...entry.waiters.map(w => w.priority));
        continue;
      }
      entries.delete(entry.key);
      const attempt = entry.attempt;
      if (attempt && options?.finishSent) {
        // Already sent and likely billed: let it finish. Its timeout still applies.
        entry.detached = true;
        entry.detachedFrom = chapterId;
        detachedEntries.add(entry);
      } else if (attempt) {
        release(entry, attempt);
        abortQuietly(attempt.controller);
      }
    }
    schedulePump();
  }

  function state(): SchedulerState {
    if (!disposed && refreshState()) schedulePump();
    return current;
  }

  function subscribe(listener: (s: SchedulerState) => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  function resume(): void {
    if (disposed) return;
    refreshState();
    const prev = current;
    // Nothing to resume. In particular, a probe in flight keeps holding the queue.
    if (prev.status === 'running') return;
    consecutivePauses = 0;
    // Coming back from a rate-limit pause or stop, one request probes first.
    probing =
      prev.status === 'paused' || (prev.status === 'stopped' && prev.error.kind === 'rate_limit');
    setState({ status: 'running' });
    schedulePump();
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    if (wakeHandle != null) clearTimer(wakeHandle);
    wakeHandle = null;
    const error = new TranslationError('aborted');
    for (const entry of Array.from(entries.values())) {
      const attempt = entry.attempt;
      if (attempt) {
        release(entry, attempt);
        abortQuietly(attempt.controller);
      }
      settle(entry, { ok: false, error });
    }
    entries.clear();
    for (const entry of Array.from(detachedEntries)) {
      const attempt = entry.attempt;
      if (attempt) {
        release(entry, attempt);
        abortQuietly(attempt.controller);
      }
    }
    detachedEntries.clear();
    listeners.clear();
  }

  return { submit, cancelChapter, state, subscribe, resume, dispose };
}

function abortQuietly(controller: AbortController): void {
  try {
    controller.abort();
  } catch {
    // An abort listener that throws must not break the scheduler.
  }
}
