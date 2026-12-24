import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import RNFS from 'react-native-fs';
import JSZip from 'jszip';
import { database } from './DatabaseManager';
import { databasePath } from './dbPath';
import { DEVICE_ONLY_STORAGE_KEYS } from '../translation/configStore';

const STORAGE_ENTRY = 'async-storage.json';
const DB_ENTRY = 'library.db';
const DOWNLOADS_ENTRY_PREFIX = 'downloads/';

const SQLITE_HEADER = 'SQLite format 3\u0000';
// Files SQLite keeps next to the database. Left beside a replaced file, a stale one
// would be applied to it and corrupt it.
const DB_SIDE_FILE_SUFFIXES = ['-wal', '-shm', '-journal'];

function getDbPath() {
  return databasePath('library.db');
}

// Android 10 and older: without a storage permission the app cannot write to the public
// Download folder, so the reader picks the place in the system's save dialog.
export function backupNeedsSaveDialog() {
  return Platform.OS === 'android' && Platform.Version < 30;
}

// Android: the public Download folder. iOS, and Android with the save dialog: a temporary
// file in the app's private storage that StorageScreen hands over and then deletes. (On
// iOS, Documents is not reachable by the reader and is part of the iCloud device backup.)
function getBackupDir() {
  if (backupNeedsSaveDialog()) return RNFS.CachesDirectoryPath;
  return Platform.select({
    android: RNFS.DownloadDirectoryPath,
    ios: (RNFS.TemporaryDirectoryPath || '').replace(/\/+$/, ''),
  });
}

function getDownloadsDir() {
  return `${RNFS.DocumentDirectoryPath}/CO3/downloads`;
}

const isDeviceOnlyKey = key => DEVICE_ONLY_STORAGE_KEYS.includes(key);

// library.db is closed and reopened through DatabaseManager, which owns the connection;
// screens only hold the raw handle it returned. A closed database has everything in its
// file (WAL checkpointed), so it is safe to copy or replace. database.hold() keeps it
// closed until released, so no other task reopens it meanwhile. Handles opened earlier
// work again after the reopen, since the SQLite plugin tracks open databases by name.
async function reopenDb() {
  try {
    await database.open();
  } catch (reopenError) {
    console.error('Failed to reopen database:', reopenError);
  }
}

async function readDbBase64() {
  const release = await database.hold();
  try {
    return await RNFS.readFile(getDbPath(), 'base64');
  } finally {
    release();
    await reopenDb();
  }
}

// Moves `from` onto `to`. iOS refuses to move onto an existing file, so the old one is
// moved aside first and put back if the move fails.
async function replaceFile(from, to) {
  const aside = `${to}.old`;
  if (await RNFS.exists(aside)) await RNFS.unlink(aside);
  const hadOld = await RNFS.exists(to);
  if (hadOld) await RNFS.moveFile(to, aside);
  try {
    await RNFS.moveFile(from, to);
  } catch (error) {
    if (hadOld) {
      await RNFS.moveFile(aside, to).catch(restoreError => {
        console.error('Failed to put the old database back:', restoreError);
      });
    }
    throw error;
  }
  if (hadOld) await RNFS.unlink(aside).catch(() => {});
}

// Puts the checked file at `tmpPath` in place of library.db. On success the database
// stays held until the restarted app mounts (restartHold above).
async function swapInDb(tmpPath) {
  const dbPath = getDbPath();
  const release = await database.hold();
  try {
    for (const suffix of DB_SIDE_FILE_SUFFIXES) {
      if (await RNFS.exists(dbPath + suffix)) await RNFS.unlink(dbPath + suffix);
    }
    await replaceFile(tmpPath, dbPath);
  } catch (error) {
    // If library.db is gone (the old file could not be put back either), a plain open
    // would make SQLite create an empty one and strand library.db.old. The first open
    // after the restart runs the recovery again instead, which moves the old file back
    // or rejects.
    if (!(await RNFS.exists(dbPath).catch(() => false))) {
      database.recheckInterruptedRestore();
      restartHold = release;
      const err = error instanceof Error ? error : new Error(String(error));
      err.restartNeeded = true;
      throw err;
    }
    release();
    await reopenDb();
    throw error;
  }
  restartHold = release;
}

const SAFE_NAME_PART = /^[A-Za-z0-9._-]+$/;

const BASE64_DIGITS =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

// The first `count` bytes of base64 `text`, one character per byte.
function base64Head(text, count) {
  let out = '';
  let buffer = 0;
  let bits = 0;
  for (let i = 0; i < text.length && out.length < count; i++) {
    const digit = BASE64_DIGITS.indexOf(text[i]);
    if (digit < 0) break;
    // Kept small: at most the low 12 bits are ever read.
    buffer = (buffer * 64 + digit) % 65536;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out += String.fromCharCode(Math.floor(buffer / 2 ** bits) % 256);
    }
  }
  return out;
}

async function addDirToZip(zip, dirPath, entryPrefix) {
  const exists = await RNFS.exists(dirPath);
  if (!exists) return;

  const items = await RNFS.readDir(dirPath);

  for (const item of items) {
    const entryPath = `${entryPrefix}${item.name}`;

    if (item.isDirectory()) {
      await addDirToZip(zip, item.path, `${entryPath}/`);
    } else {
      // html/css are utf8; if you ever store binary downloads, branch on extension
      const content = await RNFS.readFile(item.path, 'utf8');
      zip.file(entryPath, content);
    }
  }
}

// Temporary backups left behind when the system ended the app under the save dialog or the
// share sheet.
async function deleteLeftoverBackups(dir) {
  for (const item of await RNFS.readDir(dir).catch(() => [])) {
    if (/^Tandem-backup-\d+\.zip$/.test(item.name)) await RNFS.unlink(item.path).catch(() => {});
  }
}

let leftoversDeleted = false;

// At the start of the app. Once per process: Android can open the app's page anew while the
// save dialog is still copying the file.
export async function deleteOldTemporaryBackups() {
  if (leftoversDeleted || Platform.OS === 'web') return;
  leftoversDeleted = true;
  await deleteLeftoverBackups(Platform.OS === 'android' ? RNFS.CachesDirectoryPath : getBackupDir());
}

// One backup or restore at a time, in the order asked: two restores would share
// library.db.restore, and a backup taken while a restore writes the downloads would
// mix the two.
let queue = Promise.resolve();
function oneAtATime(task) {
  const run = queue.then(() => {
    if (restartHold) throw new Error('The app is restarting after a restore');
    return task();
  });
  queue = run.catch(() => {});
  return run;
}

// A restore that needs a restart (it succeeded, or its database could not be put back)
// keeps library.db held until the restarted app mounts and calls endRestoreHold().
// Until then nothing opens it: no task of the old app writes into the restored file, no
// migration can be cut short by the restart, and no other backup or restore starts.
// react-native-restart may keep this JS runtime (it does on Android), so the hold has to
// be ended explicitly; a new runtime starts without one.
let restartHold = null;

export function endRestoreHold() {
  const release = restartHold;
  restartHold = null;
  if (release) release();
}

export function exportBackup() {
  return oneAtATime(exportBackupNow);
}

export function importBackup(zipPath) {
  return oneAtATime(() => importBackupNow(zipPath));
}

async function exportBackupNow() {
  try {
    const keys = (await AsyncStorage.getAllKeys()).filter(key => !isDeviceOnlyKey(key));
    const pairs = await AsyncStorage.multiGet(keys);
    const storageDump = Object.fromEntries(pairs.filter(([, value]) => value != null));

    const dbBytes = await readDbBase64();

    const zip = new JSZip();
    zip.file(STORAGE_ENTRY, JSON.stringify(storageDump, null, 2));
    zip.file(DB_ENTRY, dbBytes, { base64: true });

    await addDirToZip(zip, getDownloadsDir(), DOWNLOADS_ENTRY_PREFIX);

    const zipBase64 = await zip.generateAsync({ type: 'base64' });

    const backupDir = getBackupDir();
    await RNFS.mkdir(backupDir);
    if (backupNeedsSaveDialog()) await deleteLeftoverBackups(backupDir);

    const fileName = `Tandem-backup-${Date.now()}.zip`;
    const outputPath = `${backupDir}/${fileName}`;

    try {
      await RNFS.writeFile(outputPath, zipBase64, 'base64');
    } catch (error) {
      if (backupNeedsSaveDialog()) await RNFS.unlink(outputPath).catch(() => {});
      throw error;
    }

    return outputPath;
  } catch (error) {
    console.error('Backup export failed:', error);
    throw error;
  }
}

// Reads and checks every part of a backup without changing anything.
async function readBackup(zipPath) {
  const zipBase64 = await RNFS.readFile(zipPath, 'base64');
  // checkCRC32: a damaged entry is refused here, not found after the swap.
  const zip = await JSZip.loadAsync(zipBase64, { base64: true, checkCRC32: true });

  const storageFile = zip.file(STORAGE_ENTRY);
  const dbFile = zip.file(DB_ENTRY);
  if (!storageFile && !dbFile) throw new Error('This file is not a backup');

  let storagePairs = null;
  if (storageFile) {
    let dump;
    try {
      dump = JSON.parse(await storageFile.async('string'));
    } catch {
      throw new Error(`${STORAGE_ENTRY} is not valid JSON`);
    }
    if (!dump || typeof dump !== 'object' || Array.isArray(dump)) {
      throw new Error(`${STORAGE_ENTRY} is not a set of keys and values`);
    }
    storagePairs = Object.entries(dump)
      .filter(([key, value]) => value != null && !isDeviceOnlyKey(key))
      .map(([key, value]) => [key, typeof value === 'string' ? value : JSON.stringify(value)]);
  }

  let dbBase64 = null;
  if (dbFile) {
    dbBase64 = await dbFile.async('base64');
    if (base64Head(dbBase64, SQLITE_HEADER.length) !== SQLITE_HEADER) {
      throw new Error(`${DB_ENTRY} is not an SQLite database`);
    }
  }

  const downloads = Object.keys(zip.files).filter(
    name => name.startsWith(DOWNLOADS_ENTRY_PREFIX) && !zip.files[name].dir,
  );
  const downloadSet = new Set(downloads);
  for (const name of downloads) {
    const parts = name.slice(DOWNLOADS_ENTRY_PREFIX.length).split('/');
    // No '..', no empty or '.' part (which would name the folder itself), and no
    // file that is also a folder of another entry: each would fail half way through.
    // Only the characters download names use (`<workId>/<chapterId>.html`): on Android,
    // react-native-fs opens a path as a file:// URI, which decodes %2e%2e%2f into ../
    // and cuts the path at '#' or '?'.
    if (parts.some(p => p === '.' || p === '..' || !SAFE_NAME_PART.test(p))) {
      throw new Error(`Bad entry name: ${name}`);
    }
    for (let i = 1; i < parts.length; i++) {
      if (downloadSet.has(DOWNLOADS_ENTRY_PREFIX + parts.slice(0, i).join('/'))) {
        throw new Error(`Bad entry name: ${name}`);
      }
    }
    // Inflated here only to prove it can be; the restore inflates each entry again,
    // so the downloads are never all in memory at once.
    await zip.file(name).async('string');
  }

  return { zip, storagePairs, dbBase64, downloads };
}

async function writeDownloads(zip, entryNames) {
  const destDir = getDownloadsDir();
  await RNFS.mkdir(destDir);
  for (const entryName of entryNames) {
    const outPath = `${destDir}/${entryName.slice(DOWNLOADS_ENTRY_PREFIX.length)}`;
    await RNFS.mkdir(outPath.substring(0, outPath.lastIndexOf('/')));
    await RNFS.writeFile(outPath, await zip.file(entryName).async('string'), 'utf8');
  }
}

// Writes the backup's keys, then removes the device's other keys, except the ones
// that stay with the device. Writing first means a failure leaves the old values.
async function replaceStorage(pairs) {
  if (pairs.length) await AsyncStorage.multiSet(pairs);
  const restored = new Set(pairs.map(([key]) => key));
  const stale = (await AsyncStorage.getAllKeys()).filter(
    key => !restored.has(key) && !isDeviceOnlyKey(key),
  );
  if (stale.length) await AsyncStorage.multiRemove(stale);
}

// Everything is checked before anything changes. Then, from least to most disruptive:
// the database goes to a temporary file, downloads are added (they only add or
// replace chapter files), the database file is swapped in, and AsyncStorage is last.
async function importBackupNow(zipPath) {
  try {
    const backup = await readBackup(zipPath);

    let tmpDbPath = null;
    try {
      if (backup.dbBase64) {
        // An open during the steps below must not run the recovery: it would remove
        // the file staged here.
        await database.ensureRecovered();
        const dbPath = getDbPath();
        await RNFS.mkdir(dbPath.substring(0, dbPath.lastIndexOf('/')));
        tmpDbPath = `${dbPath}.restore`;
        await RNFS.writeFile(tmpDbPath, backup.dbBase64, 'base64');
        backup.dbBase64 = null;
      }
      await writeDownloads(backup.zip, backup.downloads);
      if (tmpDbPath) await swapInDb(tmpDbPath);
    } catch (error) {
      if (tmpDbPath) await RNFS.unlink(tmpDbPath).catch(() => {});
      throw error;
    }

    if (backup.storagePairs) {
      try {
        await replaceStorage(backup.storagePairs);
      } catch (error) {
        // The database is already replaced and closed: the app has to restart to
        // open it, whether or not the settings came through.
        if (!tmpDbPath) throw error;
        const err = error instanceof Error ? error : new Error(String(error));
        err.restartNeeded = true;
        throw err;
      }
    }

    return true;
  } catch (error) {
    console.error('Backup import failed:', error);
    throw error;
  }
}
