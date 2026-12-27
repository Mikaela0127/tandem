import SQLite from 'react-native-sqlite-storage';
import { Platform } from 'react-native';
import {
  from1to2,
  from2to3,
  from3to4,
  from4to5,
  from5to6,
  from6to7,
  from7to8,
  from8to9,
} from './dbMigration';
import { forgetNames, moveAllOnly } from './chapterIds';
import { mergeLinkedWorks } from './mergeLinkedWorks';
import { recoverInterruptedRestore } from './restoreSteps';

// Keep in step with Database.js, which runs the same migrations.
const TARGET_VERSION = 9;

// What the DAOs read and write.
export const LIBRARY_COLUMNS = {
  works: [
    'id', 'title', 'author', 'kudos', 'hits', 'language', 'updated', 'bookmarks', 'description',
    'descriptionHTML', 'currentChapter', 'chapterCount', 'rating', 'category', 'warningStatus',
    'isCompleted', 'words',
  ],
  chapters: ['id', 'workId', 'number', 'name', 'date'],
  progress_entries: ['workId', 'chapterID', 'progress', 'anchor_seg', 'anchor_offset'],
  last_read: ['workId', 'chapterID'],
  tags: ['id', 'name'],
  work_tags: ['workId', 'tagId'],
  warnings: ['id', 'name'],
  work_warnings: ['workId', 'warningId'],
  history: ['id', 'workId', 'date', 'chapter', 'chapterEnd'],
  kudo_history: ['workId', 'date'],
  settings: [
    'id', 'theme', 'isIncognitoMode', 'viewMode', 'fontSize', 'useCustomSize', 'font',
    'fontFamily', 'useCustomFont',
  ],
  library: ['workId', 'dateAdded', 'collection', 'readIndex'],
  updates: ['id', 'workId', 'chapterNumber', 'chapterID', 'date'],
};

function toResultSet(raw) {
  if (Array.isArray(raw)) {
    return {
      rows: {
        length: raw.length,
        item: (i) => raw[i],
      },
      rowsAffected: 0,
      insertId: undefined,
    };
  }
  return {
    rows: {
      length: 0,
      item: () => undefined,
    },
    rowsAffected: raw?.changes ?? 0,
    insertId: raw?.lastInsertRowid,
  };
}

SQLite.enablePromise(true);

let instance = null;

// A restore the app was ended in the middle of (restoreSteps.js) is finished or cleared away
// before the first open, and again only when a restore asks for it (recheckInterruptedRestore).
// The app's restart (react-native-restart) may recreate only the activity, keeping this JS
// runtime and its state, so a restart is not a new process here.
let restoreChecked = false;

// Thrown to a task that began before a restore: what it knows is about the library that was
// there then.
export class LibraryReplacedError extends Error {
  constructor() {
    super('The library was replaced by a backup');
    this.name = 'LibraryReplacedError';
  }
}

// What open() gives out. Its statements wait while a backup or restore keeps the database
// closed, and reject once a restore has replaced the library it was opened on.
class LibraryHandle {
  constructor(manager) {
    this.executeSql = (...args) => manager._use(this, db => db.executeSql(...args));
    this.transaction = (...args) => manager._use(this, db => db.transaction(...args));
    this.sqlBatch = (...args) => manager._use(this, db => db.sqlBatch(...args));
  }
}

class DatabaseManager {
  constructor() {
    if (!instance) {
      this.db = null;
      this._held = null;
      this._handle = new LibraryHandle(this);
      this._statements = 0; // under way
      this._whenIdle = null;
      this._restoreFinished = false;
      instance = this;
    }
    return instance;
  }

  static getInstance() {
    return instance;
  }

  // Waits while a backup or restore holds the database closed (see hold()). Every open
  // of library.db goes through here: Database.js delegates to it.
  async open() {
    await this._ready();
    return this._handle;
  }

  // The plugin's own connection, open and migrated.
  async _ready() {
    for (;;) {
      while (this._held) await this._held;
      if (!this._openPromise) {
        if (this.db) return this.db;
        // this.db is set before the schema and migrations run: until they finish,
        // callers wait for this promise instead of taking the handle. A failed open
        // leaves no half-migrated handle behind.
        this._openPromise = this._doOpen()
          .catch(async error => {
            const db = this.db;
            this.db = null;
            if (db && db.close) await db.close().catch(() => {});
            throw error;
          })
          .finally(() => {
            this._openPromise = null;
          });
      }
      const db = await this._openPromise;
      // A hold that began while this open ran closes the database again: wait for it.
      if (!this._held) return db;
    }
  }

  async _use(handle, run) {
    for (;;) {
      if (handle !== this._handle) throw new LibraryReplacedError();
      if (!this._held && !this._openPromise && this.db) break;
      await this._ready();
    }
    this._statements++;
    try {
      return await run(this.db);
    } finally {
      this._statements--;
      if (!this._statements && this._whenIdle) this._whenIdle();
    }
  }

  // After a restore: tasks that began before it can no longer read or write.
  libraryReplaced() {
    this._handle = new LibraryHandle(this);
    forgetNames();
  }

  // False for what open() gave before a restore.
  isCurrent(handle) {
    return handle === this._handle;
  }

  // Closes the database and keeps it closed until the returned release() is called:
  // open() waits meanwhile, so nothing (a library update in the foreground, a
  // whole-work job) reopens or recreates library.db while a backup reads it or a
  // restore moves files.
  async hold() {
    while (this._held) await this._held;
    let release;
    const held = new Promise(resolve => {
      release = resolve;
    });
    this._held = held;
    const letGo = () => {
      if (this._held === held) {
        this._held = null;
        release();
      }
    };
    try {
      if (this._openPromise) await this._openPromise.catch(() => {});
      // SQLite does not close during a transaction.
      while (this._statements) {
        await new Promise(resolve => {
          this._whenIdle = resolve;
        });
      }
      await this.close();
      // A backup or restore may start before any open has run the recovery (the
      // startup open failed, say). Run it now, while nothing can open: otherwise a
      // backup would find no library.db and a restore would discard the old file the
      // recovery puts back.
      await this._recover();
    } catch (error) {
      letGo();
      throw error;
    }
    return letGo;
  }

  async _recover() {
    if (restoreChecked || (Platform.OS !== 'ios' && Platform.OS !== 'android')) return;
    if (await recoverInterruptedRestore()) {
      this._restoreFinished = true;
      this.libraryReplaced();
    }
    restoreChecked = true;
  }

  async _doOpen() {
    if (Platform.OS === 'ios' || Platform.OS === 'android') {
      await this._recover();
      this.db = await SQLite.openDatabase({
        name: 'library.db',
        location: 'default',
      });
    } else {
      const { ipcRenderer } = window.require('electron');

      this.db = {
        executeSql: async (sql, params = []) => {
          const raw = await ipcRenderer.invoke('db:exec', sql, params);
          return [toResultSet(raw)];
        },
        transaction: async (fn) => {
          const ops = [];
          const tx = {
            executeSql: (sql, params = []) => {
              ops.push({ sql, params });
            },
          };
          fn(tx);
          await ipcRenderer.invoke('db:transaction', ops);
        },
      };
    }

    await this.initializeSchema();
    await this.runMigrations();
    await mergeLinkedWorks(this.db).catch(error => console.error('Error merging works of links:', error));
    this.onlyMoved = await moveAllOnly(this.db).catch(error => {
      console.error('Error moving what belongs to only chapters:', error);
      return [];
    });

    return this.db;
  }

  // Runs the interrupted-restore recovery now if no open has run it yet (see hold()).
  async ensureRecovered() {
    if (!restoreChecked) (await this.hold())();
  }

  // True once after the recovery finished a restore: the settings changed as well.
  takeRestoreFinished() {
    const finished = this._restoreFinished;
    this._restoreFinished = false;
    return finished;
  }

  // Brings the staged file `name` to this version, as an open would, and throws if that
  // cannot be done: nothing has been replaced yet.
  async prepareLibraryFile(name) {
    const db = await SQLite.openDatabase({ name, location: 'default' });
    const value = async sql => {
      const [{ rows }] = await db.executeSql(sql);
      return rows.length ? Object.values(rows.item(0))[0] : undefined;
    };
    try {
      if ((await value('PRAGMA quick_check(1);')) !== 'ok') throw new Error('The library in this backup is damaged');
      if (!(await value("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'works';"))) {
        throw new Error('This backup has no library');
      }
      if ((await value('PRAGMA user_version;')) > TARGET_VERSION) {
        throw new Error('This backup was made by a newer version of Tandem');
      }
      const staged = Object.create(this, { db: { value: db } });
      await staged.initializeSchema();
      await staged.runMigrations();
      // CO3 counts its versions too: the same number need not mean the same tables.
      for (const [table, columns] of Object.entries(LIBRARY_COLUMNS)) {
        await db.executeSql(`SELECT ${columns.join(', ')} FROM ${table} LIMIT 1;`);
      }
    } finally {
      await db.close();
    }
  }

  // A restore that is decided but not done: the next open runs the recovery again.
  recheckInterruptedRestore() {
    restoreChecked = false;
  }

  async close() {
    if (this.db) {
      if (this.db.close) {
        await this.db.close();
      }
      this.db = null;
    }
  }

  async getDatabaseVersion() {
    try {
      const [results] = await this.db.executeSql('PRAGMA user_version;');
      const version = results.rows.item(0).user_version;
      return version === 0 ? 1 : version;
    } catch (error) {
      console.error("Failed to get database version:", error);
      return 1;
    }
  }

  async setDatabaseVersion(version) {
    await this.db.executeSql(`PRAGMA user_version = ${version};`);
  }

  async initializeSchema() {
    const queries = [
      `CREATE TABLE IF NOT EXISTS works (
                                          id TEXT PRIMARY KEY,
                                          title TEXT NOT NULL,
                                          author TEXT NOT NULL,
                                          kudos INTEGER DEFAULT 0,
                                          hits INTEGER DEFAULT 0,
                                          language TEXT,
                                          updated INTEGER,
                                          bookmarks INTEGER DEFAULT 0,
                                          description TEXT,
                                          descriptionHTML TEXT,
                                          currentChapter INTEGER DEFAULT 1,
                                          chapterCount INTEGER,
                                          rating TEXT DEFAULT 'Not Rated',
                                          category TEXT DEFAULT 'None',
                                          warningStatus TEXT DEFAULT 'NoWarningsApply',
                                          isCompleted INTEGER,
                                          words INTEGER
       );`,
      `CREATE TABLE IF NOT EXISTS chapters (
                                             id INTEGER PRIMARY KEY,
                                             workId TEXT NOT NULL,
                                             number INTEGER NOT NULL,
                                             name TEXT,
                                             date INTEGER,
                                             FOREIGN KEY (workId) REFERENCES works (id) ON DELETE CASCADE
        );`,
      `CREATE TABLE IF NOT EXISTS progress_entries (
                                                     workId TEXT NOT NULL,
                                                     chapterID INTEGER NOT NULL,
                                                     progress REAL DEFAULT 0.0,
                                                     anchor_seg INTEGER,
                                                     anchor_offset REAL,
                                                     PRIMARY KEY (workId, chapterID),
        FOREIGN KEY (workId) REFERENCES works (id) ON DELETE CASCADE,
        FOREIGN KEY (chapterID) REFERENCES chapters (id) ON DELETE CASCADE
        );`,
      // The chapter of a work that was opened last. The history has it as a place in the list of
      // chapters, which is another chapter's once the author has taken one away.
      `CREATE TABLE IF NOT EXISTS last_read (
                                              workId TEXT PRIMARY KEY,
                                              chapterID INTEGER NOT NULL
        );`,
      `CREATE TABLE IF NOT EXISTS tags (
                                         id INTEGER PRIMARY KEY AUTOINCREMENT,
                                         name TEXT UNIQUE NOT NULL
       );`,
      `CREATE TABLE IF NOT EXISTS work_tags (
                                              workId TEXT NOT NULL,
                                              tagId INTEGER NOT NULL,
                                              FOREIGN KEY (workId) REFERENCES works (id) ON DELETE CASCADE,
        FOREIGN KEY (tagId) REFERENCES tags (id) ON DELETE CASCADE,
        PRIMARY KEY (workId, tagId)
        );`,
      `CREATE TABLE IF NOT EXISTS warnings (
                                             id INTEGER PRIMARY KEY AUTOINCREMENT,
                                             name TEXT UNIQUE NOT NULL
       );`,
      `CREATE TABLE IF NOT EXISTS work_warnings (
                                                  workId TEXT NOT NULL,
                                                  warningId INTEGER NOT NULL,
                                                  FOREIGN KEY (workId) REFERENCES works (id) ON DELETE CASCADE,
        FOREIGN KEY (warningId) REFERENCES warnings (id) ON DELETE CASCADE,
        PRIMARY KEY (workId, warningId)
        );`,
      `CREATE TABLE IF NOT EXISTS history (
                                            id INTEGER PRIMARY KEY AUTOINCREMENT,
                                            workId TEXT NOT NULL,
                                            date INTEGER NOT NULL,
                                            chapter INTEGER NOT NULL,
                                            chapterEnd INTEGER,
                                            FOREIGN KEY (workId) REFERENCES works (id) ON DELETE CASCADE
        );`,
      `CREATE TABLE IF NOT EXISTS kudo_history (
                                                 workId TEXT PRIMARY KEY,
                                                 date INTEGER NOT NULL,
                                                 FOREIGN KEY (workId) REFERENCES works (id) ON DELETE CASCADE
        );`,
      `CREATE TABLE IF NOT EXISTS settings (
                                             id INTEGER PRIMARY KEY,
                                             theme TEXT DEFAULT 'light',
                                             isIncognitoMode INTEGER DEFAULT 0,
                                             viewMode TEXT DEFAULT 'full',
                                             fontSize REAL DEFAULT 1.0,
                                             useCustomSize INTEGER DEFAULT 0,
                                             font TEXT DEFAULT '',
                                             fontFamily TEXT DEFAULT 'Helvetica',
                                             useCustomFont INTEGER DEFAULT 0
       );`,
      `CREATE TABLE IF NOT EXISTS library (
                                            workId TEXT PRIMARY KEY,
                                            dateAdded INTEGER NOT NULL,
                                            collection TEXT DEFAULT 'Default',
                                            readIndex INTEGER DEFAULT 0,
                                            FOREIGN KEY (workId) REFERENCES works (id) ON DELETE CASCADE
        );`,
      `CREATE TABLE IF NOT EXISTS updates (
                                            id INTEGER PRIMARY KEY AUTOINCREMENT,
                                            workId TEXT NOT NULL,
                                            chapterNumber INTEGER NOT NULL,
                                            chapterID INTEGER NOT NULL,
                                            date INTEGER NOT NULL,
                                            FOREIGN KEY (workId) REFERENCES works (id) ON DELETE CASCADE,
        FOREIGN KEY (chapterID) REFERENCES chapters (id) ON DELETE CASCADE
        );`,
      `CREATE INDEX IF NOT EXISTS idx_updates_workId ON updates (workId);`,
      `CREATE INDEX IF NOT EXISTS idx_updates_date ON updates (date);`,
      `CREATE INDEX IF NOT EXISTS idx_chapters_workId ON chapters (workId);`,
      `CREATE INDEX IF NOT EXISTS idx_history_workId ON history (workId);`,
      `CREATE INDEX IF NOT EXISTS idx_tags_name ON tags (name);`,
      `CREATE INDEX IF NOT EXISTS idx_warnings_name ON warnings (name);`,
      `CREATE INDEX IF NOT EXISTS idx_progress_workId_chapterId ON progress_entries (workId, chapterID);`,
      `CREATE INDEX IF NOT EXISTS idx_library_readIndex ON library (readIndex);`,
      `CREATE INDEX IF NOT EXISTS idx_library_dateAdded ON library (dateAdded);`,
      `CREATE INDEX IF NOT EXISTS idx_library_collection ON library (collection);`
    ];

    try {
      for (const query of queries) {
        await this.db.executeSql(query);
      }
      const [settingsCheck] = await this.db.executeSql(
        'SELECT COUNT(*) as count FROM settings WHERE id = 1'
      );
      if (settingsCheck.rows.item(0).count === 0) {
        await this.db.executeSql(
          `INSERT INTO settings (id, theme, isIncognitoMode, viewMode, fontSize, useCustomSize, font, fontFamily, useCustomFont) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [1, 'system', 0, 'full', 1.0, 0, '', 'Helvetica', 0]
        );
      }
    } catch (error) {
      console.error("Error initializing schema:", error);
      throw error;
    }
  }

  async runMigrations() {
    let currentVersion = await this.getDatabaseVersion();

    if (currentVersion < 2) {
      await from1to2(this.db);
    }

    if (currentVersion < 3) {
      await from2to3(this.db);
    }

    if (currentVersion < 4) {
      await from3to4(this.db);
    }

    if (currentVersion < 5) {
      await from4to5(this.db);
    }

    if (currentVersion < 6) {
      await from5to6(this.db);
    }

    if (currentVersion < 7) {
      await from6to7(this.db);
    }

    if (currentVersion < 8) {
      await from7to8(this.db);
    }

    if (currentVersion < 9) {
      await from8to9(this.db);
    }

    await this.setDatabaseVersion(TARGET_VERSION);
  }
}

export const database = new DatabaseManager();
