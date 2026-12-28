// fetch for a request the reader asked for (log in, kudos, bookmark, marked for later,
// tag suggestions), through ao3Pace as an interactive request: during a pause AO3 asked for it
// fails at once with RateLimitedError without reaching AO3, and a 429 answer starts
// that pause for every other request. Either way the reader is told, once per pause.
// A request without an answer is given up after PATIENCE_MS; the caller tells the reader.
import { ao3Pacer, RateLimitedError, RequestTimeoutError } from './ao3Pace';
import { noticeUnlessShown, showPauseNotice } from './pauseNotice';

// Android itself waits for an answer for ever. A page that is only read has ten seconds (ky's limit); this is longer,
// as AO3 can be slow to store something and then sends a whole page of the work. Much longer, and the reader takes it
// for lost anyway.
export const PATIENCE_MS = 60 * 1000;

// React Native's fetch answers once the whole text is there, so the limit holds for the text as well. What was sent
// may have arrived all the same: it is for the reader to try again. A caller with a signal has a limit of its own
// (logout.js).
async function fetchInTime(fetchImpl, url, init) {
  if (init?.signal) return fetchImpl(url, init);
  const controller = new AbortController();
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => {
      // Without the address: the callers write the error into the log.
      reject(new RequestTimeoutError());
      controller.abort();
    }, PATIENCE_MS);
  });
  try {
    return await Promise.race([fetchImpl(url, { ...init, signal: controller.signal }), late]);
  } finally {
    clearTimeout(timer);
  }
}

export async function pacedFetch(
  url,
  init,
  { fetchImpl = fetch, pacer = ao3Pacer } = {},
) {
  try {
    return await pacer.run(
      async () => {
        const response = await fetchInTime(fetchImpl, url, init);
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
