import { onceOnly, onlyChapterId } from '../storage/chapterIds';

// Which works a library update checks on AO3. Only works in the library: a work that
// was only opened (history, search, a link) is cached too, but checking every one of
// those would send AO3 a request per work the reader ever looked at. Works whose
// chapters are all posted are skipped; worksToFill picks those with chapters missing here.
export function worksToCheck(works, libraryIds) {
  const inLibrary = new Set(Array.from(libraryIds, id => String(id)));
  return works.filter(work => inLibrary.has(String(work.id)) && work.chapterCount !== work.currentChapter);
}

// A complete work whose chapters are still missing after this many checks is left alone
// until its numbers change or a month has passed (the reader may have been logged out), and
// one run checks at most this many such works.
export const MAX_FILL_TRIES = 3;
export const FILL_TRIES_LAST = 30 * 24 * 60 * 60 * 1000;
export const MAX_FILLS_PER_RUN = 20;

const fillState = (posted, stored) => `${posted}/${stored}`;

// Complete library works with fewer chapters stored than are posted: added from a list,
// which saves no chapters, or fetched when saving the chapters failed after the work.
// worksToCheck skips them, so their missing chapters would never be found.
// `storedChapters`: work id -> chapters stored. `tries`: see noteFillTry.
export function worksToFill(works, libraryIds, storedChapters, tries, now = Date.now()) {
  const inLibrary = new Set(Array.from(libraryIds, id => String(id)));
  return works
    .filter(work => {
      const id = String(work.id);
      const stored = storedChapters.get(id) || 0;
      if (!inLibrary.has(id) || work.chapterCount !== work.currentChapter) return false;
      if (!(stored < Number(work.currentChapter))) return false;
      const past = tries[id];
      return (
        past?.state !== fillState(work.currentChapter, stored) ||
        past.count < MAX_FILL_TRIES ||
        now - past.at > FILL_TRIES_LAST
      );
    })
    .slice(0, MAX_FILLS_PER_RUN);
}

// The chapters that a work had when it was saved, of which AO3 has `posted` by now. Up to 0.1.8 a number
// was stored without its thousands: "1,234" as 234.
export function postedBefore(saved, posted) {
  // Up to 0.1.7 a bookmark was stored with 0. No work on AO3 has none: how many it had is not known.
  const known = Number(saved) || Infinity;
  if (posted < 1000 || known >= 1000) return known;
  return known + Math.round((posted - known) / 1000) * 1000;
}

/**
 * The new chapters of a work that was saved with `saved` posted ones, as many as there are more by now: { number, id }.
 * `numbers`: those that the stored chapters had before the check, by their ids. An author can put a new one before
 * others, which have later numbers then. Where the library lacked some, the last ones count as new.
 */
export function newChapters({ id: workId, currentChapter: posted, chapters }, saved, numbers) {
  const known = postedBefore(saved, posted);
  if (!(posted > known)) return [];
  // With the second one the only chapter of before gets an id of its own.
  const only = numbers.has(onlyChapterId(workId)) ? onceOnly(workId, chapters)?.id : undefined;
  const others = chapters.filter(({ id, number }) => number <= posted && !(numbers.get(id) <= known) && id !== only);
  // Those that AO3's list does not have yet are without an id here.
  for (let number = chapters.length + 1; number <= posted; number++) others.push({ number });
  return others.slice(known - posted);
}

// Counts a check that left `stored` of `posted` chapters, so that a work AO3 keeps
// answering the same way for is not asked about for ever. Returns the new tries.
export function noteFillTry(tries, workId, posted, stored, now = Date.now()) {
  const { [String(workId)]: past, ...rest } = tries;
  if (stored >= Number(posted)) return rest;
  const state = fillState(posted, stored);
  const count = past?.state === state && now - past.at <= FILL_TRIES_LAST ? past.count + 1 : 1;
  return { ...rest, [String(workId)]: { state, count, at: now } };
}

const OUTSIDE_ERRORS = ['CloudflareBlockedError', 'TimeoutError', 'RequestTimeoutError', 'AbortError'];

// Whether a failed check says something about its work: it is gone, its page cannot be read,
// or its chapters cannot be saved. AO3 being down or slow, a pause, Cloudflare or a phone
// without a network does not, and is not counted as a try.
export function isAboutWork(error, kind) {
  const status = error?.response?.status ?? error?.status;
  return !(
    kind === 'pause' ||
    status === 403 || // refused: a work that is hidden or gone answers 404 or a login page
    status === 408 ||
    status === 418 ||
    status >= 500 ||
    OUTSIDE_ERRORS.includes(error?.name) ||
    /^(network request |failed to fetch|load failed)/i.test(error?.message || '')
  );
}

// How a failed work check counts toward ending the run: 'pause' (AO3 asked for a
// pause, end now), 'work' (this work is gone or hidden, go on), or 'ao3' (AO3 or the
// network failing, counted toward the limit of failures in a row).
export function failureKind(error, isPause) {
  if (isPause(error)) return 'pause';
  const status = error?.response?.status ?? error?.status;
  return status === 404 || status === 410 ? 'work' : 'ao3';
}
