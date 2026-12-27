import { Chapter } from '../models/chapter';
import { addToDownloadQueue } from '../../downloads/DownloadQueue';
import { getJsonSettings } from '../jsonSettings';
import { keepName, moveOnly, nameOnly, onceOnly, onlyChapterId } from '../chapterIds';

export class ChapterDAO {
  constructor(db) {
    this.db = db;
  }

  async add(chapter) {
    const { id, workId, number, name, date } = chapter;

    const [result] = await this.db.executeSql(
      'INSERT INTO chapters (id, workId, number, name, date) VALUES (?, ?, ?, ?, ?)',
      [id, workId, number, name, date],
    );

    return id;
  }
  async get(id) {
    const [results] = await this.db.executeSql(
      'SELECT * FROM chapters WHERE id = ?',
      [id],
    );
    if (results.rows.length === 0) return null;
    return new Chapter(results.rows.item(0));
  }

  async getChaptersForWork(workId) {
    const [results] = await this.db.executeSql(
      'SELECT * FROM chapters WHERE workId = ? ORDER BY number ASC',
      [workId],
    );
    return Array.from(
      { length: results.rows.length },
      (_, i) => new Chapter(results.rows.item(i)),
    );
  }

  async delete(id) {
    await this.db.executeSql('DELETE FROM chapters WHERE id = ?', [id]);
  }

  /** False for an answer that is older than what is stored. */
  async syncChaptersForWork(workId, newChapters, downloadOnUpdate) {
    const currentChapters = await this.getChaptersForWork(workId);
    // AO3 was asked for these before the chapters had ids of their own: from then on fetchWork asks for them.
    if (newChapters.some(({ id }) => id < 0) && currentChapters.some(({ id }) => id > 0)) return false;

    const currentMap = new Map();
    currentChapters.forEach(c => currentMap.set(c.id, c));

    const transactionOps = [];
    const newIds = new Set();
    // What was read while the work had one chapter belongs to that one, under the id it has now.
    const chapter = onceOnly(workId, newChapters);
    const hadOnly = currentMap.has(onlyChapterId(workId));

    for (const newChap of newChapters) {
      newIds.add(newChap.id);
      const existing = currentMap.get(newChap.id);
      const validDate = newChap.date || Date.now();

      if (existing) {
        transactionOps.push([
          'UPDATE chapters SET number = ?, name = ?, date = ? WHERE id = ?',
          [newChap.number, newChap.name, validDate, newChap.id],
        ]);
      } else {
        transactionOps.push([
          // OR REPLACE: a link used to store a work a second time, under an id with "?view_adult=true",
          // and its chapters with it.
          'INSERT OR REPLACE INTO chapters (id, workId, number, name, date) VALUES (?, ?, ?, ?, ?)',
          [newChap.id, workId, newChap.number, newChap.name, validDate],
        ]);

        const jsonSetting = await getJsonSettings();
        const isNew = !(hadOnly && newChap.id === chapter?.id);
        if (jsonSetting.downloadOnUpdate && downloadOnUpdate && isNew) {
          await addToDownloadQueue({
            workId: newChap.workId,
            chapterId: newChap.id,
          });
        }
      }
    }

    if (chapter) transactionOps.push(...moveOnly(workId, chapter.id));

    for (const oldChap of currentChapters) {
      if (!newIds.has(oldChap.id)) {
        // Not if the new ones could not be stored; the only chapter goes with its place (moveOnly).
        transactionOps.push([
          'DELETE FROM chapters WHERE id = ? AND EXISTS (SELECT 1 FROM chapters WHERE id = ?)',
          [oldChap.id, (chapter ?? newChapters[0])?.id],
        ]);
      }
    }

    if (transactionOps.length > 0) {
      // Right before the transaction: a place that is saved from here on comes too late to be moved.
      // None again only for a work that is stored anew: else another refresh is just giving it one.
      const takeBack = chapter || !currentChapters.length ? nameOnly(workId, chapter?.id) : () => {};
      try {
        await this.db.transaction(tx => {
          transactionOps.forEach(([query, params]) => {
            tx.executeSql(query, params);
          });
        });
      } catch (error) {
        takeBack();
        throw error;
      }
      if (chapter) keepName(workId, chapter.id);
    }
    return true;
  }

  // Whether a chapter of the work is stored, or was read, under an id that AO3 gave it. Up to 0.1.7 the
  // chapter lost it when the dates were switched off, and the place stayed behind.
  async hadOwnIds(workId) {
    const [{ rows }] = await this.db.executeSql(
      `SELECT id FROM chapters WHERE workId = ? AND id > 0
       UNION SELECT chapterID FROM progress_entries WHERE workId = ? AND chapterID > 0`,
      [workId, workId],
    );
    return rows.length > 0;
  }

  // How many chapters each library work has stored: work id -> count. A work
  // without any is not in the map.
  async countByLibraryWork() {
    const [results] = await this.db.executeSql(
      `SELECT workId, COUNT(*) AS count FROM chapters
       WHERE workId IN (SELECT workId FROM library) GROUP BY workId`,
    );
    const counts = new Map();
    for (let i = 0; i < results.rows.length; i++) {
      const row = results.rows.item(i);
      counts.set(String(row.workId), row.count);
    }
    return counts;
  }

  async countChapters() {
    const [results] = await this.db.executeSql(
      'SELECT COUNT(*) as count FROM chapters',
    );
    return results.rows.item(0).count;
  }
}
