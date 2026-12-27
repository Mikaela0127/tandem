// Saving a work again must never remove it from the library. Runs on real SQLite, because
// the fault was in what SQLite does: REPLACE deletes the old row, and with foreign keys on
// that takes the library, progress, history and chapter rows with it.
import fs from 'node:fs';
import path from 'node:path';
import { phoneDb } from '../helpers/phoneDb';

jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));
jest.mock('react-native-fs', () => ({
  exists: async file => file.endsWith('library.db'),
  unlink: async () => {},
  moveFile: async () => {},
}));
jest.mock('../../main/storage/dbPath', () => ({ databasePath: name => `/db/${name}` }));
jest.mock('../../main/downloads/DownloadQueue', () => ({ addToDownloadQueue: jest.fn() }));
jest.mock('../../main/storage/jsonSettings', () => ({ getJsonSettings: async () => ({}) }));

let mockDb;
jest.mock('react-native-sqlite-storage', () => ({
  __esModule: true,
  default: { enablePromise: () => {}, openDatabase: async () => mockDb },
}));

const { database } = require('../../main/storage/DatabaseManager');
const { clearUnusedCache } = require('../../main/storage/Database');
const { WorkDAO } = require('../../main/storage/dao/WorkDAO');
const { LibraryDAO } = require('../../main/storage/dao/LibraryDAO');
const { ChapterDAO } = require('../../main/storage/dao/ChapterDAO');
const { HistoryDAO } = require('../../main/storage/dao/HistoryDAO');
const { preferredAuthor, preferredTag, totalChaptersRead, totalWorksStarted } = require('../../main/storage/Stats');

const foreignKeys = db => Object.values(db.raw.prepare('PRAGMA foreign_keys').get())[0];
const count = (db, table, workId = '7') =>
  db.raw.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE workId = ?`).get(workId).n;
const TABLES = ['library', 'chapters', 'progress_entries', 'last_read', 'history', 'kudo_history', 'updates'];
const counts = db => Object.fromEntries(TABLES.map(table => [table, count(db, table)]));
const ALL_KEPT = Object.fromEntries(TABLES.map(table => [table, 1]));

const work = {
  id: '7',
  title: 'A Title',
  author: 'someone',
  kudos: 1,
  currentChapter: 1,
  chapterCount: null,
  tags: ['Fandom', 'Tag'],
  warnings: ['No Archive Warnings Apply'],
};

async function readWork(db) {
  await new WorkDAO(db).add(work);
  await new LibraryDAO(db).add('7', 'default');
  await new ChapterDAO(db).syncChaptersForWork('7', [{ id: 70, number: 1, name: 'One', date: 1 }]);
  db.raw.exec(`
    INSERT INTO progress_entries (workId, chapterID, progress) VALUES ('7', 70, 0.5);
    INSERT INTO last_read (workId, chapterID) VALUES ('7', 70);
    INSERT INTO history (workId, date, chapter) VALUES ('7', 1, 1);
    INSERT INTO kudo_history (workId, date) VALUES ('7', 1);
    INSERT INTO updates (workId, chapterNumber, chapterID, date) VALUES ('7', 1, 70, 1);
  `);
}

let db;
beforeEach(async () => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  await database.close();
  mockDb = phoneDb();
  db = Object.assign(await database.open(), { raw: mockDb.raw });
});
afterEach(() => jest.restoreAllMocks());

it('leaves a new database with foreign keys off, as every later start does', () => {
  expect(db.raw.prepare('PRAGMA user_version').get().user_version).toBeGreaterThan(2);
  expect(foreignKeys(db)).toBe(0);
});

// The setting covers the whole connection, so turning it on anywhere puts every other
// statement at risk until the app is restarted.
it('never turns foreign keys on', () => {
  const dir = path.join(__dirname, '../../main');
  const files = fs.readdirSync(dir, { recursive: true }).filter(f => /\.(jsx?|tsx?)$/.test(f));
  expect(files.length).toBeGreaterThan(50);
  const on = files.filter(f =>
    /foreign_keys\s*=\s*(ON|1|true|yes)/i.test(fs.readFileSync(path.join(dir, f), 'utf8')),
  );
  expect(on).toEqual([]);
});

it('keeps a work in the library when it is fetched again in the first session', async () => {
  await readWork(db);
  await new WorkDAO(db).add({ ...work, currentChapter: 2 });
  expect(counts(db)).toEqual(ALL_KEPT);
  expect((await new WorkDAO(db).get('7')).currentChapter).toBe(2);
});

it('keeps it even while foreign keys are on', async () => {
  await readWork(db);
  db.raw.exec('PRAGMA foreign_keys = ON');
  await new WorkDAO(db).add({ ...work, title: 'New', kudos: undefined, currentChapter: 2, tags: ['Other'] });
  expect(counts(db)).toEqual(ALL_KEPT);
  const saved = await new WorkDAO(db).get('7');
  expect(saved).toMatchObject({ title: 'New', kudos: null, currentChapter: 2, tags: ['Other'] });
  expect(saved.warnings).toEqual(['No Archive Warnings Apply']);
});

it('keeps the later of two saves of a new work at the same time', async () => {
  const dao = new WorkDAO(db);
  const bare = { ...work, tags: [], warnings: [] };
  await Promise.all([dao.add({ ...bare, title: 'Old' }), dao.add({ ...bare, title: 'New' })]);
  expect(await dao.countWorks()).toBe(1);
  expect((await dao.get('7')).title).toBe('New');
});

it('refuses a work without a title, and keeps the one already saved', async () => {
  const dao = new WorkDAO(db);
  await expect(dao.add({ ...work, title: undefined })).rejects.toThrow(/NOT NULL/);
  expect(await dao.countWorks()).toBe(0);
  await readWork(db);
  await expect(dao.add({ ...work, title: undefined })).rejects.toThrow(/NOT NULL/);
  expect((await dao.get('7')).title).toBe('A Title');
  expect(counts(db)).toEqual(ALL_KEPT);
});

it('updates a saved work in place', async () => {
  await readWork(db);
  const dao = new WorkDAO(db);
  await dao.update({ ...work, author: 'other', words: 10, isCompleted: true, tags: ['T'], warnings: ['W'] });
  expect(await dao.get('7')).toMatchObject({
    title: 'A Title', author: 'other', words: 10, isCompleted: true, tags: ['T'], warnings: ['W'],
  });
  expect(counts(db)).toEqual(ALL_KEPT);
});

// As the question before it says.
it('keeps the reading places and the statistics when the history is cleared', async () => {
  await readWork(db);
  db.raw.exec('UPDATE progress_entries SET progress = 1');
  const statistics = () =>
    Promise.all([totalWorksStarted, totalChaptersRead, preferredTag, preferredAuthor].map(figure => figure(db)));
  const before = await statistics();
  expect(before).toEqual([1, 1, [expect.anything(), expect.anything()], [{ author: 'someone', author_count: 1 }]]);
  await new HistoryDAO(db).deleteAll();
  expect(counts(db)).toEqual({ ...ALL_KEPT, history: 0 });
  expect(await statistics()).toEqual(before);
});

describe('clearing the unused cache', () => {
  beforeEach(async () => {
    await readWork(db);
    await new WorkDAO(db).add({ ...work, id: '8' });
    await new ChapterDAO(db).syncChaptersForWork('8', [{ id: 80, number: 1, name: 'One', date: 1 }]);
  });

  it('removes only unused works, with every row they have', async () => {
    db.raw.exec(`
      INSERT INTO progress_entries (workId, chapterID, progress) VALUES ('8', 80, 0.5);
      INSERT INTO last_read (workId, chapterID) VALUES ('8', 80);
      INSERT INTO updates (workId, chapterNumber, chapterID, date) VALUES ('8', 1, 80, 1);
    `);
    expect(await clearUnusedCache(db)).toBe(1);
    expect(await new WorkDAO(db).exists('8')).toBe(false);
    // Every table that refers to a work, so that a new one is not forgotten.
    const tables = db.raw
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()
      .map(row => row.name)
      .filter(name => db.raw.prepare(`PRAGMA table_info(${name})`).all().some(c => c.name === 'workId'));
    expect(tables).toEqual(expect.arrayContaining([...TABLES, 'work_tags', 'work_warnings']));
    for (const table of tables) expect([table, count(db, table, '8')]).toEqual([table, 0]);
    expect(counts(db)).toEqual(ALL_KEPT);
    expect(count(db, 'work_tags')).toBe(2);
    expect(count(db, 'work_warnings')).toBe(1);
  });

  it.each(['library', 'history', 'kudo_history'])('keeps a work that is only in %s', async table => {
    const row = {
      library: "INSERT INTO library (workId, dateAdded) VALUES ('8', 1)",
      history: "INSERT INTO history (workId, date, chapter) VALUES ('8', 1, 1)",
      kudo_history: "INSERT INTO kudo_history (workId, date) VALUES ('8', 1)",
    };
    db.raw.exec(row[table]);
    expect(await clearUnusedCache(db)).toBe(0);
    expect(await new WorkDAO(db).exists('8')).toBe(true);
    expect(count(db, 'chapters', '8')).toBe(1);
  });

  it('deletes nothing when a step fails', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    db.raw.exec("CREATE TRIGGER stop BEFORE DELETE ON works BEGIN SELECT RAISE(ABORT, 'disk full'); END");
    await expect(clearUnusedCache(db)).rejects.toThrow('disk full');
    expect(await new WorkDAO(db).exists('8')).toBe(true);
    expect(count(db, 'chapters', '8')).toBe(1);
  });

  it('keeps the library when works are fetched again afterwards', async () => {
    await clearUnusedCache(db);
    expect(foreignKeys(db)).toBe(0);
    await new WorkDAO(db).add({ ...work, currentChapter: 2 });
    expect(counts(db)).toEqual(ALL_KEPT);
  });
});
