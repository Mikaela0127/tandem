// Opens translations.db (translation design, section 9). The only cache file that
// imports the native SQLite module; cache.ts takes the database as a parameter.
//
// A separate file from CO3's library.db, because CO3's backup export copies
// library.db whole into a zip in the public Download folder. `location: 'default'`
// is Library/LocalDatabase on iOS, which is not backed up to iCloud; Android sets
// allowBackup=false.

import SQLite from 'react-native-sqlite-storage';
import { openCache, type SqlDb } from './cache';

SQLite.enablePromise(true);

export function translationCache(): Promise<SqlDb> {
  return openCache(() => SQLite.openDatabase({ name: 'translations.db', location: 'default' }) as Promise<SqlDb>);
}
