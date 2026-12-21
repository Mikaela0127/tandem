// Startup recovery of a backup restore that was interrupted between its two file moves
// (storage/Backups.js replaceFile): library.db -> library.db.old, then
// library.db.restore -> library.db.

const mockFs = { files: new Set(), failMove: false, events: [] };

jest.mock('react-native', () => ({ Platform: { OS: 'android', select: o => o.android } }));
jest.mock('react-native-sqlite-storage', () => ({
  enablePromise: () => {},
  openDatabase: async () => {
    mockFs.events.push('open');
    // SQLite creates the file when it is missing.
    mockFs.files.add('/data/databases/library.db');
    return { close: async () => {} };
  },
}));
jest.mock('react-native-fs', () => ({
  DocumentDirectoryPath: '/data/files',
  LibraryDirectoryPath: '/data/Library',
  exists: async p => mockFs.files.has(p),
  unlink: async p => {
    mockFs.files.delete(p);
  },
  moveFile: async (from, to) => {
    if (mockFs.failMove) throw new Error('move failed');
    mockFs.events.push(`move ${from} -> ${to}`);
    mockFs.files.delete(from);
    mockFs.files.add(to);
  },
}));
jest.mock('../main/storage/dbPath', () => ({ databasePath: name => `/data/databases/${name}` }));

const DB = '/data/databases/library.db';

function load() {
  let database;
  jest.isolateModules(() => {
    ({ database } = require('../main/storage/DatabaseManager'));
  });
  // Schema and migrations are not what these tests are about.
  database.initializeSchema = async () => {};
  database.runMigrations = async () => {};
  return database;
}

beforeEach(() => {
  mockFs.files = new Set();
  mockFs.failMove = false;
  mockFs.events = [];
});

test('a restore killed between the two moves gets the old database back', async () => {
  mockFs.files = new Set([`${DB}.old`, `${DB}.restore`]);
  await load().open();
  expect(mockFs.events).toEqual([`move ${DB}.old -> ${DB}`, 'open']);
  expect([...mockFs.files]).toEqual([DB]);
});

test('a failed recovery does not open, so SQLite cannot create an empty database', async () => {
  mockFs.files = new Set([`${DB}.old`]);
  mockFs.failMove = true;
  await expect(load().open()).rejects.toThrow('move failed');
  expect(mockFs.events).not.toContain('open');
  expect(mockFs.files.has(DB)).toBe(false);
});

test('a later open in the same process does not touch a restore in progress', async () => {
  const database = load();
  mockFs.files = new Set([DB]);
  await database.open();
  // A restore closes the database and is now between its two moves.
  await database.close();
  mockFs.files = new Set([`${DB}.old`, `${DB}.restore`]);
  mockFs.events = [];
  await database.open();
  expect(mockFs.events).toEqual(['open']);
  expect(mockFs.files.has(`${DB}.restore`)).toBe(true);
  expect(mockFs.files.has(`${DB}.old`)).toBe(true);
});

test('a close before the first open also turns the startup recovery off', async () => {
  const database = load();
  await database.close();
  mockFs.files = new Set([`${DB}.old`, `${DB}.restore`]);
  await database.open();
  expect(mockFs.events).toEqual(['open']);
});
