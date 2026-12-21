// Which works a library update checks on AO3. Only works in the library: a work that
// was only opened (history, search, a link) is cached too, but checking every one of
// those would send AO3 a request per work the reader ever looked at. Works whose
// chapters are all known (complete, or every posted chapter already seen) are skipped.
export function worksToCheck(works, libraryIds) {
  const inLibrary = new Set(Array.from(libraryIds, id => String(id)));
  return works.filter(work => inLibrary.has(String(work.id)) && work.chapterCount !== work.currentChapter);
}

// How a failed work check counts toward ending the run: 'pause' (AO3 asked for a
// pause, end now), 'work' (this work is gone or hidden, go on), or 'ao3' (AO3 or the
// network failing, counted toward the limit of failures in a row).
export function failureKind(error, isPause) {
  if (isPause(error)) return 'pause';
  const status = error?.response?.status ?? error?.status;
  return status === 404 || status === 410 ? 'work' : 'ao3';
}
