/**
 * The chapter of a work that has only one: AO3 names no id for it, so it has the negated one of the
 * work. With the second chapter it gets an id of its own.
 */
export const onlyChapterId = workId => -parseInt(workId, 10);

/**
 * The chapter that once was the only one, if this list is not that of a work of one chapter. It is the
 * oldest: AO3 counts its ids up, and an author can put a new chapter before it.
 */
export const onceOnly = (workId, chapters) =>
  chapters.some(({ id }) => id === onlyChapterId(workId))
    ? undefined
    : chapters.reduce((oldest, chapter) => (oldest?.id < chapter.id ? oldest : chapter), undefined);

// The new ids, by the old ones, since the app was started: a reader that is open and a translation on
// its way go on with the old one.
const named = new Map();

/** What to look for a chapter under, and to save under, when its id can be an old one. */
export const idNow = id => named.get(Number(id)) ?? id;

/** Gives the only chapter of a work this id, or none again. Returns what takes that back. */
export function nameOnly(workId, id) {
  const only = onlyChapterId(workId);
  if (!id) named.delete(only);
  // The first one stays: when the author takes that chapter away, an open reader is not in the next.
  if (!id || named.has(only)) return () => {};
  named.set(only, id);
  return () => named.delete(only);
}

/** For another library, a restored one. */
export const forgetNames = () => named.clear();

/** The statements that move what a work's tables hold of its only chapter to the id it has now. */
export function moveOnly(workId, id) {
  const only = onlyChapterId(workId);
  const moved = [id, workId, only];
  return [
    // Of two places the later one stays.
    [
      `DELETE FROM progress_entries WHERE chapterID = ? AND workId = ? AND rowid <
         (SELECT rowid FROM progress_entries WHERE chapterID = ? AND workId = ?)`,
      [id, workId, only, workId],
    ],
    ['UPDATE OR IGNORE progress_entries SET chapterID = ? WHERE workId = ? AND chapterID = ?', moved],
    ['DELETE FROM progress_entries WHERE workId = ? AND chapterID = ?', [workId, only]],
    ['UPDATE last_read SET chapterID = ? WHERE workId = ? AND chapterID = ?', moved],
    ['UPDATE updates SET chapterID = ? WHERE workId = ? AND chapterID = ?', moved],
  ];
}
