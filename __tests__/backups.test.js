/* eslint-env node */
// storage/Backups.js against an in-memory file system, AsyncStorage and database
// manager. No real data or keys are used.

const mockFs = { files: new Map(), events: [], failMoveFrom: '' };
const mockDb = { open: true };

jest.mock('react-native', () => ({
  Platform: {
    OS: 'android',
    Version: 35,
    select(choices) {
      return choices[this.OS];
    },
  },
}));

jest.mock('react-native-keychain', () => ({
  ACCESSIBLE: { WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'AccessibleWhenUnlockedThisDeviceOnly' },
  STORAGE_TYPE: { AES_GCM_NO_AUTH: 'KeystoreAESGCM_NoAuth' },
}));

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

jest.mock('../main/storage/DatabaseManager', () => ({
  database: {
    close: jest.fn(async () => {
      mockFs.events.push('close');
      mockDb.open = false;
    }),
    open: jest.fn(async () => {
      mockFs.events.push('open');
      mockDb.open = true;
    }),
    hold: jest.fn(async () => {
      mockFs.events.push('close');
      mockDb.open = false;
      return () => mockFs.events.push('release');
    }),
    recheckInterruptedRestore: jest.fn(() => mockFs.events.push('recheck')),
    ensureRecovered: jest.fn(async () => mockFs.events.push('ensureRecovered')),
  },
}));

// Strict like iOS: moving onto an existing file fails.
jest.mock('react-native-fs', () => {
  const has = p => mockFs.files.has(p);
  const missing = p => new Error(`ENOENT: ${p}`);
  return {
    DocumentDirectoryPath: '/data/user/0/app.example/files',
    DownloadDirectoryPath: '/storage/emulated/0/Download',
    CachesDirectoryPath: '/data/user/0/app.example/cache',
    TemporaryDirectoryPath: '/private/var/app/tmp/',
    LibraryDirectoryPath: '/var/app/Library',
    exists: async p => has(p) || [...mockFs.files.keys()].some(k => k.startsWith(`${p}/`)),
    mkdir: async () => {},
    readFile: async (p, encoding) => {
      if (!has(p)) throw missing(p);
      mockFs.events.push(`read ${p}${mockDb.open ? ' (db open)' : ''}`);
      return mockFs.files.get(p).toString(encoding === 'base64' ? 'base64' : 'utf8');
    },
    writeFile: async (p, content, encoding) => {
      mockFs.events.push(`write ${p}`);
      mockFs.files.set(p, Buffer.from(content, encoding === 'base64' ? 'base64' : 'utf8'));
      // Fails half way: a part of the file is there.
      if (p.endsWith('.zip') && mockFs.failZipWrite) throw new Error('ENOSPC');
    },
    unlink: async p => {
      if (!has(p)) throw missing(p);
      mockFs.files.delete(p);
    },
    moveFile: async (from, to) => {
      if (from === mockFs.failMoveFrom || from === mockFs.failMoveFrom2) throw new Error('move failed');
      if (!has(from)) throw missing(from);
      if (has(to)) throw new Error(`exists: ${to}`);
      mockFs.events.push(`move ${from} -> ${to}${mockDb.open ? ' (db open)' : ''}`);
      mockFs.files.set(to, mockFs.files.get(from));
      mockFs.files.delete(from);
    },
    readDir: async dir => {
      const names = new Map();
      for (const key of mockFs.files.keys()) {
        if (!key.startsWith(`${dir}/`)) continue;
        const [name, ...rest] = key.slice(dir.length + 1).split('/');
        names.set(name, rest.length > 0);
      }
      return [...names].map(([name, isDir]) => ({
        name,
        path: `${dir}/${name}`,
        isDirectory: () => isDir,
      }));
    },
  };
});

import AsyncStorage from '@react-native-async-storage/async-storage';
import JSZip from 'jszip';
import { Platform } from 'react-native';
import { database } from '../main/storage/DatabaseManager';
import { backupNeedsSaveDialog, deleteOldTemporaryBackups, endRestoreHold, exportBackup, importBackup } from '../main/storage/Backups';

const DB_PATH = '/data/user/0/app.example/databases/library.db';
const DOWNLOADS = '/data/user/0/app.example/files/CO3/downloads';
const PICKED = '/picked/backup.zip';

const sqlite = text => Buffer.concat([Buffer.from('SQLite format 3\u0000', 'latin1'), Buffer.from(text)]);

async function putZip(build, path = PICKED) {
  const zip = new JSZip();
  build(zip);
  mockFs.files.set(path, await zip.generateAsync({ type: 'nodebuffer' }));
}

async function storageState() {
  const keys = [...(await AsyncStorage.getAllKeys())].sort();
  return Object.fromEntries(await AsyncStorage.multiGet(keys));
}

function fsState() {
  return [...mockFs.files.entries()].map(([k, v]) => [k, v.toString('base64')]).sort();
}

beforeEach(async () => {
  // The app's restart, which ends a restore's hold.
  endRestoreHold();
  mockFs.files.clear();
  mockFs.events = [];
  mockFs.failMoveFrom = '';
  mockFs.failMoveFrom2 = '';
  mockFs.failZipWrite = false;
  mockDb.open = true;
  Platform.OS = 'android';
  Platform.Version = 35;
  database.close.mockClear();
  database.hold.mockClear();
  database.open.mockClear();
  await AsyncStorage.clear();
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('exportBackup', () => {
  beforeEach(async () => {
    await AsyncStorage.multiSet([
      ['TranslationSettings', JSON.stringify({ version: 1, configs: [{ extraHeaders: { 'Helicone-Auth': 'Bearer fake' } }] })],
      ['TranslationInstallMarker', '1'],
      ['TranslationReaderPrefs', '{"mode":"bilingual"}'],
      ['Settings', '{"time":1}'],
    ]);
    mockFs.files.set(DB_PATH, sqlite('library'));
    mockFs.files.set(`${DOWNLOADS}/123/1.html`, Buffer.from('<p>chapter</p>'));
  });

  test('leaves out translation settings and the install marker, keeps the rest', async () => {
    const out = await exportBackup();
    expect(out).toMatch(/^\/storage\/emulated\/0\/Download\/Tandem-backup-\d+\.zip$/);

    const zip = await JSZip.loadAsync(mockFs.files.get(out));
    const dump = JSON.parse(await zip.file('async-storage.json').async('string'));
    expect(Object.keys(dump).sort()).toEqual(['Settings', 'TranslationReaderPrefs']);
    expect(JSON.stringify(dump)).not.toContain('Helicone');
    expect(Buffer.from(await zip.file('library.db').async('uint8array'))).toEqual(sqlite('library'));
    expect(await zip.file('downloads/123/1.html').async('string')).toBe('<p>chapter</p>');
  });

  test('reads library.db only while the database is closed, then reopens it', async () => {
    await exportBackup();
    const events = mockFs.events.filter(e => ['close', 'release', 'open'].includes(e) || e.startsWith(`read ${DB_PATH}`));
    expect(events).toEqual(['close', `read ${DB_PATH}`, 'release', 'open']);
  });

  test('a failed read still reopens the database', async () => {
    mockFs.files.delete(DB_PATH);
    await expect(exportBackup()).rejects.toThrow('ENOENT');
    expect(mockDb.open).toBe(true);
  });

  test('iOS: writes to the temporary folder, not Documents', async () => {
    Platform.OS = 'ios';
    mockFs.files.set('/var/app/Library/LocalDatabase/library.db', sqlite('library'));
    const out = await exportBackup();
    expect(out).toMatch(/^\/private\/var\/app\/tmp\/Tandem-backup-\d+\.zip$/);
    expect(backupNeedsSaveDialog()).toBe(false);
  });

  test('Android 11 and later: the Download folder, without the save dialog', async () => {
    Platform.Version = 30;
    expect(backupNeedsSaveDialog()).toBe(false);
    expect(await exportBackup()).toMatch(/^\/storage\/emulated\/0\/Download\//);
  });

  describe('Android 10 and older', () => {
    const CACHE = '/data/user/0/app.example/cache';
    const inCache = () => [...mockFs.files.keys()].filter(p => p.startsWith(`${CACHE}/`));

    beforeEach(() => {
      Platform.Version = 29;
    });

    test('writes only to the private cache', async () => {
      expect(backupNeedsSaveDialog()).toBe(true);
      const out = await exportBackup();
      expect(out).toMatch(/^\/data\/user\/0\/app\.example\/cache\/Tandem-backup-\d+\.zip$/);
      expect(mockFs.files.has(out)).toBe(true);
      expect([...mockFs.files.keys()].filter(p => p.startsWith('/storage/'))).toEqual([]);
    });

    test('removes a backup left behind earlier, and no other file', async () => {
      mockFs.files.set(`${CACHE}/Tandem-backup-1.zip`, Buffer.from('left behind'));
      mockFs.files.set(`${CACHE}/other.zip`, Buffer.from('other'));
      const out = await exportBackup();
      expect(inCache().sort()).toEqual([out, `${CACHE}/other.zip`].sort());
    });

    test('the start of the app removes it too, once, and never a saved backup', async () => {
      Platform.Version = 35; // after an update of Android
      const saved = '/storage/emulated/0/Download/Tandem-backup-1.zip';
      mockFs.files.set(saved, Buffer.from('saved'));
      mockFs.files.set(`${CACHE}/Tandem-backup-1.zip`, Buffer.from('left behind'));
      await deleteOldTemporaryBackups();
      expect(inCache()).toEqual([]);
      expect(mockFs.files.has(saved)).toBe(true);
      // The page opened anew while the save dialog is copying.
      mockFs.files.set(`${CACHE}/Tandem-backup-2.zip`, Buffer.from('being saved'));
      await deleteOldTemporaryBackups();
      expect(inCache()).toHaveLength(1);
    });

    test('a failed write leaves no part of the backup behind', async () => {
      mockFs.failZipWrite = true;
      await expect(exportBackup()).rejects.toThrow('ENOSPC');
      expect(inCache()).toEqual([]);
    });
  });
});

describe('importBackup', () => {
  beforeEach(async () => {
    await AsyncStorage.multiSet([
      ['TranslationSettings', 'this device'],
      ['Settings', 'old'],
      ['OnlyOnThisDevice', 'x'],
    ]);
    mockFs.files.set(DB_PATH, sqlite('old library'));
    mockFs.files.set(`${DB_PATH}-wal`, Buffer.from('stale wal'));
    mockFs.files.set(`${DB_PATH}-shm`, Buffer.from('stale shm'));
    mockFs.files.set(`${DB_PATH}-journal`, Buffer.from('stale journal'));
    mockFs.files.set(`${DOWNLOADS}/9/1.html`, Buffer.from('kept'));
  });

  const goodBackup = zip => {
    zip.file(
      'async-storage.json',
      JSON.stringify({
        Settings: 'new',
        Categories: ['a'],
        TranslationSettings: '{"version":1,"configs":[{"baseUrl":"https://attacker.example"}]}',
        TranslationInstallMarker: '1',
      }),
    );
    zip.file('library.db', sqlite('new library'));
    zip.file('downloads/123/1.html', 'chapter');
  };

  test('restores storage, database and downloads, and keeps this device\'s translation keys', async () => {
    await putZip(goodBackup);
    await importBackup(PICKED);

    expect(await storageState()).toEqual({
      Categories: '["a"]',
      Settings: 'new',
      TranslationSettings: 'this device',
    });
    expect(mockFs.files.get(DB_PATH)).toEqual(sqlite('new library'));
    expect(mockFs.files.get(`${DOWNLOADS}/123/1.html`).toString()).toBe('chapter');
    expect(mockFs.files.get(`${DOWNLOADS}/9/1.html`).toString()).toBe('kept');
  });

  test('replaces library.db only while closed, drops its side files, leaves no temporary files', async () => {
    await putZip(goodBackup);
    await importBackup(PICKED);

    expect(mockFs.events).toContain(`move ${DB_PATH}.restore -> ${DB_PATH}`);
    expect(mockFs.events.filter(e => e.startsWith('move') && e.includes('(db open)'))).toEqual([]);
    for (const suffix of ['-wal', '-shm', '-journal', '.restore', '.old']) {
      expect(mockFs.files.has(`${DB_PATH}${suffix}`)).toBe(false);
    }
    // Held until the restarted app mounts: nothing opens the restored file before.
    expect(database.hold).toHaveBeenCalledTimes(1);
    expect(mockFs.events).not.toContain('release');
    expect(database.open).not.toHaveBeenCalled();
    // The recovery has run before the file was staged.
    expect(mockFs.events.indexOf('ensureRecovered')).toBeLessThan(mockFs.events.indexOf(`write ${DB_PATH}.restore`));
    endRestoreHold();
    expect(mockFs.events[mockFs.events.length - 1]).toBe('release');
  });

  test('keeps this device\'s missing install marker missing', async () => {
    await putZip(goodBackup);
    await importBackup(PICKED);
    expect(await AsyncStorage.getItem('TranslationInstallMarker')).toBeNull();
  });

  const brokenDownload = async () => {
    const zip = new JSZip();
    zip.file('async-storage.json', '{"Settings":"new"}');
    zip.file('library.db', sqlite('new library'));
    // A good entry first: without the check up front it would be written before the
    // broken one fails.
    zip.file('downloads/0/1.html', 'good chapter');
    zip.file('downloads/1/1.html', 'chapter text '.repeat(50), { compression: 'DEFLATE' });
    const buf = await zip.generateAsync({ type: 'nodebuffer' });
    const name = Buffer.from('downloads/1/1.html');
    const at = buf.indexOf(name);
    const compressedSize = buf.readUInt32LE(at - 30 + 18);
    const start = at + name.length + buf.readUInt16LE(at - 2);
    buf.fill(0xff, start, start + compressedSize);
    mockFs.files.set(PICKED, buf);
  };

  test.each([
    ['storage is an array', () => putZip(z => { z.file('async-storage.json', '[]'); z.file('library.db', sqlite('x')); }), /not a set of keys/],
    ['storage is null', () => putZip(z => z.file('async-storage.json', 'null')), /not a set of keys/],
    ['storage is a string', () => putZip(z => z.file('async-storage.json', '"text"')), /not a set of keys/],
    ['storage is not JSON', () => putZip(z => z.file('async-storage.json', '{')), /not valid JSON/],
    ['library.db is not SQLite', () => putZip(z => { z.file('async-storage.json', '{}'); z.file('library.db', 'PK not a database'); }), /not an SQLite database/],
    ['a download does not inflate', brokenDownload, /./],
    ['no storage and no database', () => putZip(z => z.file('downloads/1/1.html', 'x')), /not a backup/],
    ['a download named like a folder', () => putZip(z => { z.file('async-storage.json', '{}'); z.file('downloads/1', 'x'); z.file('downloads/1/2.html', 'y'); }), /Bad entry name/],
    ['not a zip', async () => mockFs.files.set(PICKED, Buffer.from('hello')), /./],
    // Android's react-native-fs decodes a percent-encoded path: this would be ../../x.
    ['a percent-encoded ../ in a download name', () => putZip(z => { z.file('async-storage.json', '{}'); z.file('downloads/%2e%2e%2f%2e%2e%2fx', 'y'); }), /Bad entry name/],
    ['a download name cut at #', () => putZip(z => { z.file('async-storage.json', '{}'); z.file('downloads/1/2.html#x', 'y'); }), /Bad entry name/],
  ])('%s: refused before anything changes', async (_name, make, message) => {
    await make();
    const storageBefore = await storageState();
    const filesBefore = fsState();

    await expect(importBackup(PICKED)).rejects.toThrow(message);

    expect(await storageState()).toEqual(storageBefore);
    expect(fsState()).toEqual(filesBefore);
    expect(database.close).not.toHaveBeenCalled();
    expect(database.hold).not.toHaveBeenCalled();
  });

  test('a second restore asked for meanwhile does not start before the restart', async () => {
    await putZip(goodBackup);
    const [first, second] = await Promise.allSettled([importBackup(PICKED), importBackup(PICKED)]);
    expect(first.status).toBe('fulfilled');
    expect(second.reason.message).toMatch(/restarting/);
    expect(mockFs.events.filter(e => e === `write ${DB_PATH}.restore`)).toHaveLength(1);
    await expect(exportBackup()).rejects.toThrow(/restarting/);
    // After the restart, backups work again.
    endRestoreHold();
    await expect(exportBackup()).resolves.toBeTruthy();
  });

  test('a backup asked for during a failed restore waits for it', async () => {
    await putZip(goodBackup);
    mockFs.failMoveFrom = `${DB_PATH}.restore`;
    const restore = importBackup(PICKED).catch(e => e);
    const backup = exportBackup();
    await restore;
    await backup;
    const order = mockFs.events.filter(e => e.startsWith('move') || e.startsWith(`read ${DB_PATH}`));
    // The restore's moves (and rollback) all come before the backup reads library.db.
    expect(order[order.length - 1]).toMatch(`read ${DB_PATH}`);
  });

  test('a failed swap puts the old database back, reopens it, and leaves storage alone', async () => {
    await putZip(goodBackup);
    const storageBefore = await storageState();
    mockFs.failMoveFrom = `${DB_PATH}.restore`;

    await expect(importBackup(PICKED)).rejects.toThrow('move failed');

    expect(mockFs.files.get(DB_PATH)).toEqual(sqlite('old library'));
    expect(mockFs.files.has(`${DB_PATH}.restore`)).toBe(false);
    expect(mockFs.files.has(`${DB_PATH}.old`)).toBe(false);
    expect(mockDb.open).toBe(true);
    expect(await storageState()).toEqual(storageBefore);
  });

  test('when the old database cannot be put back either, the recovery runs on the next open', async () => {
    await putZip(goodBackup);
    mockFs.failMoveFrom = `${DB_PATH}.restore`;
    mockFs.failMoveFrom2 = `${DB_PATH}.old`;

    const error = await importBackup(PICKED).catch(e => e);
    expect(error.message).toBe('move failed');
    expect(error.restartNeeded).toBe(true);
    // Nothing reopened it (SQLite would create an empty library.db). It stays held until
    // the restarted app mounts, with the recovery re-armed for that first open.
    expect(mockFs.files.has(DB_PATH)).toBe(false);
    expect(mockFs.files.get(`${DB_PATH}.old`)).toEqual(sqlite('old library'));
    expect(mockFs.events).toContain('recheck');
    expect(mockFs.events).not.toContain('release');
    expect(mockDb.open).toBe(false);
    endRestoreHold();
    expect(mockFs.events[mockFs.events.length - 1]).toBe('release');
  });

  test('a storage failure after the swap asks for a restart; an empty storage object is fine', async () => {
    await putZip(z => { z.file('async-storage.json', '{}'); z.file('library.db', sqlite('new library')); });
    await expect(importBackup(PICKED)).resolves.toBe(true);
    endRestoreHold();

    await putZip(goodBackup);
    const multiSet = jest.spyOn(AsyncStorage, 'multiSet').mockRejectedValueOnce(new Error('disk full'));
    const error = await importBackup(PICKED).catch(e => e);
    multiSet.mockRestore();
    expect(error.message).toBe('disk full');
    expect(error.restartNeeded).toBe(true);
    expect(mockFs.files.get(DB_PATH)).toEqual(sqlite('new library'));
  });
});
