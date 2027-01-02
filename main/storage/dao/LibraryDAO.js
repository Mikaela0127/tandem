import { Work } from '../models/work';
import { savedWarningStatus } from '../../utils/warningStatus';

const changeListeners = new Set();

/**
 * Be told when works enter or leave the library or change category.
 * @param {() => void} listener
 * @returns {() => void} removes the listener
 */
export function onLibraryChanged(listener) {
  changeListeners.add(listener);
  return () => {
    changeListeners.delete(listener);
  };
}

const changed = () => changeListeners.forEach(listener => listener());

// A title or a keyboard may have ’ or ‘ for an apostrophe. They count as the straight one.
const patternFor = searchTerm => `%${searchTerm.replace(/[‘’]/g, "'")}%`;
const straight = column => `REPLACE(REPLACE(${column}, '’', ''''), '‘', '''')`;

export class LibraryDAO {
  constructor(db) {
    this.db = db;
  }

  // Private helper to map database rows to the Work model
  async _mapWorkRow(row) {
    const workData = {
      id: row.id,
      title: row.title,
      author: row.author,
      kudos: row.kudos,
      hits: row.hits,
      language: row.language,
      updated: row.updated,
      bookmarks: row.bookmarks,
      description: row.description,
      descriptionHTML: row.descriptionHTML, // Correctly mapped here
      currentChapter: row.currentChapter,
      chapterCount: row.chapterCount,
      rating: row.rating,
      category: row.category,
      isCompleted: row.isCompleted ? Boolean(row.isCompleted) : null,
    };

    // Get tags and warnings for this work
    workData.tags = await this.getTagsForWork(row.id);
    workData.warnings = await this.getWarningsForWork(row.id);
    workData.warningStatus = savedWarningStatus(row.warningStatus, workData.warnings);

    const libraryData = {
      dateAdded: row.dateAdded,
      collection: row.collection,
      readIndex: row.readIndex,
    };

    return {
      work: new Work(workData),
      library: libraryData,
    };
  }

  async add(workId, collection = 'Default') {
    if (!workId) {
      throw new Error('Work ID is required');
    }

    // One that is there by now, as after a second tap, keeps its day and its place in "Last Read", and only its
    // category can be another one. One that was read before it was added has its place there by that.
    const [result] = await this.db.executeSql(
      `INSERT OR IGNORE INTO library (workId, dateAdded, collection, readIndex)
       VALUES (?, ?, ?, COALESCE((SELECT MAX(date) FROM history WHERE workId = ?), 0))`,
      [workId, Date.now(), collection, workId],
    );
    if (result.rowsAffected > 0) changed();
    else await this.updateCollection(workId, collection);
  }

  async remove(workId) {
    const [result] = await this.db.executeSql(
      'DELETE FROM library WHERE workId = ?',
      [workId],
    );
    changed();
    return result.rowsAffected > 0;
  }

  async updateReadIndex(workId) {
    const newReadIndex = Date.now();
    await this.db.executeSql(
      'UPDATE library SET readIndex = ? WHERE workId = ?',
      [newReadIndex, workId],
    );
    return newReadIndex;
  }

  async getByPage(
    page = 1,
    pageSize = 20,
    sortType = 'lastRead',
    collection = null,
    startDate = null,
    endDate = null,
  ) {
    const offset = (page - 1) * pageSize;

    let whereClause = '';
    let whereParams = [];

    if (collection) {
      whereClause += ' AND l.collection = ?';
      whereParams.push(collection);
    }

    if (startDate) {
      whereClause += ' AND l.dateAdded >= ?';
      whereParams.push(startDate);
    }

    if (endDate) {
      whereClause += ' AND l.dateAdded <= ?';
      whereParams.push(endDate);
    }

    let orderBy = '';
    switch (sortType) {
      case 'lastRead':
        orderBy = 'ORDER BY l.readIndex DESC';
        break;
      case 'alphabetical':
        orderBy = 'ORDER BY w.title COLLATE NOCASE ASC';
        break;
      case 'dateAdded':
        orderBy = 'ORDER BY l.dateAdded DESC';
        break;
      default:
        orderBy = 'ORDER BY l.readIndex DESC';
    }

    const query = `
      SELECT l.*, w.* FROM library l
      JOIN works w ON l.workId = w.id
      WHERE 1=1 ${whereClause}
      ${orderBy}
      LIMIT ? OFFSET ?
    `;

    const [results] = await this.db.executeSql(query, [
      ...whereParams,
      pageSize,
      offset,
    ]);
    const works = [];

    for (let i = 0; i < results.rows.length; i++) {
      const row = results.rows.item(i);
      works.push(await this._mapWorkRow(row));
    }

    return works;
  }

  async deleteCollection(collection) {
    if (collection === 'Default') {
      throw new Error('Cannot delete the Default collection');
    }

    await this.db.executeSql(
      'UPDATE library SET collection = ? WHERE collection = ?',
      ['Default', collection],
    );
    changed();

    return true;
  }

  async renameCollection(oldName, newName) {
    await this.db.executeSql(
      'UPDATE library SET collection = ? WHERE collection = ?',
      [newName, oldName],
    );
    changed();
    return true;
  }

  async getCollectionsWithCounts() {
    const [results] = await this.db.executeSql(`
      SELECT collection, COUNT(*) as count FROM library 
      GROUP BY collection 
      ORDER BY count DESC
    `);
    return Array.from({ length: results.rows.length }, (_, i) => ({
      name: results.rows.item(i).collection,
      count: results.rows.item(i).count,
    }));
  }

  async getTotalCount(collection = null, startDate = null, endDate = null) {
    let whereClause = '';
    let whereParams = [];

    if (collection) {
      whereClause += ' AND l.collection = ?';
      whereParams.push(collection);
    }

    if (startDate) {
      whereClause += ' AND l.dateAdded >= ?';
      whereParams.push(startDate);
    }

    if (endDate) {
      whereClause += ' AND l.dateAdded <= ?';
      whereParams.push(endDate);
    }

    const query = `
      SELECT COUNT(*) as total FROM library l
      JOIN works w ON l.workId = w.id
      WHERE 1=1 ${whereClause}
    `;

    const [result] = await this.db.executeSql(query, whereParams);
    return result.rows.item(0).total;
  }

  async search(
    searchTerm,
    page = 1,
    pageSize = 20,
    sortType = 'lastRead',
    collection = null,
    startDate = null,
    endDate = null,
  ) {
    const offset = (page - 1) * pageSize;

    let whereClause = '';
    let whereParams = [];

    const searchPattern = patternFor(searchTerm);
    whereClause += ` AND (
      ${straight('w.title')} LIKE ? OR
      ${straight('w.author')} LIKE ? OR
      ${straight('w.description')} LIKE ? OR
      w.category LIKE ? OR
      w.rating LIKE ? OR
      w.id LIKE ? OR
      EXISTS (SELECT 1 FROM work_tags wt JOIN tags t ON wt.tagId = t.id WHERE wt.workId = w.id AND ${straight('t.name')} LIKE ?) OR
      EXISTS (SELECT 1 FROM work_warnings ww JOIN warnings wr ON ww.warningId = wr.id WHERE ww.workId = w.id AND wr.name LIKE ?)
    )`;
    whereParams.push(
      searchPattern,
      searchPattern,
      searchPattern,
      searchPattern,
      searchPattern,
      searchPattern,
      searchPattern,
      searchPattern,
    );

    if (collection) {
      whereClause += ' AND l.collection = ?';
      whereParams.push(collection);
    }

    if (startDate) {
      whereClause += ' AND l.dateAdded >= ?';
      whereParams.push(startDate);
    }

    if (endDate) {
      whereClause += ' AND l.dateAdded <= ?';
      whereParams.push(endDate);
    }

    let orderBy = '';
    switch (sortType) {
      case 'lastRead':
        orderBy = 'ORDER BY l.readIndex DESC';
        break;
      case 'alphabetical':
        orderBy = 'ORDER BY w.title COLLATE NOCASE ASC';
        break;
      case 'dateAdded':
        orderBy = 'ORDER BY l.dateAdded DESC';
        break;
      default:
        orderBy = 'ORDER BY l.readIndex DESC';
    }

    const query = `
      SELECT l.*, w.* FROM library l
      JOIN works w ON l.workId = w.id
      WHERE 1=1 ${whereClause}
      ${orderBy}
      LIMIT ? OFFSET ?
    `;

    const [results] = await this.db.executeSql(query, [
      ...whereParams,
      pageSize,
      offset,
    ]);
    const works = [];

    for (let i = 0; i < results.rows.length; i++) {
      const row = results.rows.item(i);
      works.push(await this._mapWorkRow(row));
    }

    return works;
  }

  async getSearchCount(
    searchTerm,
    collection = null,
    startDate = null,
    endDate = null,
  ) {
    let whereClause = '';
    let whereParams = [];

    const searchPattern = patternFor(searchTerm);
    whereClause += ` AND (
      ${straight('w.title')} LIKE ? OR
      ${straight('w.author')} LIKE ? OR
      ${straight('w.description')} LIKE ? OR
      w.category LIKE ? OR
      w.rating LIKE ? OR
      w.id LIKE ? OR
      EXISTS (SELECT 1 FROM work_tags wt JOIN tags t ON wt.tagId = t.id WHERE wt.workId = w.id AND ${straight('t.name')} LIKE ?) OR
      EXISTS (SELECT 1 FROM work_warnings ww JOIN warnings wr ON ww.warningId = wr.id WHERE ww.workId = w.id AND wr.name LIKE ?)
    )`;
    whereParams.push(
      searchPattern,
      searchPattern,
      searchPattern,
      searchPattern,
      searchPattern,
      searchPattern,
      searchPattern,
      searchPattern,
    );

    if (collection) {
      whereClause += ' AND l.collection = ?';
      whereParams.push(collection);
    }

    if (startDate) {
      whereClause += ' AND l.dateAdded >= ?';
      whereParams.push(startDate);
    }

    if (endDate) {
      whereClause += ' AND l.dateAdded <= ?';
      whereParams.push(endDate);
    }

    const query = `
      SELECT COUNT(*) as total FROM library l
      JOIN works w ON l.workId = w.id
      WHERE 1=1 ${whereClause}
    `;

    const [result] = await this.db.executeSql(query, whereParams);
    return result.rows.item(0).total;
  }

  async getCollections() {
    const [results] = await this.db.executeSql(
      'SELECT DISTINCT collection FROM library ORDER BY collection',
    );
    return Array.from(
      { length: results.rows.length },
      (_, i) => results.rows.item(i).collection,
    );
  }

  async getLibraryEntry(workId) {
    const [results] = await this.db.executeSql(
      'SELECT * FROM library WHERE workId = ?',
      [workId],
    );

    if (results.rows.length === 0) return null;

    const row = results.rows.item(0);
    return {
      workId: row.workId,
      dateAdded: row.dateAdded,
      collection: row.collection,
      readIndex: row.readIndex,
    };
  }

  async updateCollection(workId, collection) {
    await this.db.executeSql(
      'UPDATE library SET collection = ? WHERE workId = ?',
      [collection, workId],
    );
    changed();
  }

  // The ids of every work in the library.
  async workIds() {
    const [results] = await this.db.executeSql('SELECT workId FROM library');
    const ids = [];
    for (let i = 0; i < results.rows.length; i++) ids.push(results.rows.item(i).workId);
    return ids;
  }

  async isInLibrary(workId) {
    const [results] = await this.db.executeSql(
      'SELECT COUNT(*) as count FROM library WHERE workId = ?',
      [workId],
    );
    return results.rows.item(0).count > 0;
  }

  async getTagsForWork(workId) {
    const [results] = await this.db.executeSql(
      `
        SELECT t.name FROM tags t
                             JOIN work_tags wt ON t.id = wt.tagId
        WHERE wt.workId = ?
      `,
      [workId],
    );

    return Array.from(
      { length: results.rows.length },
      (_, i) => results.rows.item(i).name,
    );
  }

  async getWarningsForWork(workId) {
    const [results] = await this.db.executeSql(
      `
      SELECT w.name FROM warnings w
      JOIN work_warnings ww ON w.id = ww.warningId
      WHERE ww.workId = ?
    `,
      [workId],
    );

    return Array.from(
      { length: results.rows.length },
      (_, i) => results.rows.item(i).name,
    );
  }
}