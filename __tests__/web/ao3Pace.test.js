import {
  BULK_GAP_MS,
  BULK_TIMEOUT_MS,
  DEFAULT_BLOCK_MS,
  MAX_BLOCK_MS,
  MIN_BLOCK_MS,
  RateLimitedError,
  RequestTimeoutError,
  createPacer,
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
