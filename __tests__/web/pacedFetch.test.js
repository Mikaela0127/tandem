// Reader-triggered fetches go through the pacer: a 429 starts a pause, and during it
// nothing is sent.
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('i18next', () => ({ t: key => key }));
import Toast from 'react-native-toast-message';
import { createPacer, RateLimitedError, RequestTimeoutError } from '../../main/web/ao3Pace';
import { pacedFetch, PATIENCE_MS } from '../../main/web/pacedFetch';

test('answers pass through; a 429 pauses and the next call sends nothing', async () => {
  const pacer = createPacer();
  const fetchImpl = jest
    .fn()
    .mockResolvedValueOnce({ status: 200, ok: true })
    .mockResolvedValueOnce({ status: 429, ok: false, headers: { get: () => '60' } });
  await expect(pacedFetch('https://archiveofourown.org/kudos', {}, { fetchImpl, pacer })).resolves.toMatchObject({
    status: 200,
  });
  const err = await pacedFetch('https://archiveofourown.org/kudos', {}, { fetchImpl, pacer }).catch(e => e);
  expect(err).toBeInstanceOf(RateLimitedError);
  expect(err.startedPause).toBe(true);
  await expect(pacedFetch('https://archiveofourown.org/kudos', {}, { fetchImpl, pacer })).rejects.toBeInstanceOf(
    RateLimitedError,
  );
  expect(fetchImpl).toHaveBeenCalledTimes(2);
  // Told when the 429 started the pause; the refusal right after is coalesced.
  expect(Toast.show).toHaveBeenCalledTimes(1);
});

describe('without an answer', () => {
  const url = 'https://archiveofourown.org/works/7/bookmarks';
  // As on Android, where nothing but the signal ends a request.
  const silent = () => jest.fn(() => new Promise(() => {}));
  const send = (init, fetchImpl) => {
    const request = { outcome: 'waiting' };
    pacedFetch(url, init, { fetchImpl, pacer: createPacer() }).then(
      answer => { request.outcome = answer; },
      error => { request.outcome = error; },
    );
    return request;
  };

  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test('it fails when the time is up, is ended, and is not sent again', async () => {
    const fetchImpl = silent();
    const init = { method: 'POST', body: 'made up', credentials: 'include' };
    const request = send(init, fetchImpl);
    await jest.advanceTimersByTimeAsync(PATIENCE_MS - 1);
    expect(request.outcome).toBe('waiting');
    const sent = fetchImpl.mock.calls[0][1];
    expect(sent).toMatchObject(init);
    expect(sent.signal?.aborted).not.toBe(true);
    await jest.advanceTimersByTimeAsync(1);
    expect(request.outcome).toBeInstanceOf(RequestTimeoutError);
    // Whoever asked writes the error into the log.
    expect(JSON.stringify(request.outcome)).not.toContain('works/7');
    expect(sent.signal.aborted).toBe(true);
    await jest.advanceTimersByTimeAsync(10 * PATIENCE_MS);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['an answer', async () => ({ status: 200 }), { status: 200 }],
    ['an error', async () => { throw new TypeError('Network request failed'); }, { message: 'Network request failed' }],
  ])('%s in time ends the wait', async (_name, answer, outcome) => {
    const fetchImpl = jest.fn(answer);
    const request = send(undefined, fetchImpl);
    await jest.advanceTimersByTimeAsync(0);
    expect(request.outcome).toMatchObject(outcome);
    expect(jest.getTimerCount()).toBe(0);
    expect(fetchImpl.mock.calls[0][1].signal.aborted).toBe(false);
  });

  test('a caller with a signal ends the request itself', async () => {
    const fetchImpl = silent();
    const { signal } = new AbortController();
    const request = send({ signal }, fetchImpl);
    await jest.advanceTimersByTimeAsync(2 * PATIENCE_MS);
    expect(request.outcome).toBe('waiting');
    expect(fetchImpl.mock.calls[0][1].signal).toBe(signal);
  });
});
