// A backup's library is brought to this version while it is still beside the live one.
// Runs on real SQLite.
import { DatabaseSync } from 'node:sqlite';

let mockRaw;
jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));
jest.mock('react-native-fs', () => ({ exists: async () => false }));
jest.mock('@react-native-async-storage/async-storage', () => ({}));
jest.mock('../main/storage/dbPath', () => ({ databasePath: name => `/db/${name}` }));
jest.mock('react-native-sqlite-storage', () => ({
  __esModule: true,
  default: {
    enablePromise: () => {},
    openDatabase: async () => ({
      executeSql: async (sql, params = []) => {
        const st = mockRaw.prepare(sql);
        if (!st.columns().length) {
          st.run(...params);
          return [{ rows: { length: 0, item: () => undefined } }];
        }
        const rows = st.all(...params);
        return [{ rows: { length: rows.length, item: i => rows[i] } }];
      },
      close: async () => {},
    }),
  },
}));

const { database, LIBRARY_COLUMNS } = require('../main/storage/DatabaseManager');
const prepare = () => database.prepareLibraryFile('library.db.restore');
const version = () => mockRaw.prepare('PRAGMA user_version').get().user_version;

beforeEach(async () => {
  mockRaw = new DatabaseSync(':memory:', { enableForeignKeyConstraints: false });
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

const OLD_WORKS = `CREATE TABLE works (id TEXT PRIMARY KEY, title TEXT NOT NULL, author TEXT NOT NULL,
  kudos INTEGER, hits INTEGER, language TEXT, updated INTEGER, bookmarks INTEGER, description TEXT,
  currentChapter INTEGER, chapterCount INTEGER, rating TEXT, category TEXT, warningStatus TEXT,
  isCompleted INTEGER)`;

test('the columns checked are those of a new library', async () => {
  await database.open();
  for (const [table, columns] of Object.entries(LIBRARY_COLUMNS)) {
    expect(mockRaw.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name).sort()).toEqual([...columns].sort());
  }
  await database.close();
});

test('a library of an early version is brought up to date and keeps its works', async () => {
  mockRaw.exec(OLD_WORKS);
  mockRaw.exec("INSERT INTO works (id, title, author, description) VALUES ('7', 'T', 'A', 'D')");
  await prepare();
  expect(version()).toBe(9);
  expect(mockRaw.prepare('SELECT title, descriptionHTML FROM works').all().map(w => ({ ...w }))).toEqual([
    { title: 'T', descriptionHTML: 'D' },
  ]);
});

test('the open library stays the one of the app', async () => {
  const handle = await database.open();
  const { db } = database;
  await prepare();
  expect(database.db).toBe(db);
  expect(await database.open()).toBe(handle);
  await database.close();
});

test.each([
  ['a table lacks a column of an index', `${OLD_WORKS}; CREATE TABLE history (id INTEGER PRIMARY KEY)`, /workId/],
  // Version 9 of another app: no migration runs.
  ['the version is the same but the tables are not', `${OLD_WORKS}; PRAGMA user_version = 9`, /descriptionHTML|words/],
  ['it is newer', `${OLD_WORKS}; PRAGMA user_version = 10`, /newer version/],
  ['it is another database', 'CREATE TABLE notes (id)', /no library/],
])('refused when %s', async (_, sql, message) => {
  mockRaw.exec(sql);
  await expect(prepare()).rejects.toThrow(message);
});
