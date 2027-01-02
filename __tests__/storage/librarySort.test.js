// The order of the library. Runs on real SQLite, which does the sorting.
import { phoneDb } from '../helpers/phoneDb';

jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));
jest.mock('react-native-fs', () => ({ exists: async () => false }));
jest.mock('../../main/storage/dbPath', () => ({ databasePath: name => `/db/${name}` }));

let mockDb;
jest.mock('react-native-sqlite-storage', () => ({
  __esModule: true,
  default: { enablePromise: () => {}, openDatabase: async () => mockDb },
}));

const { database } = require('../../main/storage/DatabaseManager');
const { HistoryDAO } = require('../../main/storage/dao/HistoryDAO');
const { LibraryDAO } = require('../../main/storage/dao/LibraryDAO');
const { WorkDAO } = require('../../main/storage/dao/WorkDAO');

const TITLES = ['Zenith', 'a quiet morning', 'Morning', 'burning bright', 'Afterglow'];
let library;
let history;
beforeEach(async () => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  await database.close();
  mockDb = phoneDb();
  const db = await database.open();
  library = new LibraryDAO(db);
  history = new HistoryDAO(db);
  for (const [i, title] of TITLES.entries()) {
    await new WorkDAO(db).add({ id: String(i), title, author: 'someone', tags: [], warnings: [] });
  }
});
afterEach(() => jest.restoreAllMocks());

const titles = rows => rows.map(({ work }) => work.title);

test('by title, whatever letter case it is in', async () => {
  for (const i of TITLES.keys()) await library.add(String(i));
  const sorted = ['a quiet morning', 'Afterglow', 'burning bright', 'Morning', 'Zenith'];
  expect(titles(await library.getByPage(1, 20, 'alphabetical'))).toEqual(sorted);
  expect(titles(await library.search('someone', 1, 20, 'alphabetical'))).toEqual(sorted);
});

test('by the last reading, also of a work that was read before it was put into the library', async () => {
  const now = Date.now();
  await library.add('0');
  await library.add('1');
  await mockDb.executeSql('UPDATE library SET readIndex = ? WHERE workId = ?', [now - 3000, '0']);
  // Read twice, then added.
  await history.add({ workId: '2', date: now - 5000, chapter: 1, chapterEnd: 1 });
  await history.add({ workId: '2', date: now - 1000, chapter: 2, chapterEnd: 3 });
  await library.add('2');
  await history.add({ workId: '3', date: now - 4000, chapter: 1, chapterEnd: 1 });
  await library.add('3');
  expect(titles(await library.getByPage(1, 20, 'lastRead'))).toEqual(['Morning', 'Zenith', 'burning bright', 'a quiet morning']);
});

test('a work that is added a second time keeps its day and its place in "Last Read", and goes into the category named last', async () => {
  const entry = () => mockDb.raw.prepare("SELECT dateAdded, collection, readIndex FROM library WHERE workId = '0'").get();
  await library.add('0', 'Winter');
  await mockDb.executeSql("UPDATE library SET dateAdded = 1, readIndex = 2 WHERE workId = '0'");
  await library.add('0', 'Winter');
  expect(entry()).toEqual({ dateAdded: 1, collection: 'Winter', readIndex: 2 });
  await library.add('0', 'Default');
  expect(entry()).toEqual({ dateAdded: 1, collection: 'Default', readIndex: 2 });
});
