// Startup recovery of a backup restore that was interrupted between its two file moves
// (storage/restoreSteps.js): library.db -> library.db.old, then library.db.restore ->
// library.db. Without the restore's `ready` file, as versions up to 0.1.6 left it.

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
jest.mock('@react-native-async-storage/async-storage', () => ({}));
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

test('a close before the first open leaves the recovery on', async () => {
  const database = load();
  await database.close();
  mockFs.files = new Set([`${DB}.old`]);
  await database.open();
  expect(mockFs.events).toEqual([`move ${DB}.old -> ${DB}`, 'open']);
});

test('a hold before the first open runs the recovery', async () => {
  const database = load();
  mockFs.files = new Set([`${DB}.old`, `${DB}.restore`]);
  const release = await database.hold();
  expect(mockFs.events).toEqual([`move ${DB}.old -> ${DB}`]);
  expect([...mockFs.files]).toEqual([DB]);
  release();
  await database.open();
  // It ran once: the open does not run it again.
  expect(mockFs.events).toEqual([`move ${DB}.old -> ${DB}`, 'open']);
});

test('a hold whose recovery fails lets go, and the next open tries again', async () => {
  const database = load();
  mockFs.files = new Set([`${DB}.old`]);
  mockFs.failMove = true;
  await expect(database.hold()).rejects.toThrow('move failed');
  mockFs.failMove = false;
  await database.open();
  expect(mockFs.events).toEqual([`move ${DB}.old -> ${DB}`, 'open']);
});

test('ensureRecovered runs the recovery once, so a later open keeps a staged restore file', async () => {
  const database = load();
  mockFs.files = new Set([`${DB}.old`]);
  await database.ensureRecovered();
  expect(mockFs.events).toEqual([`move ${DB}.old -> ${DB}`]);
  // A restore stages its file; an open meanwhile must leave it.
  mockFs.files.add(`${DB}.restore`);
  await database.open();
  expect(mockFs.files.has(`${DB}.restore`)).toBe(true);
});

test('an old database left next to the restored one is removed', async () => {
  mockFs.files = new Set([DB, `${DB}.old`]);
  await load().open();
  expect([...mockFs.files]).toEqual([DB]);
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
    expect(await legacy.open()).toBe(await database.open());
    // It exposes no handle that could be taken mid-migration or outlive a hold.
    expect('db' in legacy).toBe(false);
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

  test('a restart that keeps this JS runtime opens the restored file', async () => {
    const database = load();
    mockFs.files = new Set([DB]);
    await database.open();
    // A restore: hold, swap, release; then the screen "restarts" (same runtime).
    const release = await database.hold();
    release();
    mockFs.events = [];
    await database.open();
    expect(mockFs.events).toEqual(['open']);
  });

  test('a failed restore re-arms the recovery for the next open in the same runtime', async () => {
    const database = load();
    mockFs.files = new Set([DB]);
    await database.open();
    const release = await database.hold();
    // The swap failed after library.db was moved aside, and it could not be put back.
    mockFs.files = new Set([`${DB}.old`]);
    database.recheckInterruptedRestore();
    release();
    mockFs.events = [];
    await database.open();
    expect(mockFs.events).toEqual([`move ${DB}.old -> ${DB}`, 'open']);
  });

  test('waits for the statements under way, and later ones wait for the release', async () => {
    const database = load();
    mockFs.files = new Set([DB]);
    const db = await database.open();
    let finish;
    database.db.transaction = () =>
      new Promise(resolve => {
        finish = resolve;
      });
    database.db.executeSql = async sql => mockFs.events.push(sql);
    mockFs.events = [];
    const writing = db.transaction(() => {});
    const holding = database.hold();
    await tick();
    expect(mockFs.events).toEqual([]);
    finish();
    await writing;
    const release = await holding;
    let ran = false;
    const waiting = db.executeSql('late').catch(e => e).then(() => {
      ran = true;
    });
    await tick();
    expect(mockFs.events).toEqual(['close']);
    expect(ran).toBe(false);
    release();
    await waiting;
    expect(mockFs.events).toEqual(['close', 'open']);
  });

  test('the same handle works again after a backup, and not after a restore', async () => {
    const database = load();
    mockFs.files = new Set([DB]);
    const db = await database.open();
    (await database.hold())();
    await database.open();
    database.db.executeSql = async () => 'rows';
    await expect(db.executeSql('SELECT 1')).resolves.toBe('rows');
    database.libraryReplaced();
    await expect(db.executeSql('SELECT 1')).rejects.toThrow('replaced by a backup');
    database.db.executeSql = async () => 'new rows';
    await expect((await database.open()).executeSql('SELECT 1')).resolves.toBe('new rows');
  });
});
