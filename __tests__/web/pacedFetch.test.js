// Reader-triggered fetches go through the pacer: a 429 starts a pause, and during it
// nothing is sent.
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('i18next', () => ({ t: key => key }));
import Toast from 'react-native-toast-message';
import { createPacer, RateLimitedError } from '../../main/web/ao3Pace';
import { pacedFetch } from '../../main/web/pacedFetch';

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
