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
// Those of them whose chapters are not stored yet.
const unsure = new Set();

/** What to look for a chapter under, and to save under, when its id can be an old one. */
export const idNow = id => named.get(Number(id)) ?? id;

/**
 * Gives the only chapter of a work this id, or none again. Returns what takes that back if the chapters
 * cannot be stored, unless another refresh of the work has stored them.
 */
export function nameOnly(workId, id) {
  const only = onlyChapterId(workId);
  if (!id) named.delete(only);
  // The first one stays: when the author takes that chapter away, an open reader is not in the next.
  if (!id || named.has(only)) return () => {};
  named.set(only, id);
  unsure.add(only);
  return () => {
    if (unsure.has(only)) named.delete(only);
  };
}

/** Once the chapters are stored. Another refresh that failed can have taken the name back. */
export function keepName(workId, id) {
  nameOnly(workId, id);
  unsure.delete(onlyChapterId(workId));
}

/** For another library, a restored one. */
export const forgetNames = () => named.clear();

// Of two places the later one stays.
const HAS_LATER = `EXISTS (SELECT 1 FROM progress_entries AS own WHERE own.workId = progress_entries.workId
  AND own.chapterID = ? AND own.rowid > progress_entries.rowid)`;

/**
 * The statements that move what a work's tables hold of its only chapter to the id it has now. None may
 * count on the one before: when a phone gets full, SQLite takes the transaction back, and the plugin
 * still runs the statements after it, each for itself. So they ask whether the chapter is stored under
 * that id, unless it need not be (moveAllOnly).
 */
export function moveOnly(workId, id, storedOnly = true) {
  const only = onlyChapterId(workId);
  const moved = [id, workId, only];
  const statements = [
    [
      `UPDATE OR REPLACE progress_entries SET chapterID = ? WHERE workId = ? AND chapterID = ? AND NOT ${HAS_LATER}`,
      [...moved, id],
    ],
    [`DELETE FROM progress_entries WHERE workId = ? AND chapterID = ? AND ${HAS_LATER}`, [workId, only, id]],
    ['UPDATE last_read SET chapterID = ? WHERE workId = ? AND chapterID = ?', moved],
    ['UPDATE updates SET chapterID = ? WHERE workId = ? AND chapterID = ?', moved],
  ];
  if (!storedOnly) return statements;
  return statements.map(([sql, params]) => [`${sql} AND EXISTS (SELECT 1 FROM chapters WHERE id = ?)`, [...params, id]]);
}

/**
 * For the start: the works that have chapters with ids, and something under the id of an only chapter
 * as well. 0.1.7 left the place behind when the second chapter came, and a work that a link stored a
 * second time (mergeLinkedWorks.js) can have been stored with one chapter once and with more later.
 * The author can have taken that chapter away meanwhile; its id may still be in the other tables.
 * Returns these works with the id that the chapter has now, for keepOnlyChapters (onlyChapter.js).
 */
export async function moveAllOnly(db) {
  const [{ rows }] = await db.executeSql(
    `SELECT workId, MIN(id, ${['progress_entries', 'last_read', 'updates'].map(table =>
      `IFNULL((SELECT MIN(chapterID) FROM ${table} WHERE workId = stored.workId AND chapterID > 0), id)`)}) AS id
     FROM (SELECT workId, MIN(id) AS id FROM chapters WHERE id > 0 AND workId IN (
       SELECT workId FROM chapters WHERE id < 0
       UNION SELECT workId FROM progress_entries WHERE chapterID < 0
       UNION SELECT workId FROM last_read WHERE chapterID < 0
       UNION SELECT workId FROM updates WHERE chapterID < 0
     ) GROUP BY workId) AS stored`,
  );
  const works = Array.from({ length: rows.length }, (_, i) => rows.item(i));
  if (!works.length) return works;
  await db.transaction(tx => {
    for (const { workId, id } of works) {
      tx.executeSql('DELETE FROM chapters WHERE id = ?', [onlyChapterId(workId)]);
      moveOnly(workId, id, false).forEach(([sql, params]) => tx.executeSql(sql, params));
    }
  });
  return works;
}
