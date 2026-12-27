/* eslint-env node */
// A restore that ends at any point: the app is killed after each change to a file or to
// AsyncStorage in turn, and started again. What is there then is either all of the old data
// or all of the backup, never a mix. The real Backups.js, restoreSteps.js and
// DatabaseManager.js over an in-memory phone.

const mockPhone = { files: new Map(), storage: new Map(), changesLeft: Infinity, open: new Set(), process: 0, failMove: () => null };

// Each change a process makes to the phone. It dies instead of making the one too many.
function mockChange(by, make) {
  if (by !== mockPhone.process || mockPhone.changesLeft <= 0) return new Promise(() => {});
  mockPhone.changesLeft--;
  if (mockPhone.changesLeft === 0) mockPhone.killed();
  return make();
}

jest.mock('react-native', () => ({ Platform: { OS: 'android', Version: 35, select: o => o.android } }));
jest.mock('../main/storage/dbPath', () => ({ databasePath: name => `/db/${name}` }));
jest.mock('@react-native-async-storage/async-storage', () => {
  const me = mockPhone.process;
  return {
    __esModule: true,
    default: {
      getAllKeys: async () => [...mockPhone.storage.keys()],
      multiGet: async keys => keys.map(k => [k, mockPhone.storage.get(k) ?? null]),
      multiSet: async pairs => mockChange(me, () => {
        if (mockPhone.failStorage) throw new Error('disk full');
        pairs.forEach(([k, v]) => mockPhone.storage.set(k, v));
      }),
      multiRemove: async keys => mockChange(me, () => keys.forEach(k => mockPhone.storage.delete(k))),
    },
  };
});
jest.mock('react-native-fs', () => {
  const me = mockPhone.process;
  const files = () => mockPhone.files;
  const has = p => files().has(p);
  const buffer = (content, encoding) => Buffer.from(content, encoding === 'base64' ? 'base64' : 'utf8');
  const must = p => {
    if (!has(p)) throw new Error(`ENOENT: ${p}`);
    return files().get(p);
  };
  return {
    DocumentDirectoryPath: '/files',
    CachesDirectoryPath: '/cache',
    DownloadDirectoryPath: '/Download',
    exists: async p => has(p) || [...files().keys()].some(k => k.startsWith(`${p}/`)),
    mkdir: async () => {},
    stat: async p => (has(p) ? { size: must(p).length, isFile: () => true } : { isFile: () => false }),
    read: async (p, length, at) => must(p).subarray(at, at + length).toString('base64'),
    readFile: async (p, encoding) => must(p).toString(encoding),
    writeFile: async (p, content, encoding) => mockChange(me, () => {
      if (mockPhone.diskFull) throw new Error('disk full');
      files().set(p, buffer(content, encoding));
    }),
    appendFile: async (p, content, encoding) =>
      mockChange(me, () => files().set(p, Buffer.concat([must(p), buffer(content, encoding)]))),
    unlink: async p =>
      mockChange(me, () => {
        for (const k of [...files().keys()]) if (k === p || k.startsWith(`${p}/`)) files().delete(k);
      }),
    moveFile: async (from, to) =>
      mockChange(me, () => {
        const content = must(from);
        const failure = mockPhone.failMove(from, to);
        if (failure) throw failure;
        if (has(to)) throw new Error(`exists: ${to}`);
        if (mockPhone.open.has(from) || mockPhone.open.has(to)) throw new Error('moved an open database');
        files().set(to, content);
        files().delete(from);
      }),
    readDir: async dir => {
      const names = new Map();
      for (const k of files().keys()) {
        if (!k.startsWith(`${dir}/`)) continue;
        const [name, ...rest] = k.slice(dir.length + 1).split('/');
        names.set(name, rest.length > 0);
      }
      return [...names].map(([name, isDir]) => ({ name, path: `${dir}/${name}`, isDirectory: () => isDir }));
    },
  };
});
jest.mock('react-native-sqlite-storage', () => ({
  enablePromise: () => {},
  openDatabase: async ({ name }) => {
    const path = `/db/${name}`;
    // SQLite creates the file when it is missing.
    if (!mockPhone.files.has(path)) mockPhone.files.set(path, Buffer.from('EMPTY LIBRARY'));
    mockPhone.open.add(path);
    const rows = value => [{ rows: { length: 1, item: () => ({ value }) } }];
    return {
      executeSql: async sql => {
        if (/quick_check/.test(sql)) return rows('ok');
        if (/sqlite_master/.test(sql)) return rows('works');
        return rows(9);
      },
      close: async () => mockPhone.open.delete(path),
    };
  },
}));

const JSZip = require('jszip');

const library = text => Buffer.concat([Buffer.from('SQLite format 3\u0000', 'latin1'), Buffer.from(text)]);
const OLD = { library: 'old', settings: 'old', chapter: 'old' };
const NEW = { library: 'new', settings: 'new', chapter: 'new' };

let zip;
beforeAll(async () => {
  const z = new JSZip();
  z.file('library.db', library('new'));
  z.file('async-storage.json', JSON.stringify({ Settings: 'new', Categories: '["new"]' }));
  z.file('downloads/1/1.html', 'new');
  z.file('downloads/2/1.html', 'new');
  zip = await z.generateAsync({ type: 'nodebuffer' });
});

function newPhone() {
  mockPhone.failMove = () => null;
  mockPhone.failStorage = false;
  mockPhone.diskFull = false;
  mockPhone.files = new Map([
    ['/picked.zip', zip],
    ['/db/library.db', library('old')],
    ['/db/library.db-journal', Buffer.alloc(8)],
    ['/files/CO3/downloads/1/1.html', Buffer.from('old')],
    ['/files/CO3/downloads/9/1.html', Buffer.from('kept')],
  ]);
  mockPhone.storage = new Map([['Settings', 'old'], ['OnlyHere', 'x'], ['TranslationSettings', 'this device']]);
}

// A new process with what is on the phone.
function startProcess(changes = Infinity) {
  mockPhone.process++;
  mockPhone.open = new Set();
  mockPhone.changesLeft = changes;
  const killed = new Promise(resolve => {
    mockPhone.killed = resolve;
  });
  let app;
  jest.isolateModules(() => {
    app = {
      ...require('../main/storage/Backups'),
      database: require('../main/storage/DatabaseManager').database,
    };
  });
  app.database.initializeSchema = async () => {};
  app.database.runMigrations = async () => {};
  return { app, killed };
}

function state() {
  return {
    library: mockPhone.files.get('/db/library.db').subarray(16).toString(),
    settings: mockPhone.storage.get('Settings'),
    chapter: mockPhone.files.get('/files/CO3/downloads/1/1.html').toString(),
  };
}

function expectWhole() {
  const now = state();
  const isNew = now.library === 'new';
  expect(now).toEqual(isNew ? NEW : OLD);
  expect(mockPhone.storage.has('OnlyHere')).toBe(!isNew);
  expect(mockPhone.storage.get('Categories')).toBe(isNew ? '["new"]' : undefined);
  expect(mockPhone.storage.get('TranslationSettings')).toBe('this device');
  expect(mockPhone.files.has('/files/CO3/downloads/2/1.html')).toBe(isNew);
  expect(mockPhone.files.get('/files/CO3/downloads/9/1.html').toString()).toBe('kept');
  // The old library's journal went with it, or is still beside it.
  expect(mockPhone.files.has('/db/library.db-journal')).toBe(!isNew);
  const left = [...mockPhone.files.keys()].filter(p => /\.(old|restore)|CO3\/restore/.test(p));
  expect(left).toEqual([]);
  return isNew;
}

async function changesIn(task) {
  mockPhone.changesLeft = 1e6;
  await task();
  return 1e6 - mockPhone.changesLeft;
}

beforeEach(() => {
  newPhone();
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

// Starts the app some sixty times.
jest.setTimeout(30000);

test('killed after any of its changes, the restore is finished or never happened', async () => {
  const { app: whole } = startProcess();
  await whole.database.open();
  const total = await changesIn(() => whole.importBackup('/picked.zip'));
  expect(expectWhole()).toBe(true);
  expect(total).toBeGreaterThan(10);

  const results = [];
  for (let changes = 1; changes <= total; changes++) {
    newPhone();
    const { app, killed } = startProcess();
    await app.database.open();
    mockPhone.changesLeft = changes;
    app.importBackup('/picked.zip');
    await killed;

    const { app: next } = startProcess();
    const finished = await next.finishInterruptedRestore();
    await next.database.open();
    const isNew = expectWhole();
    // The app is told when the settings changed after it had read them.
    if (finished) expect(isNew).toBe(true);
    results.push(isNew);
  }
  // Old up to one point, the backup from there on.
  expect(results.indexOf(true)).toBeGreaterThan(0);
  expect(results.slice(results.indexOf(true))).not.toContain(false);
});

test('killed again while the next start finishes it, the start after that does', async () => {
  // Where the restore is decided and nothing has been replaced yet.
  let decided = 0;
  for (; ; decided++) {
    newPhone();
    const { app, killed } = startProcess();
    await app.database.open();
    mockPhone.changesLeft = decided + 1;
    app.importBackup('/picked.zip');
    await killed;
    if (mockPhone.files.has('/files/CO3/restore/ready')) break;
  }
  const files = new Map(mockPhone.files);
  const storage = new Map(mockPhone.storage);
  expect(state()).toEqual(OLD);

  const { app: whole } = startProcess();
  const total = await changesIn(() => whole.finishInterruptedRestore());
  expect(expectWhole()).toBe(true);

  for (let changes = 1; changes <= total; changes++) {
    mockPhone.files = new Map(files);
    mockPhone.storage = new Map(storage);
    const { app, killed } = startProcess(changes);
    app.finishInterruptedRestore();
    await killed;
    const { app: next } = startProcess();
    await next.finishInterruptedRestore();
    await next.database.open();
    expect(expectWhole()).toBe(true);
  }
});

test('a check that began before the restore cannot write into the restored library', async () => {
  const { app } = startProcess();
  const before = await app.database.open();
  await app.importBackup('/picked.zip');
  await expect(before.executeSql('INSERT')).rejects.toThrow('replaced by a backup');
  // Android's restart keeps this JS runtime.
  expect(await app.finishInterruptedRestore()).toBe(false);
  const after = await app.database.open();
  await expect(before.executeSql('INSERT')).rejects.toThrow('replaced by a backup');
  await expect(after.executeSql('INSERT')).resolves.toBeTruthy();
});

describe('a step that fails instead of ending the app', () => {
  const importIt = app => app.importBackup('/picked.zip').catch(e => e);

  test('settings that cannot be written are tried again at the next starts', async () => {
    const { app } = startProcess();
    await app.database.open();
    mockPhone.failStorage = true;
    expect((await importIt(app)).restartNeeded).toBe(true);
    const { app: second } = startProcess();
    await expect(second.finishInterruptedRestore()).rejects.toThrow('disk full');
    await expect(second.database.open()).rejects.toThrow('disk full');
    mockPhone.failStorage = false;
    const { app: third } = startProcess();
    expect(await third.finishInterruptedRestore()).toBe(true);
    expect(expectWhole()).toBe(true);
  });

  test('an app that can never finish the restore starts in the end', async () => {
    const { app } = startProcess();
    await app.database.open();
    mockPhone.failStorage = true;
    await importIt(app);
    mockPhone.diskFull = true;
    let failures = 0;
    for (; failures < 20; failures++) {
      const { app: next } = startProcess();
      if (await next.database.open().then(() => true, () => false)) break;
    }
    expect(failures).toBe(5);
    expect(state().library).toBe('new');
    expect(mockPhone.files.has('/files/CO3/restore/ready')).toBe(false);
  });

  test('half a library, left by a copy that failed, is replaced by the old one', async () => {
    const { app } = startProcess();
    await app.database.open();
    mockPhone.failMove = (from, to) => {
      if (from !== '/db/library.db.restore') return null;
      mockPhone.files.set(to, Buffer.from('SQLite format 3\u0000ha'));
      return new Error('disk full');
    };
    expect((await importIt(app)).message).toBe('disk full');
    expect(expectWhole()).toBe(false);
    const { app: next } = startProcess();
    await next.database.open();
    expect(expectWhole()).toBe(false);
  });

  test('neither library can be put in place: the next start does it, and old tasks stay out', async () => {
    const { app } = startProcess();
    const before = await app.database.open();
    mockPhone.failMove = (from, to) => (to === '/db/library.db' ? new Error('disk full') : null);
    expect((await importIt(app)).restartNeeded).toBe(true);
    expect(mockPhone.files.has('/db/library.db')).toBe(false);
    mockPhone.failMove = () => null;
    // Android's restart keeps this JS runtime.
    expect(await app.finishInterruptedRestore()).toBe(true);
    await app.database.open();
    expect(expectWhole()).toBe(true);
    await expect(before.executeSql('INSERT')).rejects.toThrow('replaced by a backup');
  });

  test('the old library cannot be moved: nothing has changed', async () => {
    const { app } = startProcess();
    await app.database.open();
    mockPhone.failMove = (from, to) => {
      if (from !== '/db/library.db') return null;
      mockPhone.files.set(to, Buffer.from('half'));
      return new Error('disk full');
    };
    expect((await importIt(app)).restartNeeded).toBeUndefined();
    expect(expectWhole()).toBe(false);
  });
});
