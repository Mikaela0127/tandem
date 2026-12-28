import { Work } from '../models/work';
import { savedWarningStatus } from '../../utils/warningStatus';

// Every column of the works table but its id.
const COLUMNS = [
  'title', 'author', 'kudos', 'hits', 'language', 'updated', 'bookmarks',
  'description', 'descriptionHTML', 'currentChapter', 'chapterCount', 'rating',
  'category', 'warningStatus', 'isCompleted', 'words',
];

// A save is one transaction, for a work without its tags looks like one whose author wishes nothing.
// None of its statements may count on the one before (see moveOnly in chapterIds.js), and none of them
// can tell by the work itself whether the transaction still stands. So it begins with a tag that only
// the transaction sees, and each of them asks for that one. Ids start at 1, and no name equals a blob.
const BEGUN = "INSERT OR REPLACE INTO tags (id, name) VALUES (0, x'')";
const STANDS = 'EXISTS (SELECT 1 FROM tags WHERE id = 0)';
const DONE = 'DELETE FROM tags WHERE id = 0';

const rowStatement = work => [
  `UPDATE works SET ${COLUMNS.map(column => `${column} = ?`).join(', ')} WHERE id = ? AND ${STANDS}`,
  [...COLUMNS.map(column => work[column]), work.id],
];

// For the tags or the warnings of a work: the names, and the table that links them to it, in this order.
function nameStatements(workId, names, table, links, key) {
  const statements = [[`DELETE FROM ${links} WHERE workId = ? AND ${STANDS}`, [workId]]];
  for (const name of names) {
    statements.push(
      [
        `INSERT INTO ${table} (name) SELECT ? WHERE NOT EXISTS (SELECT 1 FROM ${table} WHERE name = ?) AND ${STANDS}`,
        [name, name],
      ],
      [
        `INSERT OR IGNORE INTO ${links} (workId, ${key}) SELECT ?, id FROM ${table} WHERE name = ? AND ${STANDS}`,
        [workId, name],
      ],
    );
  }
  return statements;
}

export class WorkDAO {
  constructor(db) {
    this.db = db;
  }

  // Saves a work, new or already stored. Never with REPLACE: that deletes the stored row
  // first, and while foreign keys are on the work's library, progress, history and chapter
  // rows go with it.
  async add(work) {
    const { id, tags = [], warnings = [] } = work;

    if (!id) {
      throw new Error('Work ID is required');
    }

    // The INSERT does nothing when the row exists.
    const insert = [
      `INSERT INTO works (${COLUMNS.join(', ')}, id)
       SELECT ${COLUMNS.map(() => '?').join(', ')}, ?
       WHERE NOT EXISTS (SELECT 1 FROM works WHERE id = ?) AND ${STANDS}`,
      [...COLUMNS.map(column => work[column]), id, id],
    ];
    await this._save([insert, rowStatement(work)], id, tags, warnings);
    return id;
  }

  // The work's row, its tags and its warnings change together, or not at all.
  async _save(rowStatements, id, tags, warnings) {
    const statements = [
      [BEGUN, []],
      ...rowStatements,
      ...nameStatements(id, tags, 'tags', 'work_tags', 'tagId'),
      ...nameStatements(id, warnings, 'warnings', 'work_warnings', 'warningId'),
      [DONE, []],
    ];
    await this.db.transaction(tx => {
      statements.forEach(([sql, params]) => {
        tx.executeSql(sql, params);
      });
    });
  }

  async get(id) {
    const [results] = await this.db.executeSql(
      'SELECT * FROM works WHERE id = ?',
      [id],
    );
    if (results.rows.length === 0) return null;

    const workData = results.rows.item(0);
    workData.tags = await this.getTagsForWork(id);
    workData.warnings = await this.getWarningsForWork(id);
    workData.warningStatus = savedWarningStatus(workData.warningStatus, workData.warnings);

    return new Work({
      ...workData,
      isCompleted: workData.isCompleted ? Boolean(workData.isCompleted) : null,
    });
  }

  async getAll() {
    const [results] = await this.db.executeSql('SELECT * FROM works');
    const works = [];

    for (let i = 0; i < results.rows.length; i++) {
      const workData = results.rows.item(i);
      workData.tags = await this.getTagsForWork(workData.id);
      workData.warnings = await this.getWarningsForWork(workData.id);
      workData.warningStatus = savedWarningStatus(workData.warningStatus, workData.warnings);

      works.push(
        new Work({
          ...workData,
          isCompleted: workData.isCompleted
            ? Boolean(workData.isCompleted)
            : null,
        }),
      );
    }

    return works;
  }

  async countWorks() {
    const [results] = await this.db.executeSql(
      'SELECT COUNT(*) as count FROM works',
    );
    return results.rows.item(0).count;
  }

  async update(work) {
    const { id, tags, warnings } = work;

    if (!id) {
      throw new Error('Work ID is required');
    }

    await this._save([rowStatement(work)], id, tags, warnings);
  }

  async getWorksByTag(tagName) {
    const query = `
      SELECT w.* FROM works w
                        JOIN work_tags wt ON w.id = wt.workId
                        JOIN tags t ON wt.tagId = t.id
      WHERE t.name = ?
    `;

    const [results] = await this.db.executeSql(query, [tagName]);
    const works = [];

    for (let i = 0; i < results.rows.length; i++) {
      const workData = results.rows.item(i);
      workData.tags = await this.getTagsForWork(workData.id);
      workData.warnings = await this.getWarningsForWork(workData.id);
      workData.warningStatus = savedWarningStatus(workData.warningStatus, workData.warnings);

      works.push(
        new Work({
          ...workData,
          isCompleted: workData.isCompleted
            ? Boolean(workData.isCompleted)
            : null,
        }),
      );
    }

    return works;
  }

  async delete(id) {
    await this.db.executeSql('DELETE FROM works WHERE id = ?', [id]);
  }

  async exists(id) {
    const [results] = await this.db.executeSql(
      'SELECT COUNT(*) as count FROM works WHERE id = ?',
      [id],
    );
    return results.rows.item(0).count > 0;
  }

  // In the order AO3 lists them (fandoms first), which is the order they were saved in.
  async getTagsForWork(workId) {
    const [results] = await this.db.executeSql(
      `
      SELECT t.name FROM tags t
                           JOIN work_tags wt ON t.id = wt.tagId
      WHERE wt.workId = ?
      ORDER BY wt.rowid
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

export const normalizeWorkData = (work) => ({
  ...work,
  kudos: work.kudos ?? work.likes ?? null,
  hits: work.hits ?? work.views ?? null,
});
