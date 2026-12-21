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
//   WebView nobody can see, for example) cannot hold up every later one.
//
// Not covered: the few calls that reach AO3 without getUrl (comments, kudos,
// bookmarks, login, search suggestions). They are single, reader-triggered requests.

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

export class RequestTimeoutError extends Error {
  constructor(url) {
    super('AO3 did not answer in time');
    this.name = 'RequestTimeoutError';
    this.url = url;
  }
}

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
  let blockedUntil = 0;
  let lastBulkStart = -Infinity;
  let bulkTail = Promise.resolve();

  const waitLeft = () => Math.max(0, blockedUntil - now());

  // Records a 429. Returns true when it starts a pause, so the reader is told
  // once per pause rather than once per refused request.
  function noteRateLimited(retryAfter) {
    const t = now();
    const starts = blockedUntil <= t;
    blockedUntil = Math.max(blockedUntil, t + retryAfterMs(retryAfter, t));
    return starts;
  }

  async function attempt(task, url, onBlocked) {
    try {
      return await task();
    } catch (err) {
      if (!isRateLimited(err)) throw err;
      if (noteRateLimited(retryAfterOf(err))) onBlocked?.(blockedUntil);
      throw new RateLimitedError(blockedUntil, url);
    }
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

  async function waitForBulkTurn(url) {
    const gap = lastBulkStart + BULK_GAP_MS - now();
    if (gap > 0) await sleep(gap);
    // Loop: an interactive 429 may extend the pause while this one sleeps.
    for (let left = waitLeft(); left > 0; left = waitLeft()) {
      if (left > MAX_WAIT_MS) throw new RateLimitedError(blockedUntil, url);
      await sleep(left + MARGIN_MS);
    }
    lastBulkStart = now();
  }

  async function bulkAttempts(task, url, onBlocked) {
    for (let i = 1; ; i++) {
      await waitForBulkTurn(url);
      try {
        return await attempt(() => withTimeout(task, url), url, onBlocked);
      } catch (err) {
        if (!(err instanceof RateLimitedError) || i >= BULK_ATTEMPTS) throw err;
      }
    }
  }

  // Runs one request (`task`) under the pacing rules. `onBlocked(retryAt)` is
  // called when a 429 starts a pause.
  function run(task, { bulk = false, url, onBlocked } = {}) {
    if (!bulk) {
      if (waitLeft() > 0) return Promise.reject(new RateLimitedError(blockedUntil, url));
      return attempt(task, url, onBlocked);
    }
    const turn = bulkTail.then(() => bulkAttempts(task, url, onBlocked));
    bulkTail = turn.catch(() => {});
    return turn;
  }

  return { run, noteRateLimited, blockedUntil: () => blockedUntil };
}

// The app's one pacer: AO3 counts every request from this device together.
export const ao3Pacer = createPacer();
