// Where a work goes on: in the chapter opened last. Runs on real SQLite, because the order in
// which positions were saved is what SQLite makes of REPLACE.
import { phoneDb } from '../helpers/phoneDb';

jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));
jest.mock('react-native-fs', () => ({ exists: async () => false }));
jest.mock('../../main/storage/dbPath', () => ({ databasePath: name => `/db/${name}` }));
jest.mock('../../main/downloads/DownloadQueue', () => ({ addToDownloadQueue: jest.fn() }));
jest.mock('../../main/storage/jsonSettings', () => ({ getJsonSettings: async () => ({}) }));

let mockDb;
jest.mock('react-native-sqlite-storage', () => ({
  __esModule: true,
  default: { enablePromise: () => {}, openDatabase: async () => mockDb },
}));

const { database } = require('../../main/storage/DatabaseManager');
const { ChapterDAO } = require('../../main/storage/dao/ChapterDAO');
const { ProgressDAO, onChapterOpened } = require('../../main/storage/dao/ProgressDAO');

let dao;
let chapters;
const store = (workId, ids) =>
  chapters.syncChaptersForWork(workId, ids.map((id, i) => ({ id, number: i + 1, name: `Chapter ${id}`, date: 1 })));
const reading = async (workId = '7') => (await dao.readingIn([workId])).get(workId);

beforeEach(async () => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  await database.close();
  mockDb = phoneDb();
  const db = await database.open();
  dao = new ProgressDAO(db);
  chapters = new ChapterDAO(db);
  await store('7', [71, 72, 73, 74]);
  await store('8', [81, 82]);
});
afterEach(() => jest.restoreAllMocks());

test('a work goes on in the chapter opened last, although one before it was left early', async () => {
  await dao.setLastRead('7', 71);
  await dao.set('7', 71, 0.6);
  await dao.setLastRead('7', 72);
  await dao.set('7', 72, 0.3, { seg: 4, offset: 0 });
  expect(await reading()).toMatchObject({ index: 1, progress: 0.3, total: 4, finished: false });
  expect(await dao.getReadOrder('7')).toEqual([72, 71]);
});

test('also when nothing of it was saved: it may fit on the screen', async () => {
  await dao.setLastRead('7', 73);
  expect(await reading()).toMatchObject({ index: 2, progress: 0, started: true });
  expect(await dao.getProgressList('7')).toEqual([]);
});

test('the position of the chapter just left, saved after the next one opened, changes nothing of it', async () => {
  await dao.setLastRead('7', 71);
  await dao.setLastRead('7', 72);
  await dao.set('7', 71, 0.7);
  expect(await reading()).toMatchObject({ index: 1, progress: 0 });
  expect(await dao.getReadOrder('7')).toEqual([72, 71]);
});

test('going back to an earlier chapter makes that the one', async () => {
  await dao.setLastRead('7', 73);
  await dao.set('7', 73, 0.5);
  await dao.setLastRead('7', 71);
  await dao.set('7', 71, 0.2);
  expect(await reading()).toMatchObject({ index: 0, progress: 0.2 });
});

test('a chapter read to its end leads on, past those read already', async () => {
  await dao.set('7', 72, 1);
  await dao.setLastRead('7', 71);
  await dao.set('7', 71, 1);
  expect(await reading()).toMatchObject({ index: 2, progress: 0 });
});

test('the first chapter, opened and not moved in, is no start', async () => {
  await dao.setLastRead('7', 71);
  expect(await reading()).toBeUndefined();
});

test('a library from before this was kept goes on where a position was saved last', async () => {
  await dao.set('7', 71, 1);
  await dao.set('7', 73, 0.9);
  await dao.set('7', 72, 0.4);
  expect(await reading()).toMatchObject({ index: 1, progress: 0.4 });
  expect(await dao.getReadOrder('7')).toEqual([72, 73, 71]);
  await dao.set('7', 73, 0.95);
  expect(await reading()).toMatchObject({ index: 2, progress: 0.95 });
  expect(await dao.getReadOrder('7')).toEqual([73, 72, 71]);
});

test('a chapter the author took away leaves the work at the one read before it', async () => {
  await dao.setLastRead('7', 71);
  await dao.set('7', 71, 0.6);
  await dao.setLastRead('7', 72);
  await dao.set('7', 72, 1);
  await dao.setLastRead('7', 73);
  await store('7', [71, 72, 74]);
  // 72 was read to its end: on with 74, which stands third now.
  expect(await reading()).toMatchObject({ index: 2, total: 3 });
});

test('every work has its own', async () => {
  await dao.setLastRead('7', 72);
  await dao.setLastRead('8', 82);
  const readings = await dao.readingIn(['7', '8']);
  expect([readings.get('7').index, readings.get('8').index]).toEqual([1, 1]);
  expect(await dao.getReadOrder('8')).toEqual([82]);
  expect(await dao.getReadOrder('9')).toEqual([]);
});

test('an opened chapter is told once it is stored, until the listener is removed', async () => {
  const seen = [];
  const remove = onChapterOpened(async opened => seen.push([opened, await dao.getReadOrder('7')]));
  await dao.setLastRead('7', 72);
  await Promise.resolve();
  remove();
  await dao.setLastRead('7', 73);
  expect(seen).toEqual([[{ workId: '7', chapterID: 72 }, [72]]]);
});
