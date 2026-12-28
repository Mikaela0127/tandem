import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import RNFS from 'react-native-fs';
import JSZip from 'jszip';
import { database } from './DatabaseManager';
import { forLog } from '../web/hideFromLog';
import { bytesToBase64, CHUNK_BYTES, readBytes, writeBytes } from './fileChunks';
import {
  checkClosedCleanly,
  commitRestore,
  discardRestore,
  isDeviceOnlyKey,
  isOldDatabaseBack,
  moveDownloads,
  restorePaths,
  restoreStorage,
  swapDatabase,
} from './restoreSteps';

const STORAGE_ENTRY = 'async-storage.json';
const DB_ENTRY = 'library.db';
const DOWNLOADS_ENTRY_PREFIX = 'downloads/';

const SQLITE_HEADER = 'SQLite format 3\u0000';

// Whether the reader picks the place in the system's save dialog: on a Mac, and on Android 10
// and older, where the app cannot write to the public Download folder without a permission.
export function backupNeedsSaveDialog() {
  return Platform.OS === 'ios' ? Platform.isMacCatalyst === true : Platform.Version < 30;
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

// Where only the app can look, and the system may clear.
function getPrivateDir() {
  return Platform.OS === 'android' ? RNFS.CachesDirectoryPath : getBackupDir();
}

// library.db is closed and reopened through DatabaseManager, which owns the connection.
// A closed database has everything in its file (WAL checkpointed), so it is safe to copy or
// replace. database.hold() keeps it closed until released, so no other task reopens it
// meanwhile; the statements of other tasks wait.
async function reopenDb() {
  try {
    await database.open();
  } catch (reopenError) {
    console.error('Failed to reopen database:', forLog(reopenError));
  }
}

// A copy to read from, so the library is closed only for a moment.
async function copyDb(to) {
  const { db } = restorePaths();
  const release = await database.hold();
  try {
    await checkClosedCleanly(db);
    await RNFS.copyFile(db, to);
  } finally {
    release();
    await reopenDb();
  }
}

const SAFE_NAME_PART = /^[A-Za-z0-9._-]+$/;

// Up to 0.1.7 a link stored its work under an id like "7?view_adult=true", and an iPhone its chapters in
// a folder of that name. Each of them is the first page of the work, for that is where the address of any
// chapter led with such an id. They are left out, and so are those of "7)" and the like, from a link in
// the middle of a text: nothing looks for them under these names any more.
const OF_LINK = /^downloads\/\d+[^\d/][^/]*\//;

async function addDirToZip(zip, dirPath, entryPrefix) {
  const exists = await RNFS.exists(dirPath);
  if (!exists) return;

  const items = await RNFS.readDir(dirPath);

  for (const item of items) {
    const entryPath = `${entryPrefix}${item.name}`;

    if (item.isDirectory()) {
      await addDirToZip(zip, item.path, `${entryPath}/`);
    } else {
      // As bytes: one file that is not valid UTF-8 would fail the whole backup.
      zip.file(entryPath, await readBytes(item.path));
    }
  }
}

// Temporary backups left behind when the system ended the app under the save dialog or the
// share sheet.
async function deleteLeftoverBackups(dir, name = /^Tandem-backup-\d+\.(zip|zip\.part|db)$/) {
  for (const item of await RNFS.readDir(dir).catch(() => [])) {
    if (name.test(item.name)) await RNFS.unlink(item.path).catch(() => {});
  }
}

// The picked backup is copied to <caches>/<uuid>/ under this name (StorageScreen).
export const PICKED_COPY_NAME = 'restore.zip';

// Files that were saved in the app are copied to <caches>/<this>/ to be taken out (StorageScreen).
export const OLD_FILES_NAME = 'old-files';

// These, and works that were to be saved as files, under all the names that exportWork.js gives them.
async function deleteLeftoverCopies() {
  for (const { name, path, isDirectory } of await RNFS.readDir(RNFS.CachesDirectoryPath).catch(() => [])) {
    const isCopy = !isDirectory()
      ? /\.(azw3|epub|html|mobi|pdf)(\.tandem-[\d-]+\.(partial|previous))?$/.test(name)
      : name === OLD_FILES_NAME ||
        (/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(name) && (await RNFS.exists(`${path}/${PICKED_COPY_NAME}`)));
    if (isCopy) await RNFS.unlink(path).catch(() => {});
  }
}

let leftoversDeleted = false;

// At the start of the app. Once per process: Android can open the app's page anew while the
// save dialog is still copying the file.
export async function deleteOldTemporaryBackups() {
  if (leftoversDeleted || Platform.OS === 'web') return;
  leftoversDeleted = true;
  await deleteLeftoverBackups(getPrivateDir());
  await deleteLeftoverCopies();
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

// Writes the zip as it is made, a part at a time.
function writeZip(zip, path) {
  return new Promise((resolve, reject) => {
    let parts = [];
    let size = 0;
    let written = Promise.resolve();
    const flush = () => {
      const bytes = new Uint8Array(size);
      let at = 0;
      for (const part of parts) {
        bytes.set(part, at);
        at += part.length;
      }
      parts = [];
      size = 0;
      written = written.then(() =>
        bytes.length ? RNFS.appendFile(path, bytesToBase64(bytes), 'base64') : undefined,
      );
      return written;
    };
    const stream = zip.generateInternalStream({ type: 'uint8array' });
    stream
      .on('data', part => {
        parts.push(part);
        size += part.length;
        if (size < CHUNK_BYTES) return;
        stream.pause();
        flush().then(() => stream.resume(), reject);
      })
      .on('error', reject)
      .on('end', () => flush().then(resolve, reject));
    RNFS.writeFile(path, '', 'utf8').then(() => stream.resume(), reject);
  });
}

async function exportBackupNow() {
  const name = `Tandem-backup-${Date.now()}`;
  const dbCopy = `${getPrivateDir()}/${name}.db`;
  let part = null;
  try {
    const keys = (await AsyncStorage.getAllKeys()).filter(key => !isDeviceOnlyKey(key));
    const pairs = await AsyncStorage.multiGet(keys);
    const storageDump = Object.fromEntries(pairs.filter(([, value]) => value != null));

    const zip = new JSZip();
    zip.file(STORAGE_ENTRY, JSON.stringify(storageDump, null, 2));
    await copyDb(dbCopy);
    zip.file(DB_ENTRY, await readBytes(dbCopy));
    await addDirToZip(zip, restorePaths().downloads, DOWNLOADS_ENTRY_PREFIX);

    const backupDir = getBackupDir();
    await RNFS.mkdir(backupDir);
    if (backupNeedsSaveDialog()) await deleteLeftoverBackups(backupDir);
    else await deleteLeftoverBackups(backupDir, /^Tandem-backup-\d+\.zip\.part$/);

    // Half a backup never has the name of a whole one.
    const outputPath = `${backupDir}/${name}.zip`;
    part = `${outputPath}.part`;
    await writeZip(zip, part);
    await RNFS.moveFile(part, outputPath);
    // Under its new name it is missing from the "Recent files" of Android's file picker.
    if (Platform.OS === 'android' && !backupNeedsSaveDialog()) {
      await RNFS.scanFile(outputPath).catch(() => {});
    }
    return outputPath;
  } catch (error) {
    if (part) await RNFS.unlink(part).catch(() => {});
    console.error('Backup export failed:', forLog(error));
    throw error;
  } finally {
    await RNFS.unlink(dbCopy).catch(() => {});
  }
}

// Reads and checks every part of a backup without changing anything.
async function readBackup(zipPath) {
  // checkCRC32: inflates every entry once and refuses a damaged one.
  const zip = await JSZip.loadAsync(await readBytes(zipPath), { checkCRC32: true });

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

  let db = null;
  if (dbFile) {
    db = await dbFile.async('uint8array');
    if (String.fromCharCode(...db.subarray(0, SQLITE_HEADER.length)) !== SQLITE_HEADER) {
      throw new Error(`${DB_ENTRY} is not an SQLite database`);
    }
  }

  const names = Object.keys(zip.files).filter(
    name => name.startsWith(DOWNLOADS_ENTRY_PREFIX) && !zip.files[name].dir && !OF_LINK.test(name),
  );
  for (const name of names) {
    // Only the characters download names use: on Android, react-native-fs opens a path as a
    // file:// URI, which decodes %2e%2e%2f into ../ and cuts the path at '#' or '?'.
    const parts = name.slice(DOWNLOADS_ENTRY_PREFIX.length).split('/');
    if (parts.some(p => p === '.' || p === '..' || !SAFE_NAME_PART.test(p))) {
      throw new Error(`Bad entry name: ${name}`);
    }
  }
  // Downloads are <workId>/<chapterId>.html and .css. Anything else is left out: a file in
  // the place of a work's folder would replace that folder.
  const downloads = names.filter(name => name.split('/').length === 3);

  return { zip, storagePairs, db, downloads };
}

// Writes the checked backup beside the live data (restoreSteps.js). Nothing has changed yet.
async function stageRestore(backup) {
  const { dir, stagedDb, stagedStorage, stagedDownloads } = restorePaths();
  await RNFS.mkdir(dir);
  if (backup.db) {
    await RNFS.mkdir(stagedDb.substring(0, stagedDb.lastIndexOf('/')));
    await writeBytes(stagedDb, backup.db);
    backup.db = null;
    await database.prepareLibraryFile(stagedDb.split('/').pop());
    await checkClosedCleanly(stagedDb);
  }
  for (const entryName of backup.downloads) {
    const path = `${stagedDownloads}/${entryName.slice(DOWNLOADS_ENTRY_PREFIX.length)}`;
    await RNFS.mkdir(path.substring(0, path.lastIndexOf('/')));
    await writeBytes(path, await backup.zip.file(entryName).async('uint8array'));
  }
  if (backup.storagePairs) {
    await RNFS.writeFile(stagedStorage, JSON.stringify(backup.storagePairs), 'utf8');
  }
}

function needsRestart(error) {
  const err = error instanceof Error ? error : new Error(String(error));
  err.restartNeeded = true;
  return err;
}

async function importBackupNow(zipPath) {
  try {
    const backup = await readBackup(zipPath);
    const hasDb = !!backup.db;
    // What an earlier restore left is cleared away now, not over the files staged here.
    await database.ensureRecovered();
    await discardRestore();
    try {
      await stageRestore(backup);
      await commitRestore();
    } catch (error) {
      await discardRestore().catch(() => {});
      throw error;
    }

    if (hasDb) await swapInDb();
    try {
      await moveDownloads();
      await restoreStorage();
    } catch (error) {
      if (!hasDb) {
        await discardRestore().catch(() => {});
        throw error;
      }
      // The library is already the new one: the start of the app does the rest.
      database.recheckInterruptedRestore();
      throw needsRestart(error);
    }
    await discardRestore().catch(e => console.error('Could not clear up after the restore:', forLog(e)));
    return true;
  } catch (error) {
    console.error('Backup import failed:', forLog(error));
    throw error;
  }
}

// On success library.db stays held until the restarted app mounts (restartHold above).
async function swapInDb() {
  let release;
  try {
    release = await database.hold();
  } catch (error) {
    await discardRestore().catch(() => {});
    throw error;
  }
  try {
    await swapDatabase();
  } catch (error) {
    if (!(await isOldDatabaseBack().catch(() => false))) {
      // The old library could not be put back either. A plain open would make SQLite create
      // an empty one; the first open after the restart runs the recovery instead.
      database.recheckInterruptedRestore();
      restartHold = release;
      throw needsRestart(error);
    }
    await discardRestore().catch(() => {});
    release();
    await reopenDb();
    throw error;
  }
  database.libraryReplaced();
  restartHold = release;
}

// At the start of the app, before it reads its settings. True when a restore that was
// interrupted has been finished now: the settings read so far are the old ones.
export async function finishInterruptedRestore() {
  if (Platform.OS === 'web') return false;
  endRestoreHold();
  await database.ensureRecovered();
  return database.takeRestoreFinished();
}
