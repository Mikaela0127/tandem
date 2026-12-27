jest.mock('react-native', () => ({ DeviceEventEmitter: { emit: jest.fn() } }));
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

import AsyncStorage from '@react-native-async-storage/async-storage';
import { DeviceEventEmitter } from 'react-native';
import {
  addFailedDownloads,
  addToDownloadQueue,
  getDownloadQueue,
  isQueued,
  queueWaiting,
  removeDownloads,
  forgetFailedDownloads,
} from '../../main/downloads/DownloadQueue';

const item = (workId, chapterId) => ({ workId, chapterId });

test('a finished download takes only itself off a queue that was replaced meanwhile', async () => {
  await addToDownloadQueue([item('1', 11), item('1', 12)]);
  await removeDownloads([item('1', 11)]);
  expect(await getDownloadQueue()).toEqual([item('1', 12)]);
  // A restored backup brings its own queue while 12 downloads.
  await AsyncStorage.setItem('downloadQueue', JSON.stringify([item('2', 21)]));
  expect(await isQueued(item('1', 12))).toBe(false);
  expect(await isQueued(item('2', 21))).toBe(true);
  await removeDownloads([item('1', 12)]);
  expect(await getDownloadQueue()).toEqual([item('2', 21)]);
});

test('a chapter waits once, however its ids were written', async () => {
  await AsyncStorage.setItem('downloadQueue', JSON.stringify([item(7, 70), item('7?view_adult=true', 71), item(7, '72')]));
  await addToDownloadQueue([item('7', 71), item('7', 72), item('7', 73), item('7', 73)]);
  expect((await getDownloadQueue()).map(({ workId, chapterId }) => `${workId} ${chapterId}`)).toEqual(['7 70', '7 71', '7 72', '7 73']);
  expect(await isQueued(item('7', 72))).toBe(true);
  await removeDownloads([item('7', 70), item('7', 71), item('7', 72)]);
  expect(await getDownloadQueue()).toEqual([item('7', 73)]);
  await AsyncStorage.setItem('failedDownloads', JSON.stringify([item('7', '72')]));
  await forgetFailedDownloads(72);
  expect(await AsyncStorage.getItem('failedDownloads')).toBe('[]');
});

test('changes that are made at the same time are all kept', async () => {
  // A phone takes its time to store.
  const write = AsyncStorage.setItem.getMockImplementation();
  AsyncStorage.setItem.mockImplementation(async (...given) => {
    await new Promise(setImmediate);
    return write(...given);
  });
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
    forgetFailedDownloads(1),
    addFailedDownloads([item('1', 3)], 'gone'),
  ]);
  const failed = JSON.parse(await AsyncStorage.getItem('failedDownloads'));
  expect(failed.map(({ chapterId }) => chapterId).sort()).toEqual([2, 3]);
  AsyncStorage.setItem.mockImplementation(write);
});

test('the open pages are told of each list by its name, once it is stored', async () => {
  for (const how of ['warn', 'error']) jest.spyOn(console, how).mockImplementation(() => {});
  await AsyncStorage.clear();
  DeviceEventEmitter.emit.mockClear();
  AsyncStorage.setItem.mockRejectedValueOnce(new Error('database or disk is full'));
  await addToDownloadQueue(item('7', 70));
  expect(DeviceEventEmitter.emit).not.toHaveBeenCalled();
  // That one failed does not stop the changes after it.
  await addToDownloadQueue(item('7', 71));
  await addFailedDownloads([item('7', 72)], 'gone', false);
  await forgetFailedDownloads(72);
  await removeDownloads([item('7', 71)]);
  expect(DeviceEventEmitter.emit.mock.calls).toEqual([
    ['queue_updated', [item('7', 71)]],
    ['failures_updated', [expect.objectContaining(item('7', 72))]],
    ['failures_updated', []],
    ['queue_updated', []],
  ]);
});

test('failures that a backup brings meanwhile are not taken for those that are queued again', async () => {
  await AsyncStorage.clear();
  const waiting = id => ({ ...item('7', id), waits: true });
  await AsyncStorage.setItem('failedDownloads', JSON.stringify([waiting(71)]));
  const write = AsyncStorage.setItem.getMockImplementation();
  AsyncStorage.setItem.mockImplementationOnce(async (...given) => {
    await write(...given);
    await write('failedDownloads', JSON.stringify([waiting(72)]));
  });
  await queueWaiting();
  expect(JSON.parse(await AsyncStorage.getItem('failedDownloads'))).toEqual([waiting(72)]);
});

test('a list that is none is replaced', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  await AsyncStorage.setItem('downloadQueue', '{"a broken');
  await addToDownloadQueue(item('7', 71));
  expect(await getDownloadQueue()).toEqual([item('7', 71)]);
});

test('a list that cannot be read once is not taken for an empty one', async () => {
  for (const how of ['warn', 'error']) jest.spyOn(console, how).mockImplementation(() => {});
  const list = JSON.stringify([item('1', 11), item('1', 12)]);
  const refuse = () => AsyncStorage.getItem.mockRejectedValueOnce(new Error('Could not allocate CursorWindow'));
  await AsyncStorage.setItem('downloadQueue', list);
  await AsyncStorage.setItem('failedDownloads', list);

  refuse();
  await addToDownloadQueue(item('2', 21));
  refuse();
  await forgetFailedDownloads(11);
  expect(await AsyncStorage.getItem('downloadQueue')).toBe(list);
  expect(await AsyncStorage.getItem('failedDownloads')).toBe(list);
  // Nor is a chapter taken for one that a restored backup has taken off the queue.
  refuse();
  await expect(isQueued(item('1', 11))).rejects.toThrow('CursorWindow');
  // A page that only wants to show the queue goes on without it.
  refuse();
  expect(await getDownloadQueue()).toEqual([]);
});
