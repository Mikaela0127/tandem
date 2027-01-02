// A backup restore, in steps that can be interrupted anywhere.
//
// Everything is first staged beside the live data: library.db.restore, and the downloads and
// the AsyncStorage dump under CO3/restore. Then the file `ready` is written. Without it a
// restore never happened: what is staged is deleted. With it the restore is decided, and the
// steps below run, at once and again at the next start if the app was ended meanwhile. Each
// of them can be repeated.
import AsyncStorage from '@react-native-async-storage/async-storage';
import RNFS from 'react-native-fs';
import { betweenChanges } from '../downloads/DownloadQueue';
import { DEVICE_ONLY_STORAGE_KEYS } from '../translation/deviceOnlyKeys';
import { betweenPrefsChanges } from '../translation/readerPrefs';
import { settingsReplaced } from '../translation/wishAnswers';
import { databasePath } from './dbPath';
import { forLog } from '../web/hideFromLog';
import { readBytes } from './fileChunks';

// Files SQLite keeps next to a database that was not closed cleanly: they belong to that
// file alone, and corrupt another one.
const DB_SIDE_FILE_SUFFIXES = ['-wal', '-shm', '-journal'];

// How often finishing a restore may fail. A start of the app tries about twice.
const RETRIES = 5;

export const isDeviceOnlyKey = key => DEVICE_ONLY_STORAGE_KEYS.includes(key);

export function restorePaths() {
  const db = databasePath('library.db');
  const dir = `${RNFS.DocumentDirectoryPath}/CO3/restore`;
  return {
    db,
    old: `${db}.old`,
    stagedDb: `${db}.restore`,
    dir,
    stagedDownloads: `${dir}/downloads`,
    stagedStorage: `${dir}/async-storage.json`,
    ready: `${dir}/ready`,
    retries: `${dir}/retries`,
    downloads: `${RNFS.DocumentDirectoryPath}/CO3/downloads`,
  };
}

async function remove(path) {
  if (await RNFS.exists(path)) await RNFS.unlink(path);
}

async function moveIfThere(from, to) {
  if (!(await RNFS.exists(from))) return;
  await remove(to); // iOS refuses to move onto an existing file
  await RNFS.moveFile(from, to);
}

async function removeDatabase(path) {
  for (const suffix of ['', ...DB_SIDE_FILE_SUFFIXES]) await remove(path + suffix);
}

async function hasContent(path) {
  return (await RNFS.exists(path)) && Number((await RNFS.stat(path)).size) > 0;
}

// Throws when a closed database has changes that are not in its file: a copy would miss them.
export async function checkClosedCleanly(path) {
  // A rollback journal that is finished may stay, with its header cleared.
  const journal = `${path}-journal`;
  const hotJournal = (await hasContent(journal)) && (await readBytes(journal))[0] !== 0;
  if (hotJournal || (await hasContent(`${path}-wal`))) {
    throw new Error('The library was not closed completely. Restart the app and try again');
  }
}

// The restore is decided from here on.
export async function commitRestore() {
  const { ready, retries } = restorePaths();
  // One file for each retry, made now: deleting one works on a full disk, writing may not.
  await RNFS.mkdir(retries);
  for (let i = 0; i < RETRIES; i++) await RNFS.writeFile(`${retries}/${i}`, '', 'utf8');
  await RNFS.writeFile(`${ready}.tmp`, 'ready', 'utf8');
  await RNFS.moveFile(`${ready}.tmp`, ready);
}

// False when none is left.
async function takeRetry() {
  const { retries } = restorePaths();
  const [one] = (await RNFS.exists(retries)) ? await RNFS.readDir(retries) : [];
  if (one) await RNFS.unlink(one.path);
  return !!one;
}

export async function discardRestore() {
  const { ready, stagedDb, dir } = restorePaths();
  await remove(ready);
  await removeDatabase(stagedDb);
  await remove(dir);
}

// Puts the staged database in the place of library.db, which must be closed. When that fails
// the old one is put back, with its side files, and the error is thrown; library.db is then
// missing only if that failed too.
export async function swapDatabase() {
  const { db, old, stagedDb } = restorePaths();
  if (!(await RNFS.exists(stagedDb))) {
    // Done before an interruption, or not in the backup.
    if (await RNFS.exists(db)) await removeDatabase(old).catch(e => console.error('Could not remove the old database:', forLog(e)));
    else await putOldDatabaseBack();
    return;
  }
  if (await RNFS.exists(db)) {
    await removeDatabase(old);
    try {
      await RNFS.moveFile(db, old);
    } catch (error) {
      await remove(old).catch(() => {});
      throw error;
    }
  }
  try {
    for (const suffix of DB_SIDE_FILE_SUFFIXES) await moveIfThere(db + suffix, old + suffix);
    await RNFS.moveFile(stagedDb, db);
  } catch (error) {
    // Where Android cannot rename, react-native-fs copies: half a file may stand there.
    await remove(db)
      .then(putOldDatabaseBack).catch(e => console.error('Failed to put the old database back:', forLog(e)));
    throw error;
  }
  await removeDatabase(old).catch(e => console.error('Could not remove the old database:', forLog(e)));
}

// Whether library.db is whole after a swap that failed.
export async function isOldDatabaseBack() {
  const { db, old } = restorePaths();
  return (await RNFS.exists(db)) && !(await RNFS.exists(old));
}

// The side files first: library.db never stands there without them.
async function putOldDatabaseBack() {
  const { db, old } = restorePaths();
  if ((await RNFS.exists(db)) || !(await RNFS.exists(old))) return;
  for (const suffix of DB_SIDE_FILE_SUFFIXES) await moveIfThere(old + suffix, db + suffix);
  await RNFS.moveFile(old, db);
}

// The staged chapters are added to the device's own, over those of the same name.
export async function moveDownloads() {
  const { stagedDownloads, downloads } = restorePaths();
  if (await RNFS.exists(stagedDownloads)) await moveInto(stagedDownloads, downloads);
}

async function moveInto(from, to) {
  // 0.1.7 could leave a file in the place of a work's folder (saveFile in Downloader.js).
  if ((await RNFS.exists(to)) && (await RNFS.stat(to)).isFile()) await RNFS.unlink(to);
  await RNFS.mkdir(to);
  for (const item of await RNFS.readDir(from)) {
    if (item.isDirectory()) await moveInto(item.path, `${to}/${item.name}`);
    else await moveIfThere(item.path, `${to}/${item.name}`);
  }
}

// Writes the backup's keys, then removes the device's other keys, except the ones
// that stay with the device. Writing first means a failure leaves the old values.
export async function restoreStorage() {
  const { stagedStorage } = restorePaths();
  if (!(await RNFS.exists(stagedStorage))) return;
  const pairs = JSON.parse(await RNFS.readFile(stagedStorage, 'utf8'));
  const replace = async () => {
    if (pairs.length) await AsyncStorage.multiSet(pairs);
    const restored = new Set(pairs.map(([key]) => key));
    const stale = (await AsyncStorage.getAllKeys()).filter(
      key => !restored.has(key) && !isDeviceOnlyKey(key),
    );
    if (stale.length) await AsyncStorage.multiRemove(stale);
  };
  await betweenChanges(() => betweenPrefsChanges(replace));
  // Android's restart keeps this JS runtime.
  settingsReplaced();
}

// Before the first open of library.db. Finishes a restore that was decided, and gives true;
// clears away one that was not. It rejects rather than leave no library.db while there is an
// old one: SQLite would create an empty one. It also rejects when the settings or chapters
// cannot be put in place, so that the next start tries again.
export async function recoverInterruptedRestore() {
  const { db, old, ready } = restorePaths();
  if (await RNFS.exists(ready)) {
    let swapped = true;
    try {
      await swapDatabase();
    } catch (error) {
      if (!(await isOldDatabaseBack())) throw error;
      console.error('Gave up an interrupted restore:', forLog(error));
      swapped = false;
    }
    if (swapped) {
      try {
        await moveDownloads();
        await restoreStorage();
      } catch (error) {
        if (await takeRetry()) throw error;
        // Going on without the rest beats an app that never starts.
        console.error('Gave up the rest of a restore:', forLog(error));
      }
    }
    // With `ready` still there the next start would do it all again: that must not pass quietly.
    await remove(ready);
    await discardRestore().catch(e => console.error('Could not clear up after the restore:', forLog(e)));
    return swapped;
  }
  // Up to 0.1.6 there was no `ready`; library.db was missing between the two moves.
  if (!(await RNFS.exists(db))) await putOldDatabaseBack();
  else await removeDatabase(old).catch(e => console.error('Could not remove a leftover old database:', forLog(e)));
  await discardRestore().catch(e => console.error('Could not remove a leftover restore:', forLog(e)));
  return false;
}
