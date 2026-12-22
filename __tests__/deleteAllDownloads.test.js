import RNFS from 'react-native-fs';
import { deleteAllDownloads } from '../main/downloads/Downloader';

jest.mock('react-native', () => ({ DeviceEventEmitter: { emit: jest.fn() } }));
jest.mock('../main/web/worksScreen/fetchChapter', () => ({ fetchChapter: jest.fn() }));
jest.mock('react-native-fs', () => ({ DocumentDirectoryPath: '/docs', exists: jest.fn(), unlink: jest.fn() }));

afterEach(() => jest.clearAllMocks());

test('has nothing to delete, and no error, before the first download', async () => {
  RNFS.exists.mockResolvedValue(false);
  await expect(deleteAllDownloads()).resolves.toBeUndefined();
  expect(RNFS.unlink).not.toHaveBeenCalled();
});

test('deletes only the downloads folder, and hands back a failure', async () => {
  const failure = new Error('busy');
  RNFS.exists.mockResolvedValue(true);
  RNFS.unlink.mockRejectedValue(failure);
  await expect(deleteAllDownloads()).resolves.toBe(failure);
  expect(RNFS.unlink.mock.calls).toEqual([['/docs/CO3/downloads/']]);
});
