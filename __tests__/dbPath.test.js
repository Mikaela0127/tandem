jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));
jest.mock('react-native-fs', () => ({
  DocumentDirectoryPath: '/data/user/0/app.example/files',
  LibraryDirectoryPath: '/var/mobile/Containers/Data/Application/ABC/Library',
}));

import { Platform } from 'react-native';
import { databaseDir, databasePath } from '../main/storage/dbPath';

describe('databaseDir', () => {
  test('Android: the sibling of the files directory, whatever the application id', () => {
    expect(databaseDir('android', { documentDir: '/data/user/0/io.github.mikaela0127.tandem/files' })).toBe(
      '/data/user/0/io.github.mikaela0127.tandem/databases',
    );
    expect(databaseDir('android', { documentDir: '/data/data/org.example.tandem/files/' })).toBe(
      '/data/data/org.example.tandem/databases',
    );
    // A secondary user or work profile.
    expect(databaseDir('android', { documentDir: '/data/user/10/io.github.mikaela0127.tandem/files' })).toBe(
      '/data/user/10/io.github.mikaela0127.tandem/databases',
    );
  });

  test('Android: refuses a files directory it does not recognise', () => {
    expect(() => databaseDir('android', { documentDir: '/data/user/0/io.github.mikaela0127.tandem/cache' })).toThrow();
    expect(() => databaseDir('android', { documentDir: '/files' })).toThrow();
    expect(() => databaseDir('android', { documentDir: '' })).toThrow();
    expect(() => databaseDir('android', {})).toThrow();
  });

  test('iOS: Library/LocalDatabase', () => {
    expect(databaseDir('ios', { libraryDir: '/x/Library' })).toBe('/x/Library/LocalDatabase');
    expect(databaseDir('ios', { libraryDir: '/x/Library/' })).toBe('/x/Library/LocalDatabase');
    expect(() => databaseDir('ios', {})).toThrow();
  });

  test('other platforms have none', () => {
    expect(() => databaseDir('web', { documentDir: '/a/files', libraryDir: '/a/Library' })).toThrow();
  });
});

describe('databasePath', () => {
  afterEach(() => {
    Platform.OS = 'android';
  });

  test('reads the directories from react-native-fs', () => {
    expect(databasePath('library.db')).toBe('/data/user/0/app.example/databases/library.db');
    Platform.OS = 'ios';
    expect(databasePath('library.db')).toBe(
      '/var/mobile/Containers/Data/Application/ABC/Library/LocalDatabase/library.db',
    );
  });
});
