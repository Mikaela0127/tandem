import { Chapter } from '../models/chapter';
import { addToDownloadQueue } from '../../downloads/DownloadQueue';
import { getJsonSettings } from '../jsonSettings';
import { onceOnly, onlyChapterId } from '../chapterIds';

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

  async syncChaptersForWork(workId, newChapters, downloadOnUpdate) {
    const currentChapters = await this.getChaptersForWork(workId);

    const currentMap = new Map();
    currentChapters.forEach(c => currentMap.set(c.id, c));

    const transactionOps = [];
    const newIds = new Set();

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
        if (jsonSetting.downloadOnUpdate && downloadOnUpdate) {
          await addToDownloadQueue({
            workId: newChap.workId,
            chapterId: newChap.id,
          });
        }
      }
    }

    // What was read while the work had one chapter belongs to that one, under the id it has now. Of two
    // places the later one stays: a reader that was open meanwhile goes on saving under the old id.
    const chapter = onceOnly(workId, newChapters);
    if (chapter) {
      const moved = [chapter.id, workId, onlyChapterId(workId)];
      transactionOps.push(
        [
          `DELETE FROM progress_entries WHERE chapterID = ? AND workId = ? AND rowid <
             (SELECT rowid FROM progress_entries WHERE chapterID = ? AND workId = ?)`,
          [chapter.id, workId, onlyChapterId(workId), workId],
        ],
        ['UPDATE OR IGNORE progress_entries SET chapterID = ? WHERE workId = ? AND chapterID = ?', moved],
        ['DELETE FROM progress_entries WHERE workId = ? AND chapterID = ?', moved.slice(1)],
        ['UPDATE last_read SET chapterID = ? WHERE workId = ? AND chapterID = ?', moved],
      );
    }

    for (const oldChap of currentChapters) {
      if (!newIds.has(oldChap.id)) {
        transactionOps.push([
          'DELETE FROM chapters WHERE id = ?',
          [oldChap.id],
        ]);
      }
    }

    if (transactionOps.length > 0) {
      await this.db.transaction(tx => {
        transactionOps.forEach(([query, params]) => {
          tx.executeSql(query, params);
        });
      });
    }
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
