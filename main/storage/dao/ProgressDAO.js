import { nextUp } from '../../utils/readingProgress';
import { idNow } from '../chapterIds';

// `offset`: 0 to 1 within the paragraph, 1 to 2 within its translation (positionScript).
export function normalizeAnchor(anchor) {
  if (!anchor) return null;
  const seg = Number(anchor.seg);
  const offset = Number(anchor.offset);
  if (anchor.seg === null || anchor.seg === undefined || !Number.isInteger(seg) || seg < 0) return null;
  if (anchor.offset === null || anchor.offset === undefined || !Number.isFinite(offset)) return null;
  return { seg, offset: Math.max(0, Math.min(2, offset)) };
}

// Screens under the reader show progress too, and the reader may save after it has
// closed (the save is debounced), so they are told of each save instead of reading
// again when they come back.
const saveListeners = new Set();
const openListeners = new Set();

function addTo(listeners, listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Calls `listener({ workId, chapterID, progress, anchor })` after each saved position. `anchor`, if it has one,
 * is the very object that was handed over, by which whoever saved it knows it again.
 * @returns {() => void} removes the listener
 */
export const onProgressSaved = listener => addTo(saveListeners, listener);

/**
 * Calls `listener({ workId, chapterID })` after a chapter was opened (setLastRead).
 * @returns {() => void} removes the listener
 */
export const onChapterOpened = listener => addTo(openListeners, listener);

export class ProgressDAO {
  constructor(db) {
    this.db = db;
  }

  /**
   * Set progress for a specific chapter in a work
   * @param {string} workId - The work ID
   * @param {number} chapterID - The chapter ID (corresponds to chapters.id)
   * @param {number} progress - Progress as a float (0.0 to 1.0)
   * @param {{seg: number, offset: number}|null} anchor - Paragraph anchor for the same
   *   position (index of the block at the top of the screen, fraction scrolled past).
   *   Null clears it, so a stale anchor never outlives a new progress value.
   */
  async set(workId, chapterID, progress, anchor = null) {
    chapterID = idNow(chapterID);
    const validProgress = Math.max(0.0, Math.min(1.0, Number(progress) || 0));
    const validAnchor = normalizeAnchor(anchor);

    await this.db.executeSql(
      'INSERT OR REPLACE INTO progress_entries (workId, chapterID, progress, anchor_seg, anchor_offset) VALUES (?, ?, ?, ?, ?)',
      [
        workId,
        chapterID,
        validProgress,
        validAnchor ? validAnchor.seg : null,
        validAnchor ? validAnchor.offset : null,
      ]
    );
    saveListeners.forEach(listener => listener({ workId, chapterID, progress: validProgress, anchor: anchor ?? undefined }));
  }

  /**
   * Remembers the chapter that was opened: there the work goes on (nextUp), also when no
   * position in it is ever saved, because it fits on the screen.
   */
  async setLastRead(workId, chapterID) {
    chapterID = idNow(chapterID);
    await this.db.executeSql('INSERT OR REPLACE INTO last_read (workId, chapterID) VALUES (?, ?)', [
      workId,
      chapterID,
    ]);
    openListeners.forEach(listener => listener({ workId, chapterID }));
  }

  /**
   * The chapters of a work that were read, the one read last first: the one opened last,
   * then the others by their last saved position. REPLACE gives a position a new row each
   * time, so the newest row is the latest. A library from before last_read has only those.
   * @returns {Promise<number[]>} chapter ids
   */
  async getReadOrder(workId) {
    const [results] = await this.db.executeSql(
      `SELECT chapterID FROM (
         SELECT chapterID, 1 AS opened, 0 AS saved FROM last_read WHERE workId = ?
         UNION ALL
         SELECT chapterID, 0, rowid FROM progress_entries WHERE workId = ?
       )
       GROUP BY chapterID ORDER BY MAX(opened) DESC, MAX(saved) DESC`,
      [workId, workId]
    );
    return Array.from({ length: results.rows.length }, (_, i) => results.rows.item(i).chapterID);
  }

  /**
   * Get the saved position for a chapter: progress plus the paragraph anchor, if any.
   * @returns {Promise<{progress: number, anchor: {seg: number, offset: number}|null}>}
   */
  async getPosition(workId, chapterID) {
    chapterID = idNow(chapterID);
    const [results] = await this.db.executeSql(
      'SELECT progress, anchor_seg, anchor_offset FROM progress_entries WHERE chapterID = ? AND workId = ?',
      [chapterID, workId]
    );

    if (results.rows.length === 0) {
      return { progress: 0.0, anchor: null };
    }

    const row = results.rows.item(0);
    return {
      progress: row.progress || 0.0,
      anchor: normalizeAnchor({ seg: row.anchor_seg, offset: row.anchor_offset }),
    };
  }

  /**
   * Get progress for a specific chapter in a work
   * @param {string} workId - The work ID
   * @param {number} chapterID - The chapter ID (corresponds to chapters.id)
   * @returns {Promise<number>} Progress as a float (0.0 to 1.0)
   */
  async get(workId, chapterID) {
    const [results] = await this.db.executeSql(
      'SELECT progress FROM progress_entries WHERE chapterID = ? AND workId = ?',
      [chapterID, workId]
    );

    if (results.rows.length === 0) {
      return 0.0; // Return 0.0 if no progress entry found
    }

    return results.rows.item(0).progress || 0.0;
  }

  /**
   * Get all progress for chapters in a work
   * @param {string} workId - The work ID
   * @returns {Promise<Array>} Array of objects with chapterID and progress
   */
  async getProgressList(workId) {
    const [results] = await this.db.executeSql(
      'SELECT chapterID, progress FROM progress_entries WHERE workId = ? ORDER BY chapterID ASC',
      [workId]
    );

    return Array.from({ length: results.rows.length }, (_, i) => {
      const row = results.rows.item(i);
      return {
        chapterID: row.chapterID,
        progress: row.progress || 0.0
      };
    });
  }

  /**
   * Where the reader is in each of these works: what nextUp() says, and the number of
   * chapters as `total`. Works not started are left out.
   * @param {string[]} workIds
   * @returns {Promise<Map<string, object>>} by work id
   */
  async readingIn(workIds) {
    const readings = new Map();
    if (!workIds.length) return readings;
    const [results] = await this.db.executeSql(
      `SELECT C.workId, C.id, COALESCE(P.progress, 0.0) AS progress,
         L.workId IS NOT NULL AS opened, P.rowid AS saved
       FROM chapters C
       LEFT JOIN progress_entries P ON P.chapterID = C.id AND P.workId = C.workId
       LEFT JOIN last_read L ON L.chapterID = C.id AND L.workId = C.workId
       WHERE C.workId IN (${workIds.map(() => '?').join(', ')})
         AND (EXISTS (SELECT 1 FROM progress_entries S WHERE S.workId = C.workId AND S.progress > 0)
           OR EXISTS (SELECT 1 FROM last_read R WHERE R.workId = C.workId))
       ORDER BY C.workId, C.number ASC`,
      workIds.map(String)
    );

    const works = new Map();
    for (let i = 0; i < results.rows.length; i++) {
      const row = results.rows.item(i);
      const id = String(row.workId);
      if (!works.has(id)) works.set(id, { chapters: [], progress: {}, read: [] });
      const work = works.get(id);
      work.chapters.push({ id: row.id });
      work.progress[row.id] = row.progress;
      if (row.opened || row.saved) work.read.push(row);
    }
    works.forEach(({ chapters, progress, read }, id) => {
      // As in getReadOrder.
      read.sort((a, b) => b.opened - a.opened || b.saved - a.saved);
      const next = nextUp(chapters, progress, read.map(row => row.id));
      if (next.started) readings.set(id, { ...next, total: chapters.length });
    });
    return readings;
  }

  /**
   * Set progress for multiple chapters at once
   * @param {string} workId - The work ID
   * @param {Array} progressList - Array of {chapterID, progress} objects
   */
  async setMultiple(workId, progressList) {
    const transaction = [];

    for (const item of progressList) {
      const validProgress = Math.max(0.0, Math.min(1.0, item.progress));
      transaction.push([
        'INSERT OR REPLACE INTO progress_entries (workId, chapterID, progress) VALUES (?, ?, ?)',
        [workId, item.chapterID, validProgress]
      ]);
    }

    await this.db.transaction(tx => {
      transaction.forEach(([query, params]) => {
        tx.executeSql(query, params);
      });
    });
  }

  /**
   * Reset progress for all chapters in a work by deleting their entries.
   * This means their progress will default to 0.0 when fetched.
   * @param {string} workId - The work ID
   */
  async resetProgress(workId) {
    await this.db.executeSql(
      'DELETE FROM progress_entries WHERE workId = ?',
      [workId]
    );
  }

  /**
   * Get overall progress for a work (average of all chapters with progress entries)
   * @param {string} workId - The work ID
   * @returns {Promise<number>} Overall progress as a float (0.0 to 1.0)
   */
  async getOverallProgress(workId) {
    const [results] = await this.db.executeSql(
      'SELECT AVG(progress) as averageProgress FROM progress_entries WHERE workId = ?',
      [workId]
    );

    if (results.rows.length === 0) {
      return 0.0;
    }

    return results.rows.item(0).averageProgress || 0.0;
  }

  /**
   * Get chapters with specific progress status, joining with chapters table for metadata.
   * Chapters without an entry in progress_entries will be treated as 0.0 progress.
   * @param {string} workId - The work ID
   * @param {number} minProgress - Minimum progress (default: 0.0)
   * @param {number} maxProgress - Maximum progress (default: 1.0)
   * @returns {Promise<Array>} Array of chapter objects matching criteria
   */
  async getChaptersByProgress(workId, minProgress = 0.0, maxProgress = 1.0) {
    const [results] = await this.db.executeSql(
      `SELECT 
         C.id as chapterID, 
         C.number, 
         C.name, 
         COALESCE(P.progress, 0.0) as progress 
       FROM chapters C 
       LEFT JOIN progress_entries P ON C.id = P.chapterID AND C.workId = P.workId
       WHERE C.workId = ? AND COALESCE(P.progress, 0.0) >= ? AND COALESCE(P.progress, 0.0) <= ? 
       ORDER BY C.number ASC`,
      [workId, minProgress, maxProgress]
    );

    return Array.from({ length: results.rows.length }, (_, i) => {
      const row = results.rows.item(i);
      return {
        chapterID: row.chapterID,
        number: row.number,
        name: row.name,
        progress: row.progress || 0.0
      };
    });
  }
}
