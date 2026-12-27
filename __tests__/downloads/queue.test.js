jest.mock('react-native', () => ({ DeviceEventEmitter: { emit: jest.fn() } }));
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  addFailedDownloads,
  addToDownloadQueue,
  getDownloadQueue,
  isQueued,
  removeDownloads,
  removeFailedDownload,
} from '../../main/downloads/DownloadQueue';

const item = (workId, chapterId) => ({ workId, chapterId });

test('a finished download takes only itself off a queue that was replaced meanwhile', async () => {
  await addToDownloadQueue([item('1', 'a'), item('1', 'b')]);
  await removeDownloads([item('1', 'a')]);
  expect(await getDownloadQueue()).toEqual([item('1', 'b')]);
  // A restored backup brings its own queue while `b` downloads.
  await AsyncStorage.setItem('downloadQueue', JSON.stringify([item('2', 'c')]));
  expect(await isQueued(item('1', 'b'))).toBe(false);
  expect(await isQueued(item('2', 'c'))).toBe(true);
  await removeDownloads([item('1', 'b')]);
  expect(await getDownloadQueue()).toEqual([item('2', 'c')]);
});

test('changes that are made at the same time are all kept', async () => {
  await AsyncStorage.setItem('downloadQueue', JSON.stringify([item('1', 1), item('1', 2)]));
  await Promise.all([
    addToDownloadQueue(item('2', 21)),
    removeDownloads([item('1', 1)]),
    addToDownloadQueue([item('2', 22), item('2', 21)]),
    removeDownloads([item('1', 2)]),
  ]);
  expect(await getDownloadQueue()).toEqual([item('2', 21), item('2', 22)]);

  // One failed chapter is tried again while others fail.
  await addFailedDownloads([item('1', 1)], 'gone');
  await Promise.all([
    addFailedDownloads([item('1', 2)], 'gone'),
    removeFailedDownload(1),
    addFailedDownloads([item('1', 3)], 'gone'),
  ]);
  const failed = JSON.parse(await AsyncStorage.getItem('failedDownloads'));
  expect(failed.map(({ chapterId }) => chapterId).sort()).toEqual([2, 3]);
});
