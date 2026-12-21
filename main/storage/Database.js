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

  // Always the manager's current connection (null while closed or held), never a copy
  // that could outlive a close.
  get db() {
    return manager.db;
  }

  async open() {
    return manager.open();
  }
}

export async function clearUnusedCache(db) {
  try {
    await db.executeSql('PRAGMA foreign_keys = ON;');

    const [result] = await db.executeSql(
      `DELETE FROM works
       WHERE id NOT IN (SELECT workId FROM library)
         AND id NOT IN (SELECT workId FROM history)
         AND id NOT IN (SELECT workId FROM kudo_history)`,
    );

    console.log(`Cleared ${result.rowsAffected} unused work(s) from cache`);
    return result.rowsAffected;
  } catch (error) {
    console.error('Failed to clear unused cache:', error);
    throw error;
  }
}

export const database = new Database();
