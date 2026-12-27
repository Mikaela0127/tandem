// The waiting downloads: what is done with them, one after the other, and what goes wrong there.
jest.mock('react-native', () => ({ Platform: { OS: 'android' }, DeviceEventEmitter: { emit: jest.fn() } }));
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('react-native-fs', () => require('../helpers/phoneFiles').phoneFiles());
jest.mock('react-native-notify-kit', () => ({
  __esModule: true,
  default: { createChannel: async () => {}, cancelNotification: async () => {}, displayNotification: jest.fn(async () => {}) },
  AndroidImportance: {},
}));
jest.mock('../../main/web/worksScreen/fetchChapter', () => ({ fetchChapter: jest.fn() }));

import AsyncStorage from '@react-native-async-storage/async-storage';
import RNFS from 'react-native-fs';
import { processQueue } from '../../main/downloads/DownloadManager';
import { getDownloaded } from '../../main/downloads/Downloader';
import { addToDownloadQueue, getDownloadQueue } from '../../main/downloads/DownloadQueue';
import { fetchChapter } from '../../main/web/worksScreen/fetchChapter';

const item = (workId, chapterId) => ({ workId, chapterId });
const failed = async () => JSON.parse((await AsyncStorage.getItem('failedDownloads')) ?? '[]');
const answer = status => Object.assign(new Error(`Request failed with status code ${status}`), { response: { status } });

beforeEach(async () => {
  for (const how of ['log', 'warn', 'error']) jest.spyOn(console, how).mockImplementation(() => {});
  jest.spyOn(global, 'setTimeout').mockImplementation(fn => { fn(); });
  await AsyncStorage.clear();
  RNFS.disk.clear();
  RNFS.disk.set('/doc', null);
  RNFS.fails = () => {};
  fetchChapter.mockReset();
  fetchChapter.mockImplementation(async (workId, chapterId) => [`<p>${workId} ${chapterId}</p>`, '']);
});
afterEach(() => jest.restoreAllMocks());

test('a chapter that is gone fails alone', async () => {
  await addToDownloadQueue([item('7', 71), item('7', 72)]);
  fetchChapter.mockRejectedValueOnce(answer(404));
  await processQueue();
  expect(await getDownloadQueue()).toEqual([]);
  expect(await failed()).toEqual([expect.objectContaining(item('7', 71))]);
  expect(await getDownloaded('7', 72)).toEqual(['<p>7 72</p>', '']);
});

test('a chapter that cannot be saved has not been downloaded', async () => {
  await addToDownloadQueue([item('7', 71)]);
  RNFS.fails = call => {
    if (call === 'writeFile') throw new Error('ENOSPC: no space left on device');
  };
  await processQueue();
  expect(await failed()).toEqual([expect.objectContaining({ ...item('7', 71), reason: expect.stringContaining('ENOSPC') })]);
});

// 0.1.7 wrote a download of the work "7?view_adult=true" to this file, for Android ends the path there.
test('a file that lies where the folder of a work belongs is no obstacle', async () => {
  RNFS.disk.set('/doc/CO3', null).set('/doc/CO3/downloads', null).set('/doc/CO3/downloads/7', 'css');
  await addToDownloadQueue([item('7', 71)]);
  await processQueue();
  expect(await failed()).toEqual([]);
  expect(await getDownloaded('7', 71)).toEqual(['<p>7 71</p>', '']);
});
