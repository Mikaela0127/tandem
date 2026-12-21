// fetch for a request the reader asked for (log in, kudos, bookmark, marked for
// later), through ao3Pace as an interactive request: during a pause AO3 asked for it
// fails at once with RateLimitedError without reaching AO3, and a 429 answer starts
// that pause for every other request. Either way the reader is told, once per pause.
import { ao3Pacer, RateLimitedError } from './ao3Pace';
import { noticeUnlessShown, showPauseNotice } from './pauseNotice';

export async function pacedFetch(
  url,
  init,
  { fetchImpl = fetch, pacer = ao3Pacer } = {},
) {
  try {
    return await pacer.run(
      async () => {
        const response = await fetchImpl(url, init);
        if (response.status === 429) {
          const error = new Error('HTTP 429');
          error.status = 429;
          error.response = response;
          throw error;
        }
        return response;
      },
      { url, onBlocked: showPauseNotice },
    );
  } catch (err) {
    if (err instanceof RateLimitedError) noticeUnlessShown(err);
    throw err;
  }
}
