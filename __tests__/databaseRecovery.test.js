// Startup recovery of a backup restore that was interrupted between its two file moves
// (storage/Backups.js replaceFile): library.db -> library.db.old, then
// library.db.restore -> library.db.

const mockFs = { files: new Set(), failMove: false, failExists: false, events: [] };

jest.mock('react-native', () => ({ Platform: { OS: 'android', select: o => o.android } }));
jest.mock('react-native-sqlite-storage', () => ({
  enablePromise: () => {},
  openDatabase: async () => {
    mockFs.events.push('open');
    // SQLite creates the file when it is missing.
    mockFs.files.add('/data/databases/library.db');
    return {
      close: async () => {
        if (mockFs.failClose) throw new Error('close failed');
        mockFs.events.push('close');
      },
    };
  },
}));
jest.mock('react-native-fs', () => ({
  DocumentDirectoryPath: '/data/files',
  LibraryDirectoryPath: '/data/Library',
  exists: async p => {
    if (mockFs.failExists) throw new Error('exists failed');
    return mockFs.files.has(p);
  },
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

function load(withLegacy) {
  let database;
  let legacy;
  jest.isolateModules(() => {
    ({ database } = require('../main/storage/DatabaseManager'));
    if (withLegacy) ({ database: legacy } = require('../main/storage/Database'));
  });
  // Schema and migrations are not what these tests are about.
  database.initializeSchema = async () => {};
  database.runMigrations = async () => {};
  return withLegacy ? { database, legacy } : database;
}

const tick = () => new Promise(resolve => setImmediate(resolve));

beforeEach(() => {
  mockFs.files = new Set();
  mockFs.failMove = false;
  mockFs.failExists = false;
  mockFs.failClose = false;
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

test('a failed check does not open either', async () => {
  mockFs.files = new Set([`${DB}.old`]);
  mockFs.failExists = true;
  const database = load();
  await expect(database.open()).rejects.toThrow('exists failed');
  expect(mockFs.events).not.toContain('open');
  // The check runs again on the next open.
  mockFs.failExists = false;
  await database.open();
  expect(mockFs.events).toEqual([`move ${DB}.old -> ${DB}`, 'open']);
});

describe('hold', () => {
  test('keeps the database closed: open() waits until it is released', async () => {
    const database = load();
    mockFs.files = new Set([DB]);
    await database.open();
    const release = await database.hold();
    expect(mockFs.events).toEqual(['open', 'close']);
    let opened = false;
    const waiting = database.open().then(() => {
      opened = true;
    });
    await tick();
    expect(opened).toBe(false);
    release();
    await waiting;
    expect(mockFs.events).toEqual(['open', 'close', 'open']);
  });

  test('an open already under way finishes, is closed again, and its caller waits', async () => {
    const database = load();
    mockFs.files = new Set([DB]);
    let opened = false;
    const first = database.open().then(() => {
      opened = true;
    });
    const release = await database.hold();
    await tick();
    expect(mockFs.events).toEqual(['open', 'close']);
    expect(database.db).toBeNull();
    expect(opened).toBe(false);
    release();
    await first;
    expect(mockFs.events).toEqual(['open', 'close', 'open']);
  });

  test('a failed close lets go, so later opens do not wait forever', async () => {
    const database = load();
    mockFs.files = new Set([DB]);
    await database.open();
    mockFs.failClose = true;
    await expect(database.hold()).rejects.toThrow('close failed');
    mockFs.failClose = false;
    await expect(database.open()).resolves.toBeTruthy();
  });

  test('a second hold waits for the first', async () => {
    const database = load();
    const release = await database.hold();
    let second = false;
    const pending = database.hold().then(r => {
      second = true;
      return r;
    });
    await tick();
    expect(second).toBe(false);
    release();
    (await pending)();
  });

  test('Database.js opens through DatabaseManager, so it waits too', async () => {
    const { database, legacy } = load(true);
    mockFs.files = new Set([`${DB}.old`]);
    const release = await database.hold();
    let opened = false;
    const waiting = legacy.open().then(() => {
      opened = true;
    });
    await tick();
    expect(opened).toBe(false);
    release();
    await waiting;
    expect(legacy.db).toBe(database.db);
    // It never keeps a handle of its own that could outlive a close or a hold.
    await database.hold();
    expect(legacy.db).toBeNull();
  });

  test('while the first open is migrating, a second caller waits instead of taking the handle', async () => {
    const database = load();
    mockFs.files = new Set([DB]);
    let finishMigrations;
    database.runMigrations = () =>
      new Promise(resolve => {
        finishMigrations = resolve;
      });
    const first = database.open();
    await tick();
    let second = false;
    const pending = database.open().then(() => {
      second = true;
    });
    await tick();
    expect(second).toBe(false);
    finishMigrations();
    await Promise.all([first, pending]);
    expect(second).toBe(true);
  });

  test('a failed migration leaves no half-migrated handle behind', async () => {
    const database = load();
    mockFs.files = new Set([DB]);
    database.runMigrations = async () => {
      throw new Error('migration failed');
    };
    await expect(database.open()).rejects.toThrow('migration failed');
    expect(database.db).toBeNull();
    expect(mockFs.events).toEqual(['open', 'close']);
  });
});
