import { GLOSSARY_SCHEMA } from '../translation/glossary/store';

const TABLES = [
  'library', 'history', 'kudo_history', 'progress_entries', 'last_read', 'updates', 'chapters', 'work_tags', 'work_warnings',
];

/**
 * Up to 0.1.7 a link with more after the number stored its work under an id like "7?view_adult=true".
 * Such a work is the one with that number: the two would take the chapters from each other.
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
      const both = [String(parseInt(id, 10)), id];
      for (const table of TABLES) {
        tx.executeSql(`UPDATE OR IGNORE ${table} SET workId = ? WHERE workId = ?`, both);
        tx.executeSql(`DELETE FROM ${table} WHERE workId = ?`, [id]);
      }
      tx.executeSql("UPDATE glossary SET scope_key = ? WHERE scope = 'work' AND scope_key = ?", both);
      // The one with more chapters was read later. Of two with as many, one that says it is complete
      // goes: the library update would never look for new chapters.
      tx.executeSql(
        `DELETE FROM works WHERE id = ? AND EXISTS (
           SELECT 1 FROM works AS linked WHERE linked.id = ? AND (linked.currentChapter > works.currentChapter
             OR (linked.currentChapter = works.currentChapter AND works.chapterCount = works.currentChapter)))`,
        both,
      );
      tx.executeSql('UPDATE OR IGNORE works SET id = ? WHERE id = ?', both);
      tx.executeSql('DELETE FROM works WHERE id = ?', [id]);
    }
  });
}
