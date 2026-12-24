// A backup restore, in steps that can be interrupted anywhere.
//
// Everything is first staged beside the live data: library.db.restore, and the downloads and
// the AsyncStorage dump under CO3/restore. Then the file `ready` is written. Without it a
// restore never happened: what is staged is deleted. With it the restore is decided, and the
// steps below run, at once and again at the next start if the app was ended meanwhile. Each
// of them can be repeated.
import AsyncStorage from '@react-native-async-storage/async-storage';
import RNFS from 'react-native-fs';
import { DEVICE_ONLY_STORAGE_KEYS } from '../translation/deviceOnlyKeys';
import { databasePath } from './dbPath';

// Files SQLite keeps next to a database that was not closed cleanly: they belong to that
// file alone, and corrupt another one.
const DB_SIDE_FILE_SUFFIXES = ['-wal', '-shm', '-journal'];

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

// The restore is decided from here on.
export async function commitRestore() {
  const { ready } = restorePaths();
  await RNFS.writeFile(`${ready}.tmp`, 'ready', 'utf8');
  await RNFS.moveFile(`${ready}.tmp`, ready);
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
    if (await RNFS.exists(db)) await removeDatabase(old);
    else await putOldDatabaseBack();
    return;
  }
  if (await RNFS.exists(db)) {
    await removeDatabase(old);
    await RNFS.moveFile(db, old);
  }
  try {
    for (const suffix of DB_SIDE_FILE_SUFFIXES) await moveIfThere(db + suffix, old + suffix);
    await RNFS.moveFile(stagedDb, db);
  } catch (error) {
    await putOldDatabaseBack().catch(e => console.error('Failed to put the old database back:', e));
    throw error;
  }
  await removeDatabase(old).catch(e => console.error('Could not remove the old database:', e));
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
  if (pairs.length) await AsyncStorage.multiSet(pairs);
  const restored = new Set(pairs.map(([key]) => key));
  const stale = (await AsyncStorage.getAllKeys()).filter(
    key => !restored.has(key) && !isDeviceOnlyKey(key),
  );
  if (stale.length) await AsyncStorage.multiRemove(stale);
}

// Before the first open of library.db. Finishes a restore that was decided, and gives true;
// clears away one that was not. It rejects rather than leave no library.db while there is an
// old one: SQLite would create an empty one.
export async function recoverInterruptedRestore() {
  const { db, old, ready } = restorePaths();
  if (await RNFS.exists(ready)) {
    let swapped = true;
    try {
      await swapDatabase();
    } catch (error) {
      if (!(await RNFS.exists(db))) throw error;
      console.error('Gave up an interrupted restore:', error);
      swapped = false;
    }
    if (swapped) {
      // The library is the restored one. What fails now failed twice: going on without it
      // beats an app that never starts.
      await moveDownloads().catch(e => console.error('Could not restore all downloads:', e));
      await restoreStorage().catch(e => console.error('Could not restore the settings:', e));
    }
    // With `ready` still there the next start would do it all again: that must not pass quietly.
    await remove(ready);
    await discardRestore().catch(e => console.error('Could not clear up after the restore:', e));
    return swapped;
  }
  // Up to 0.1.6 there was no `ready`; library.db was missing between the two moves.
  if (!(await RNFS.exists(db))) await putOldDatabaseBack();
  else await removeDatabase(old).catch(e => console.error('Could not remove a leftover old database:', e));
  await discardRestore().catch(e => console.error('Could not remove a leftover restore:', e));
  return false;
}
