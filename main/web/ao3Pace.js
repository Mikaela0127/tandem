// Pacing for requests to AO3 (design doc 13.6, step 2 item 2).
//
// AO3 throttles by IP address: 300 requests per 300 seconds, shared by everyone
// behind the same address (otwarchive config/initializers/rack_attack.rb, read
// 2026-12-21). A throttled request gets HTTP 429 with the body "Retry later" and a
// Retry-After header: the seconds left in the current window.
//
// Two kinds of request:
// - Interactive: a screen is waiting. Never delayed. While AO3 has asked for a
//   pause, it fails at once with RateLimitedError, so it does not add to the count.
// - Bulk: downloads, library updates, whole-work translation. One at a time, at
//   least BULK_GAP_MS apart, which is at most half of AO3's budget and leaves the
//   rest to the reader. A pause is waited out (up to MAX_WAIT_MS), and a request
//   that gets a 429 is tried once more after the pause. A request that has not
//   answered after BULK_TIMEOUT_MS is given up, so one stuck request (a hidden
//   WebView nobody can see, for example) cannot hold up every later one. A caller
//   that cancels (its `signal` fires) before its request is sent is dropped from
//   the queue without reaching AO3. A request whose answer calls for another one
//   (followUp) keeps its turn for that: all of this holds for the second, too.
//
// Gaps and pauses run on an elapsed clock that never goes backwards, so a wall
// clock set back cannot stretch them.
//
// Every request of the app to AO3 goes through here, those without getUrl (comments,
// kudos, bookmarks, login, search suggestions) as interactive ones.

export const BULK_GAP_MS = 2000;
export const DEFAULT_BLOCK_MS = 60 * 1000;
export const MIN_BLOCK_MS = 1000;
export const MAX_BLOCK_MS = 15 * 60 * 1000;
export const MAX_WAIT_MS = 10 * 60 * 1000;
export const BULK_TIMEOUT_MS = 3 * 60 * 1000;
const MARGIN_MS = 1000;
const BULK_ATTEMPTS = 2;

export class RateLimitedError extends Error {
  constructor(retryAt, url) {
    super('AO3 asked for a pause (HTTP 429)');
    this.name = 'RateLimitedError';
    this.status = 429;
    this.response = { status: 429, url };
    this.retryAt = retryAt;
    this.url = url;
  }
}

export class RequestCancelledError extends Error {
  constructor(url) {
    super('The request was cancelled before it was sent');
    this.name = 'AbortError';
    this.url = url;
  }
}

export class RequestTimeoutError extends Error {
  constructor(url) {
    super('AO3 did not answer in time');
    this.name = 'RequestTimeoutError';
    this.url = url;
  }
}

class FollowUp {
  constructor(task) {
    this.task = task;
  }
}

// What a bulk task returns when AO3 has to be asked once more for the same thing: `task` runs next, before
// the rest of the queue, and its answer is the answer.
export const followUp = task => new FollowUp(task);

// How long AO3 asked us to wait, from a Retry-After value (seconds or an HTTP
// date). Missing or unreadable values get DEFAULT_BLOCK_MS.
export function retryAfterMs(value, now) {
  if (value === null || value === undefined) return DEFAULT_BLOCK_MS;
  const text = String(value).trim();
  let ms;
  if (/^\d+(\.\d+)?$/.test(text)) {
    ms = Number(text) * 1000;
  } else if (/[a-z]/i.test(text)) {
    const at = Date.parse(text);
    ms = Number.isFinite(at) ? at - now : NaN;
  } else {
    ms = NaN;
  }
  if (!Number.isFinite(ms)) return DEFAULT_BLOCK_MS;
  return Math.min(MAX_BLOCK_MS, Math.max(MIN_BLOCK_MS, ms));
}

// ky's HTTPError has `response.status`; WebviewFetcher's error has `status`.
function isRateLimited(err) {
  return err?.response?.status === 429 || err?.status === 429;
}

// Only ky's errors carry headers; the WebView reports the status alone.
function retryAfterOf(err) {
  const headers = err?.response?.headers;
  return typeof headers?.get === 'function' ? headers.get('Retry-After') : undefined;
}

const realSleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export function createPacer({
  now = Date.now,
  sleep = realSleep,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
} = {}) {
  // Elapsed clock: advances with now() but never runs backwards (as the translation
  // scheduler's). Only the times handed out (retryAt) are wall-clock times.
  let wall = now();
  let elapsed = 0;
  function tick() {
    const w = now();
    if (w > wall) elapsed += w - wall;
    if (Number.isFinite(w)) wall = w;
    return elapsed;
  }

  let blockEnd = 0; // elapsed-clock end of the current pause
  let lastBulkStart = -Infinity; // elapsed clock
  let bulkTail = Promise.resolve();

  const waitLeft = () => Math.max(0, blockEnd - tick());
  // When the pause ends, in wall-clock time.
  const retryAt = () => now() + waitLeft();

  // Records a 429. Returns true when it starts a pause, so the reader is told
  // once per pause rather than once per refused request.
  function noteRateLimited(retryAfter) {
    const t = tick();
    const starts = blockEnd <= t;
    blockEnd = Math.max(blockEnd, t + retryAfterMs(retryAfter, now()));
    return starts;
  }

  async function attempt(task, url, onBlocked) {
    try {
      return await task();
    } catch (err) {
      if (!isRateLimited(err)) throw err;
      const starts = noteRateLimited(retryAfterOf(err));
      const at = retryAt();
      if (starts) onBlocked?.(at);
      const error = new RateLimitedError(at, url);
      // This request's 429 began the pause and onBlocked has told the reader.
      error.startedPause = Boolean(starts && onBlocked);
      // Where AO3 had led it by then. A redirect counts as a request of its own: AO3 can have done what was asked
      // for, and have refused only the page that comes after it.
      error.landedOn = err?.response?.url;
      throw error;
    }
  }

  // Sleeps `ms`, or less if the caller cancels. A timer that ran out means at
  // least `ms` passed, whatever the wall clock did meanwhile.
  async function wait(ms, signal, url) {
    const from = tick();
    if (!signal) {
      await sleep(ms);
    } else {
      await new Promise((resolve, reject) => {
        const onAbort = () => reject(new RequestCancelledError(url));
        if (signal.aborted) {
          onAbort();
          return;
        }
        signal.addEventListener('abort', onAbort);
        sleep(ms).then(
          () => {
            signal.removeEventListener('abort', onAbort);
            resolve();
          },
          err => {
            signal.removeEventListener('abort', onAbort);
            reject(err);
          },
        );
      });
    }
    if (tick() < from + ms) elapsed = from + ms;
  }

  // The request itself cannot be cancelled; this only stops waiting for it.
  function withTimeout(task, url) {
    return new Promise((resolve, reject) => {
      const timer = setTimer(() => reject(new RequestTimeoutError(url)), BULK_TIMEOUT_MS);
      Promise.resolve()
        .then(task)
        .then(
          value => {
            clearTimer(timer);
            resolve(value);
          },
          err => {
            clearTimer(timer);
            reject(err);
          },
        );
    });
  }

  async function waitForBulkTurn(url, signal) {
    if (signal?.aborted) throw new RequestCancelledError(url);
    const gap = lastBulkStart + BULK_GAP_MS - tick();
    if (gap > 0) await wait(gap, signal, url);
    // Loop: an interactive 429 may extend the pause while this one sleeps.
    for (let left = waitLeft(); left > 0; left = waitLeft()) {
      if (left > MAX_WAIT_MS) throw new RateLimitedError(retryAt(), url);
      await wait(left + MARGIN_MS, signal, url);
    }
    lastBulkStart = tick();
  }

  async function bulkAttempts(task, url, onBlocked, signal) {
    for (let i = 1; ; i++) {
      await waitForBulkTurn(url, signal);
      try {
        return await attempt(() => withTimeout(task, url), url, onBlocked);
      } catch (err) {
        if (!(err instanceof RateLimitedError) || i >= BULK_ATTEMPTS) throw err;
      }
    }
  }

  // Runs one request (`task`) under the pacing rules. `onBlocked(retryAt)` is
  // called when a 429 starts a pause. A bulk request whose `signal` (an
  // AbortSignal) fires before it is sent fails with RequestCancelledError; one
  // already sent is not stopped.
  function run(task, { bulk = false, url, onBlocked, signal } = {}) {
    if (!bulk) {
      if (waitLeft() > 0) return Promise.reject(new RateLimitedError(retryAt(), url));
      return attempt(task, url, onBlocked);
    }
    const send = next => bulkAttempts(next, url, onBlocked, signal);
    const turn = bulkTail
      .then(() => send(task))
      .then(answer => (answer instanceof FollowUp ? send(answer.task) : answer));
    bulkTail = turn.catch(() => {});
    return turn;
  }

  // blockedUntil: the wall-clock end of the current pause, or 0 when there is none.
  return { run, noteRateLimited, blockedUntil: () => (waitLeft() > 0 ? retryAt() : 0) };
}

// The app's one pacer: AO3 counts every request from this device together.
export const ao3Pacer = createPacer();
