// Where the app's SQLite files live, worked out at run time.
//
// CO3 hard-coded /data/data/com.co3/databases. That breaks silently when the application
// id changes, and it is not the data directory of a secondary Android user or a work
// profile (/data/user/<n>/<id>). react-native-sqlite-storage with location 'default'
// keeps databases in Context.getDatabasePath(), which is <data dir>/databases on Android,
// and in Library/LocalDatabase on iOS. On Android, react-native-fs gives the files
// directory (Context.getFilesDir(), <data dir>/files), so the databases directory is its
// sibling.

import { Platform } from 'react-native';
import RNFS from 'react-native-fs';

// The databases directory for `os`, from react-native-fs's directories. Throws rather than
// guess when the Android files directory does not look like <data dir>/files.
export function databaseDir(os, { documentDir, libraryDir }) {
  if (os === 'android') {
    const files = String(documentDir || '').replace(/\/+$/, '');
    const cut = files.lastIndexOf('/');
    if (cut <= 0 || files.slice(cut + 1) !== 'files') {
      throw new Error(`Unexpected Android files directory: ${documentDir}`);
    }
    return `${files.slice(0, cut)}/databases`;
  }
  if (os === 'ios') {
    const library = String(libraryDir || '').replace(/\/+$/, '');
    if (!library) throw new Error('No iOS Library directory');
    return `${library}/LocalDatabase`;
  }
  throw new Error(`No database directory on ${os}`);
}

// The full path of the database file `fileName` (for example 'library.db') on this device.
export function databasePath(fileName) {
  const dir = databaseDir(Platform.OS, {
    documentDir: RNFS.DocumentDirectoryPath,
    libraryDir: RNFS.LibraryDirectoryPath,
  });
  return `${dir}/${fileName}`;
}
