// A phone that shows no notifications of the app still downloads chapters and looks for new ones.
import { phoneDb } from '../helpers/phoneDb';

jest.mock('react-native', () => ({
  AppRegistry: {}, NativeModules: {}, Platform: { OS: 'ios' }, DeviceEventEmitter: { emit: jest.fn() },
}));
jest.mock('react-native-fs', () => ({
  exists: async file => file.endsWith('library.db'), unlink: async () => {}, moveFile: async () => {},
}));
const mockRefused = async () => { throw new Error('Source is not authorized.'); };
jest.mock('react-native-notify-kit', () => ({
  __esModule: true,
  default: {
    createChannel: jest.fn(async o => o.id),
    displayNotification: jest.fn(mockRefused),
    requestPermission: async () => {},
    cancelNotification: jest.fn(async () => {}),
    stopForegroundService: jest.fn(async () => {}),
  },
  AndroidForegroundServiceType: {}, AndroidImportance: {}, AndroidStyle: {}, EventType: {},
}));
const mockStore = new Map();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async key => mockStore.get(key) ?? null,
    setItem: async (key, value) => { mockStore.set(key, value); },
  },
}));
jest.mock('../../main/storage/dbPath', () => ({ databasePath: name => `/db/${name}` }));
jest.mock('../../main/downloads/Downloader', () => ({
  downloadChapter: jest.fn(async () => {}), isDownloaded: async () => false,
}));
jest.mock('../../main/storage/jsonSettings', () => ({ getJsonSettings: async () => ({}) }));
jest.mock('../../main/storage/Credentials', () => ({ getUsername: async () => null }));
jest.mock('../../main/web/other/bookmarks', () => ({ fetchBookmarks: jest.fn() }));
jest.mock('../../main/web/worksScreen/fetchWork', () => ({ fetchWorkFromWorkID: jest.fn(async () => null) }));
let mockDb;
jest.mock('react-native-sqlite-storage', () => ({
  __esModule: true, default: { enablePromise: () => {}, openDatabase: async () => mockDb },
}));

const { database } = require('../../main/storage/DatabaseManager');
const { WorkDAO } = require('../../main/storage/dao/WorkDAO');
const { LibraryDAO } = require('../../main/storage/dao/LibraryDAO');
const { addToDownloadQueue, getDownloadQueue } = require('../../main/downloads/DownloadQueue');
const { processQueue } = require('../../main/downloads/DownloadManager');
const { downloadChapter } = require('../../main/downloads/Downloader');
const { fetchWorkFromWorkID } = require('../../main/web/worksScreen/fetchWork');
const { run } = require('../../main/web/updater');

beforeEach(async () => {
  jest.clearAllMocks();
  mockStore.clear();
  for (const how of ['log', 'warn', 'error']) jest.spyOn(console, how).mockImplementation(() => {});
  jest.spyOn(global, 'setTimeout').mockImplementation(fn => { fn(); });
  await database.close();
  mockDb = phoneDb();
});
afterEach(() => jest.restoreAllMocks());

test('downloads a chapter though no notification may be shown', async () => {
  await addToDownloadQueue([{ workId: '7', chapterId: '71' }]);
  await processQueue();

  expect(downloadChapter).toHaveBeenCalledWith('7', '71');
  expect(await getDownloadQueue()).toEqual([]);
});

test('looks for new chapters though no notification may be shown', async () => {
  const db = await database.open();
  await new WorkDAO(db).add({
    id: '7', title: 'A Title', author: 'someone', tags: [], warnings: [], currentChapter: 3, chapterCount: null,
  });
  await new LibraryDAO(db).add('7', 'Mine');
  await run();

  expect(fetchWorkFromWorkID.mock.calls.map(([id]) => String(id))).toEqual(['7']);
});
