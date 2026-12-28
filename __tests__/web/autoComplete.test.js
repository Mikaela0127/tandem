// Tag suggestions: an answer is kept for a while, so the same word is not asked twice.
import { fetchAutocompleteSuggestions, fetchFandomSuggestions } from '../../main/web/browse/autoComplete';
import { PATIENCE_MS } from '../../main/web/pacedFetch';

jest.mock('../../main/web/pauseNotice', () => ({ showPauseNotice: jest.fn() }));
jest.mock('../../main/web/userAgent', () => ({ AO3_USER_AGENT: 'test' }));

const answer = names => ({ ok: true, json: async () => names });

beforeEach(() => {
  jest.useFakeTimers();
  global.fetch = jest.fn(async () => answer([{ id: 'Winter', name: 'Winter' }]));
});
afterEach(() => jest.useRealTimers());

test('asks once for a word, and again after ten minutes', async () => {
  const first = await fetchFandomSuggestions('winter');
  expect(await fetchFandomSuggestions('winter')).toEqual(first);
  expect(fetch).toHaveBeenCalledTimes(1);
  jest.advanceTimersByTime(10 * 60 * 1000);
  await fetchFandomSuggestions('winter');
  expect(fetch).toHaveBeenCalledTimes(2);
});

test('another kind or word is a question of its own', async () => {
  await fetchAutocompleteSuggestions('tag', 'autumn');
  await fetchFandomSuggestions('autumn');
  await fetchFandomSuggestions('autumn l');
  expect(fetch).toHaveBeenCalledTimes(3);
});

test('asks with straight signs for the curly ones of a keyboard, and once for both', async () => {
  await fetchFandomSuggestions('‘til howl’s “castle”');
  expect(new URL(fetch.mock.calls[0][0]).searchParams.get('term')).toBe('\'til howl\'s "castle"');
  await fetchFandomSuggestions('\'til howl\'s "castle"');
  expect(fetch).toHaveBeenCalledTimes(1);
});

test('a failure is not kept', async () => {
  fetch.mockResolvedValueOnce({ ok: false, status: 500 });
  await expect(fetchFandomSuggestions('spring')).rejects.toThrow('500');
  expect(await fetchFandomSuggestions('spring')).toHaveLength(1);
});

// As on Android, which ends no request by itself: the wheel beside the field would turn for ever.
test('an answer that does not come is given up, and the word can be asked for again', async () => {
  fetch.mockImplementationOnce(() => new Promise(() => {}));
  const failed = jest.fn();
  fetchFandomSuggestions('summer').catch(failed);
  await jest.advanceTimersByTimeAsync(PATIENCE_MS);
  expect(failed).toHaveBeenCalledWith(expect.objectContaining({ name: 'RequestTimeoutError' }));
  expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
  expect(await fetchFandomSuggestions('summer')).toHaveLength(1);
});

test('one letter is not asked at all', async () => {
  expect(await fetchFandomSuggestions('w')).toEqual([]);
  expect(fetch).not.toHaveBeenCalled();
});
