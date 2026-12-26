import { database as manager } from './DatabaseManager';

let instance = null;

// library.db has one owner, DatabaseManager: it creates and migrates the schema,
// recovers an interrupted restore and keeps the database closed while a backup or
// restore holds it. This module only hands out its connection; opening library.db here
// directly would bypass all of that.
class Database {
  constructor() {
    if (!instance) {
      instance = this;
    }
    return instance;
  }

  static getInstance() {
    return instance;
  }

  // There is deliberately no `db` property: the manager's handle exists before its
  // migrations finish and is closed during a hold. open() waits for both.
  async open() {
    return manager.open();
  }
}

// A work counts as used while it is in the library, the history or the kudos history.
const UNUSED = `id NOT IN (SELECT workId FROM library)
         AND id NOT IN (SELECT workId FROM history)
         AND id NOT IN (SELECT workId FROM kudo_history)`;

// The other tables that hold rows of a work.
const WORK_ROWS = ['chapters', 'progress_entries', 'last_read', 'updates', 'work_tags', 'work_warnings'];

// Deletes the rows of each table itself instead of turning foreign keys on for a cascade:
// that setting covers the whole connection, and SQLite ignores turning it off again while
// a transaction (an update check, say) is open.
export async function clearUnusedCache(db) {
  try {
    const [found] = await db.executeSql(`SELECT COUNT(*) AS count FROM works WHERE ${UNUSED}`);
    const count = found.rows.item(0).count;

    await db.transaction(tx => {
      for (const table of WORK_ROWS) {
        tx.executeSql(`DELETE FROM ${table} WHERE workId IN (SELECT id FROM works WHERE ${UNUSED})`);
      }
      tx.executeSql(`DELETE FROM works WHERE ${UNUSED}`);
    });

    console.log(`Cleared ${count} unused work(s) from cache`);
    return count;
  } catch (error) {
    console.error('Failed to clear unused cache:', error);
    throw error;
  }
}

export const database = new Database();
