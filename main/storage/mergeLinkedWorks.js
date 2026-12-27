import { GLOSSARY_SCHEMA } from '../translation/glossary/store';

// With what tells a work's rows apart. A row that is there twice stays as the work itself has it.
const TABLES = [
  ['library', '1'], ['kudo_history', '1'], ['last_read', '1'], // one row for each work
  ['progress_entries', 'chapterID'], ['work_tags', 'tagId'], ['work_warnings', 'warningId'],
  ['history', 'id'], ['updates', 'id'], ['chapters', 'id'],
];

// Of the two rows in `works` the one with more chapters was read later. Of two with as many, one that
// says it is complete goes: the library update would never look for new chapters.
const OTHER_STAYS = `EXISTS (SELECT 1 FROM works AS other WHERE other.id = ? AND (other.currentChapter > works.currentChapter
  OR (other.currentChapter = works.currentChapter AND other.chapterCount IS NOT other.currentChapter)))`;
const NOTHING_LEFT = TABLES.map(([table]) => `NOT EXISTS (SELECT 1 FROM ${table} WHERE workId = works.id)`).join(' AND ');

/**
 * Up to 0.1.7 a link with more after the number stored its work under an id like "7?view_adult=true".
 * Such a work is the one with that number: the two would take the chapters from each other.
 * As in moveOnly (chapterIds.js) no statement counts on the one before. The row in `works` goes last, for
 * by that the next start finds what is left to do.
 */
export async function mergeLinkedWorks(db) {
  // CO3 counts its versions too: its library can have the number of this one and no word lists.
  for (const sql of GLOSSARY_SCHEMA) await db.executeSql(sql);
  // A word list stays when its work is cleared as unused.
  const [found] = await db.executeSql(
    `SELECT id FROM works WHERE id GLOB '[0-9]*[^0-9]*'
     UNION SELECT scope_key FROM glossary WHERE scope = 'work' AND scope_key GLOB '[0-9]*[^0-9]*'`,
  );
  if (!found.rows.length) return;
  await db.transaction(tx => {
    for (let i = 0; i < found.rows.length; i++) {
      const { id } = found.rows.item(i);
      const work = String(parseInt(id, 10));
      for (const [table, key] of TABLES) {
        tx.executeSql(`UPDATE OR IGNORE ${table} SET workId = ? WHERE workId = ?`, [work, id]);
        tx.executeSql(`DELETE FROM ${table} WHERE workId = ? AND ${key} IN (SELECT ${key} FROM ${table} WHERE workId = ?)`, [id, work]);
      }
      tx.executeSql("UPDATE glossary SET scope_key = ? WHERE scope = 'work' AND scope_key = ?", [work, id]);
      tx.executeSql(`UPDATE OR REPLACE works SET id = ? WHERE id = ? AND ${NOTHING_LEFT} AND NOT ${OTHER_STAYS}`, [work, id, work]);
      tx.executeSql(`DELETE FROM works WHERE id = ? AND ${NOTHING_LEFT} AND ${OTHER_STAYS}`, [id, work]);
    }
  });
}
