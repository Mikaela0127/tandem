jest.mock('react-native', () => ({ DeviceEventEmitter: { emit: jest.fn() } }));
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

import AsyncStorage from '@react-native-async-storage/async-storage';
import { addToDownloadQueue, getDownloadQueue, isQueued, removeDownload } from '../../main/downloads/DownloadQueue';

const item = (workId, chapterId) => ({ workId, chapterId });

test('a finished download takes only itself off a queue that was replaced meanwhile', async () => {
  await addToDownloadQueue([item('1', 'a'), item('1', 'b')]);
  await removeDownload(item('1', 'a'));
  expect(await getDownloadQueue()).toEqual([item('1', 'b')]);
  // A restored backup brings its own queue while `b` downloads.
  await AsyncStorage.setItem('downloadQueue', JSON.stringify([item('2', 'c')]));
  expect(await isQueued(item('1', 'b'))).toBe(false);
  expect(await isQueued(item('2', 'c'))).toBe(true);
  await removeDownload(item('1', 'b'));
  expect(await getDownloadQueue()).toEqual([item('2', 'c')]);
});
