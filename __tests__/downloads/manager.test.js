// The waiting downloads: what is done with them, one after the other, and what goes wrong there.
jest.mock('react-native', () => ({
  Platform: { OS: 'android' },
  DeviceEventEmitter: { emit: jest.fn() },
  Dimensions: { get: () => ({ width: 411, height: 914 }) },
  PixelRatio: { getFontScale: () => 1 },
}));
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
// For the test that reads a page.
jest.mock('../../main/web/requestManager', () => ({ __esModule: true, default: jest.fn() }));

import AsyncStorage from '@react-native-async-storage/async-storage';
import { DeviceEventEmitter } from 'react-native';
import i18n from 'i18next';
import RNFS from 'react-native-fs';
import notifee from 'react-native-notify-kit';
import { processQueue } from '../../main/downloads/DownloadManager';
import { deleteAllDownloads, deleteDownloaded, downloadChapter, getDownloaded, isDownloaded, moveDownloaded } from '../../main/downloads/Downloader';
import { addToDownloadQueue, getDownloadQueue, renameDownload } from '../../main/downloads/DownloadQueue';
import { forgetNames, nameOnly } from '../../main/storage/chapterIds';
import { RateLimitedError } from '../../main/web/ao3Pace';
import getUrl from '../../main/web/requestManager';
import { fetchChapter } from '../../main/web/worksScreen/fetchChapter';

const item = (workId, chapterId) => ({ workId, chapterId });
const failed = async () => JSON.parse((await AsyncStorage.getItem('failedDownloads')) ?? '[]');
const answer = status => Object.assign(new Error(`Request failed with status code ${status}`), { response: { status } });
const OFFLINE = new TypeError('Network request failed');

beforeEach(async () => {
  for (const how of ['log', 'warn', 'error']) jest.spyOn(console, how).mockImplementation(() => {});
  jest.spyOn(global, 'setTimeout').mockImplementation(fn => { fn(); });
  await AsyncStorage.clear();
  notifee.displayNotification.mockClear();
  RNFS.disk.clear();
  RNFS.disk.set('/doc', null);
  RNFS.fails = () => {};
  fetchChapter.mockReset();
  fetchChapter.mockImplementation(async (workId, chapterId) => [`<p>${workId} ${chapterId}</p>`, '']);
});
afterEach(() => jest.restoreAllMocks());

test('a start without a network loses no waiting chapter, and the next start downloads them all', async () => {
  const waiting = [71, 72, 73, 74, 75, 76, 77, 78].map(id => item('7', id));
  await addToDownloadQueue(waiting);
  fetchChapter.mockRejectedValue(OFFLINE);
  await processQueue();
  // Not each of them is tried: the rest would fail too.
  expect(fetchChapter).toHaveBeenCalledTimes(5);
  // Nothing goes on, and so it shows: the reader can tap on any of them.
  expect(await getDownloadQueue()).toEqual([]);
  expect(await failed()).toHaveLength(8);

  fetchChapter.mockImplementation(async (workId, chapterId) => [`<p>${workId} ${chapterId}</p>`, '']);
  await processQueue();
  expect(await getDownloadQueue()).toEqual([]);
  expect(await failed()).toEqual([]);
  for (const { workId, chapterId } of waiting) {
    expect(await getDownloaded(workId, chapterId)).toEqual([`<p>${workId} ${chapterId}</p>`, '']);
  }
});

test('the other chapters are downloaded when AO3 fails only once, after a longer wait', async () => {
  await addToDownloadQueue([item('7', 71), item('7', 72), item('7', 73)]);
  fetchChapter.mockRejectedValueOnce(answer(502));
  jest.spyOn(Math, 'random').mockReturnValue(0);
  await processQueue();
  expect(setTimeout.mock.calls.map(([, ms]) => ms)).toEqual([1500, 3000, 1500]);
  expect((await failed()).map(({ chapterId }) => chapterId)).toEqual([71]);
  expect(await getDownloaded('7', 73)).toEqual(['<p>7 73</p>', '']);
  // With whatever is downloaded next.
  await addToDownloadQueue([item('8', 81)]);
  await processQueue();
  expect(await failed()).toEqual([]);
  expect(await getDownloaded('7', 71)).toEqual(['<p>7 71</p>', '']);
});

test('each failure in a row makes the wait twice as long', async () => {
  await addToDownloadQueue([71, 72, 73, 74].map(id => item('7', id)));
  jest.spyOn(Math, 'random').mockReturnValue(0);
  fetchChapter.mockRejectedValue(OFFLINE);
  await processQueue();
  expect(setTimeout.mock.calls.map(([, ms]) => ms)).toEqual([1500, 3000, 6000, 12000]);
});

test('no chapter is on neither list, whenever the app is ended', async () => {
  const all = [71, 72, 73, 74, 75, 76, 77];
  await addToDownloadQueue(all.map(id => item('7', id)));
  fetchChapter.mockRejectedValue(OFFLINE);
  const write = AsyncStorage.setItem.getMockImplementation();
  const lost = [];
  AsyncStorage.setItem.mockImplementation(async (...given) => {
    await write(...given);
    const known = [...(await getDownloadQueue()), ...(await failed())].map(({ chapterId }) => chapterId);
    lost.push(...all.filter(id => !known.includes(id)));
  });
  await processQueue();
  await processQueue();
  AsyncStorage.setItem.mockImplementation(write);
  expect(lost).toEqual([]);
});

test('nothing more is asked for once AO3 wants a pause', async () => {
  await addToDownloadQueue([item('7', 71), item('7', 72), item('7', 73)]);
  fetchChapter.mockRejectedValue(new RateLimitedError(Date.now() + 60_000, 'https://archiveofourown.org/works/7'));
  await processQueue();
  expect(fetchChapter).toHaveBeenCalledTimes(1);
  expect((await failed()).map(({ chapterId, waits }) => [chapterId, waits])).toEqual([[71, true], [72, true], [73, true]]);
});

test('a chapter that AO3 fails again at each start is told once', async () => {
  const told = () => notifee.displayNotification.mock.calls.filter(([{ id }]) => id === 'download_summary').length;
  await addToDownloadQueue([item('7', 71)]);
  fetchChapter.mockRejectedValue(answer(500));
  await processQueue();
  expect(told()).toBe(1);
  await processQueue();
  await processQueue();
  expect(fetchChapter).toHaveBeenCalledTimes(3);
  expect(told()).toBe(1);
  expect(await failed()).toHaveLength(1);
  // That it is gone for good is news.
  fetchChapter.mockRejectedValue(answer(404));
  await processQueue();
  expect(told()).toBe(2);
});

test('chapters that AO3 fails each time do not keep the others from their turn', async () => {
  const broken = [71, 72, 73, 74, 75, 76, 77];
  await addToDownloadQueue([...broken, 81, 82].map(id => item('7', id)));
  fetchChapter.mockImplementation(async (workId, chapterId) => {
    if (broken.includes(chapterId)) throw answer(500);
    return ['<p>text</p>', ''];
  });
  await processQueue();
  await processQueue();
  expect(await isDownloaded('7', 81)).toBe(true);
  expect(await isDownloaded('7', 82)).toBe(true);
  expect((await failed()).map(({ chapterId }) => chapterId).sort()).toEqual(broken);
});

test('chapters that are added while others fail each time are downloaded all the same', async () => {
  const broken = [71, 72, 73, 74, 75, 76, 77, 78];
  await AsyncStorage.setItem('failedDownloads', JSON.stringify(broken.map(id => ({ ...item('7', id), waits: true }))));
  // By the reader or an update: in the middle, and during the fifth failure in a row.
  const added = { 72: 81, 77: 82 };
  fetchChapter.mockImplementation(async (workId, chapterId) => {
    if (!broken.includes(chapterId)) return ['<p>text</p>', ''];
    if (added[chapterId]) await addToDownloadQueue([item('7', added[chapterId])]);
    throw answer(500);
  });
  await processQueue();
  expect(await isDownloaded('7', 81)).toBe(true);
  expect(await isDownloaded('7', 82)).toBe(true);
  expect((await failed()).map(({ chapterId }) => chapterId).sort()).toEqual(broken);
  expect(fetchChapter.mock.calls.filter(([, id]) => id === 78)).toEqual([]);
});

test('nothing that is added meanwhile is asked for once AO3 wants a pause', async () => {
  await AsyncStorage.setItem('failedDownloads', JSON.stringify([{ ...item('7', 71), waits: true }]));
  fetchChapter.mockImplementation(async () => {
    await addToDownloadQueue([item('7', 81)]);
    throw new RateLimitedError(Date.now() + 60_000, 'https://archiveofourown.org/works/7');
  });
  await processQueue();
  expect(fetchChapter).toHaveBeenCalledTimes(1);
  expect((await failed()).map(({ chapterId, waits }) => [chapterId, waits])).toEqual([[71, true], [81, true]]);
});

test('the summary counts a chapter that has failed before as well', async () => {
  jest.spyOn(i18n, 't').mockImplementation((key, values) => `${key} ${JSON.stringify(values ?? '')}`);
  await addToDownloadQueue([item('7', 71), item('7', 72)]);
  fetchChapter.mockRejectedValue(OFFLINE);
  await processQueue();
  fetchChapter.mockImplementation(async (workId, chapterId) => {
    if (chapterId === 71) throw answer(500);
    return ['<p>text</p>', ''];
  });
  await processQueue();
  expect(notifee.displayNotification.mock.lastCall[0]).toMatchObject({
    title: 'notification_downloads_done_errors ""',
    body: 'notification_downloads_result {"done":1,"failed":1}',
  });
});

test('the notifications count the chapters that are done, and all that are on the failed list now', async () => {
  jest.spyOn(i18n, 't').mockImplementation((key, values) => `${key} ${JSON.stringify(values ?? '')}`);
  const shown = id => notifee.displayNotification.mock.calls.map(([told]) => told).filter(told => told.id === id);
  await addToDownloadQueue([71, 72, 73].map(id => item('7', id)));
  await processQueue();
  expect(shown('download_progress').map(({ body, android: { progress } }) => [body, progress.current, progress.max])).toEqual(
    [1, 2, 3].map(n => [`notification_downloading_item {"n":${n},"total":3}`, n - 1, 3]),
  );
  await addToDownloadQueue([81, 82, 83, 84, 85, 86, 87].map(id => item('8', id)));
  fetchChapter.mockRejectedValue(OFFLINE);
  await processQueue();
  expect(await failed()).toHaveLength(7);
  expect(shown('download_summary').at(-1).body).toBe('notification_downloads_result {"done":0,"failed":7}');
});

test.each([
  ['comes', async () => ['<p>text</p>', '']],
  ['fails, and comes under the new one', async () => { throw OFFLINE; }],
])('they count a chapter once that gets another id while it %s', async (_, end) => {
  jest.spyOn(i18n, 't').mockImplementation((key, values) => `${key} ${JSON.stringify(values ?? '')}`);
  await addToDownloadQueue([item('7', -7)]);
  fetchChapter.mockImplementationOnce(async () => {
    nameOnly('7', 71);
    await renameDownload('7', -7, 71);
    return end();
  });
  await processQueue();
  forgetNames();
  expect(await isDownloaded('7', 71)).toBe(true);
  expect(notifee.displayNotification.mock.lastCall[0]).toMatchObject({
    id: 'download_summary',
    title: 'notification_downloads_done ""',
    body: 'notification_downloads_result {"done":1,"failed":0}',
  });
});

test('the queue of a backup that is restored during an outage stays as it is', async () => {
  const restored = [item('2', 21), item('2', 22)];
  await addToDownloadQueue([71, 72, 73, 74, 75, 76].map(id => item('7', id)));
  fetchChapter.mockImplementation(async (workId, chapterId) => {
    if (chapterId !== 75) throw OFFLINE;
    await AsyncStorage.setItem('downloadQueue', JSON.stringify(restored));
    await AsyncStorage.setItem('failedDownloads', '[]');
    fetchChapter.mockResolvedValue(['<p>text</p>', '']);
    throw OFFLINE;
  });
  await processQueue();
  expect(await failed()).toEqual([]);
  expect(await getDownloaded('2', 21)).toEqual(['<p>text</p>', '']);
  expect(await getDownloaded('2', 22)).toEqual(['<p>text</p>', '']);
});

test.each([
  ['refuses it', async () => { throw answer(404); }, 'Request failed with status code 404'],
  // From one that the author has taken away it leads to another page of the work: that has no text for this one.
  ['shows another page for it', async () => null, 'No chapter text for work 7'],
])('a chapter that is gone fails alone, as what it is, when AO3 %s', async (_, end, reason) => {
  await addToDownloadQueue([item('7', 71), item('7', 72)]);
  fetchChapter.mockImplementationOnce(end);
  await processQueue();
  expect(await getDownloadQueue()).toEqual([]);
  expect(await failed()).toEqual([expect.objectContaining({ ...item('7', 71), reason, waits: false })]);
  expect(await getDownloaded('7', 72)).toEqual(['<p>7 72</p>', '']);
  // Nothing would change at the next try, until the reader asks for it.
  await processQueue();
  expect(fetchChapter).toHaveBeenCalledTimes(2);
});

// With status 200, until the reader has signed in to it.
test('behind the page of a Wi-Fi network the chapters wait, as without a network, and come with the next run', async () => {
  const waiting = [71, 72, 73, 74, 75, 76, 77];
  await addToDownloadQueue(waiting.map(id => item('7', id)));
  fetchChapter.mockImplementation(jest.requireActual('../../main/web/worksScreen/fetchChapter').fetchChapter);
  getUrl.mockResolvedValue('<html><body><div id="main"><h1>Welcome</h1><a href="/accept">Go online</a></div></body></html>');
  await processQueue();
  // Each run has an end, and asks no more often than without a network.
  expect(getUrl).toHaveBeenCalledTimes(5);
  expect(await getDownloadQueue()).toEqual([]);
  expect((await failed()).map(({ waits }) => waits)).toEqual(waiting.map(() => true));
  getUrl.mockClear();
  await processQueue();
  expect(getUrl).toHaveBeenCalledTimes(5);
  expect(await failed()).toHaveLength(7);

  getUrl.mockImplementation(async url => `<html><body><a href="/users/login">Log In</a><div id="workskin"><p>${url}</p></div></body></html>`);
  await processQueue();
  expect(await failed()).toEqual([]);
  for (const id of waiting) expect((await getDownloaded('7', id))[0]).toContain(`/works/7/chapters/${id}`);
});

test('chapters that are gone do not stop the others: AO3 has answered', async () => {
  const seven = [71, 72, 73, 74, 75, 76, 77].map(id => item('7', id));
  await addToDownloadQueue(seven);
  fetchChapter.mockImplementation(async (workId, chapterId) => {
    if (chapterId < 76) throw answer(404);
    return ['<p>text</p>', ''];
  });
  await processQueue();
  expect(await isDownloaded('7', 76)).toBe(true);
  expect(await failed()).toHaveLength(5);
  // Those that failed for good stay on their list while the others are tried again.
  await AsyncStorage.setItem('failedDownloads', JSON.stringify([...(await failed()).slice(1), { ...item('9', 91), waits: true }]));
  await processQueue();
  expect((await failed()).map(({ chapterId }) => chapterId).sort()).toEqual([71, 72, 73, 74]);
  expect(await isDownloaded('9', 91)).toBe(true);

  await addToDownloadQueue(seven.map(({ chapterId }) => item('8', chapterId)));
  fetchChapter.mockImplementation(async (workId, chapterId) => {
    if (chapterId < 77) throw answer(chapterId === 75 ? 404 : 502);
    return ['<p>text</p>', ''];
  });
  await processQueue();
  expect(await isDownloaded('8', 77)).toBe(true);
});

test('a chapter that is there already does not make an outage look like less', async () => {
  await downloadChapter('7', 73);
  fetchChapter.mockClear();
  fetchChapter.mockRejectedValue(OFFLINE);
  await addToDownloadQueue([71, 72, 73, 74, 75, 76, 77].map(id => item('7', id)));
  await processQueue();
  expect(fetchChapter).toHaveBeenCalledTimes(5);
});

test('a full phone does not ask AO3 for every chapter', async () => {
  await addToDownloadQueue([71, 72, 73, 74, 75, 76, 77].map(id => item('7', id)));
  RNFS.fails = call => {
    if (call === 'writeFile') throw Object.assign(new Error('ENOSPC'), { code: 'EUNSPECIFIED' });
  };
  await processQueue();
  expect(fetchChapter).toHaveBeenCalledTimes(5);
  expect(await failed()).toHaveLength(7);
});

// Both files count as a download: with the styles first, a text cut off by the end of the app would be one.
test('the text of a chapter is written before its styles', async () => {
  const written = [];
  RNFS.fails = (call, path) => { if (call === 'writeFile') written.push(path.split('/').pop()); };
  await downloadChapter('7', 71);
  expect(written).toEqual(['71.html', '71.css']);
});

test('a chapter that cannot be saved has not been downloaded', async () => {
  await addToDownloadQueue([item('7', 71)]);
  RNFS.fails = call => {
    // React Native gives each error of a native module a code.
    if (call === 'writeFile') throw Object.assign(new Error('write failed: ENOSPC (No space left on device)'), { code: 'EUNSPECIFIED' });
  };
  await processQueue();
  expect(await failed()).toEqual([expect.objectContaining({ ...item('7', 71), reason: expect.stringContaining('ENOSPC') })]);
  // The phone is full, there is nothing wrong with the chapter.
  RNFS.fails = () => {};
  await processQueue();
  expect(await failed()).toEqual([]);
  expect(await isDownloaded('7', 71)).toBe(true);
});

test('a chapter that gets another id during its download has its text under that one', async () => {
  await addToDownloadQueue([item('7', -7), item('7', 72)]);
  fetchChapter.mockImplementationOnce(async () => {
    // As syncChaptersForWork and keepOnlyChapter do it.
    nameOnly('7', 71);
    await renameDownload('7', -7, 71);
    return ['<p>the first page</p>', ''];
  });
  DeviceEventEmitter.emit.mockClear();
  await processQueue();
  expect(await getDownloadQueue()).toEqual([]);
  expect(await failed()).toEqual([]);
  // It is not asked for a second time, and nothing is left under the old id to come back later.
  expect(fetchChapter.mock.calls.map(([, id]) => id)).toEqual([-7, 72]);
  expect([...RNFS.disk.keys()].filter(path => /\.(html|css)$/.test(path)).sort()).toEqual(
    ['71.css', '71.html', '72.css', '72.html'].map(name => `/doc/CO3/downloads/7/${name}`),
  );
  expect(await getDownloaded('7', 71)).toEqual(['<p>the first page</p>', '']);
  // The row of the page has the new id by now.
  expect(DeviceEventEmitter.emit).toHaveBeenCalledWith('download_completed', { chapterId: '71', success: true });
  forgetNames();
});

// Up to 0.1.7 a link stored its work under such an id. Its chapters wait in a restored backup too.
test('a chapter that waits for a work of a link is downloaded for the work itself', async () => {
  const LINK = '7?view_adult=true';
  await AsyncStorage.setItem('downloadQueue', JSON.stringify([item(LINK, 71), item(LINK, 72)]));
  await AsyncStorage.setItem('failedDownloads', JSON.stringify([{ ...item('7#comments', 73), waits: true }]));
  await processQueue();
  for (const id of [71, 72, 73]) expect(await getDownloaded('7', id)).toEqual([`<p>7 ${id}</p>`, '']);
  expect([...RNFS.disk.keys()].filter(path => /[?#]/.test(path) || path === '/doc/CO3/downloads/7.html')).toEqual([]);
  expect(await failed()).toEqual([]);
});

// 0.1.7 wrote a download of the work "7?view_adult=true" to this file, for Android ends the path there.
test('a file that lies where the folder of a work belongs is no obstacle', async () => {
  RNFS.disk.set('/doc/CO3', null).set('/doc/CO3/downloads', null).set('/doc/CO3/downloads/7', 'css');
  await addToDownloadQueue([item('7', 71)]);
  await processQueue();
  expect(await failed()).toEqual([]);
  expect(await getDownloaded('7', 71)).toEqual(['<p>7 71</p>', '']);
});

// Anybody can make a backup, and the ids in its lists become a folder and a file.
test('a waiting download of a backup does not reach the files of the app', async () => {
  const LIBRARY = '../../../databases/library.db';
  const path = `/doc/CO3/downloads/${LIBRARY}`;
  RNFS.disk.set('/doc/CO3', null).set('/doc/CO3/downloads', null).set(path, 'the library');
  await AsyncStorage.setItem('downloadQueue', JSON.stringify([item(LIBRARY, '../../../works/7/chapters/71'), item('7', 72)]));
  await AsyncStorage.setItem('failedDownloads', JSON.stringify([{ ...item(LIBRARY, 71), waits: true }, { ...item('7', '../../8/81'), waits: true }]));
  await processQueue();
  expect(RNFS.disk.get(path)).toBe('the library');
  expect(fetchChapter.mock.calls.map(([workId, chapterId]) => `${workId} ${chapterId}`)).toEqual(['7 72']);
  expect(await getDownloaded('7', 72)).toEqual(['<p>7 72</p>', '']);
  // Its library can have a work of that name as well.
  await expect(downloadChapter(LIBRARY, 71)).rejects.toThrow('Not a chapter');
  expect(RNFS.disk.get(path)).toBe('the library');
});

test('nor do the ids of a restored library, whatever is done with their chapters', async () => {
  const OUTSIDE = '../../databases';
  RNFS.disk.set('/doc/CO3', null).set('/doc/CO3/downloads', null);
  // This disk takes a path as it is written.
  const all = ['html', 'css'].map(type => `/doc/CO3/downloads/${OUTSIDE}/71.${type}`);
  all.forEach(path => RNFS.disk.set(path, 'theirs'));
  expect(await isDownloaded(OUTSIDE, 71)).toBe(false);
  await expect(getDownloaded(OUTSIDE, 71)).rejects.toThrow('Not a chapter');
  await expect(moveDownloaded(OUTSIDE, 71, 72)).rejects.toThrow('Not a chapter');
  await deleteDownloaded(OUTSIDE, 71);
  expect(all.map(path => RNFS.disk.get(path))).toEqual(all.map(() => 'theirs'));
  expect(await isDownloaded('7_3', -7)).toBe(false);
});

// The wait takes seconds, and far longer after a failure.
describe('while a chapter waits for its request', () => {
  const meanwhile = change => setTimeout.mockImplementationOnce(fn => { change().then(fn); });

  test.each([
    ['one', () => deleteDownloaded('7', 71), [72]],
    ['all', () => deleteAllDownloads(), []],
  ])('it is not downloaded any more when the reader deletes %s', async (_, remove, asked) => {
    await addToDownloadQueue([item('7', 71), item('7', 72)]);
    meanwhile(remove);
    DeviceEventEmitter.emit.mockClear();
    await processQueue();
    expect(fetchChapter.mock.calls.map(([, id]) => id)).toEqual(asked);
    expect(await isDownloaded('7', 71)).toBe(false);
    expect(await getDownloadQueue()).toEqual([]);
    expect(DeviceEventEmitter.emit).not.toHaveBeenCalledWith('download_completed', expect.objectContaining({ chapterId: '71' }));
  });

  test('it is downloaded under another id that it gets', async () => {
    await addToDownloadQueue([item('7', -7), item('7', 72)]);
    meanwhile(async () => {
      nameOnly('7', 71);
      await renameDownload('7', -7, 71);
    });
    await processQueue();
    expect(fetchChapter.mock.calls.map(([, id]) => id)).toEqual([71, 72]);
    expect(await isDownloaded('7', 71)).toBe(true);
    expect([await getDownloadQueue(), await failed()]).toEqual([[], []]);
    forgetNames();
  });
});

describe('what the reader has deleted does not come back with the next start', () => {
  const nextStart = async () => {
    fetchChapter.mockReset();
    fetchChapter.mockImplementation(async (workId, chapterId) => [`<p>${workId} ${chapterId}</p>`, '']);
    await processQueue();
    return fetchChapter.mock.calls.map(([workId, chapterId]) => `${workId} ${chapterId}`);
  };

  test('a chapter that had failed before it was downloaded', async () => {
    await addToDownloadQueue([item('7', 71), item('8', 81)]);
    fetchChapter.mockRejectedValue(OFFLINE);
    await processQueue();
    // As the translation of the whole work does it.
    fetchChapter.mockImplementation(async () => ['<p>7 71</p>', '']);
    await downloadChapter('7', 71);
    await deleteDownloaded('7', 71);
    expect(await nextStart()).toEqual(['8 81']);
    expect(await isDownloaded('7', 71)).toBe(false);
  });

  test('all downloads, on a phone that had no room for the rest', async () => {
    await downloadChapter('7', 71);
    await addToDownloadQueue([item('7', 72), item('7', 73)]);
    RNFS.fails = call => {
      if (call === 'writeFile') throw Object.assign(new Error('ENOSPC'), { code: 'EUNSPECIFIED' });
    };
    await processQueue();
    RNFS.fails = () => {};
    expect(await deleteAllDownloads()).toBeUndefined();
    expect(await nextStart()).toEqual([]);
    // Nothing had been downloaded at all.
    await addToDownloadQueue([item('7', 72)]);
    fetchChapter.mockRejectedValue(OFFLINE);
    await processQueue();
    expect(await deleteAllDownloads()).toBeUndefined();
    expect(await nextStart()).toEqual([]);
  });

  // The next start has put them on the queue again, and one before them takes long.
  test.each([
    ['one', () => deleteDownloaded('7', 71), ['8 81', '7 72']],
    ['all', () => deleteAllDownloads(), ['8 81']],
  ])('%s that has failed and waits on the queue again', async (_, remove, asked) => {
    await AsyncStorage.setItem('failedDownloads', JSON.stringify([71, 72].map(id => ({ ...item('7', id), waits: true }))));
    await downloadChapter('7', 71);
    await addToDownloadQueue([item('8', 81)]);
    fetchChapter.mockReset();
    fetchChapter.mockImplementation(async (workId, chapterId) => {
      if (chapterId === 81) await remove();
      return [`<p>${workId} ${chapterId}</p>`, ''];
    });
    await processQueue();
    expect(fetchChapter.mock.calls.map(([workId, chapterId]) => `${workId} ${chapterId}`)).toEqual(asked);
    expect(await isDownloaded('7', 71)).toBe(false);
    expect([await getDownloadQueue(), await failed()]).toEqual([[], []]);
  });

  test('the last one while it fails, which is no news then', async () => {
    await addToDownloadQueue([item('7', 71)]);
    fetchChapter.mockImplementation(async () => {
      await deleteAllDownloads();
      throw OFFLINE;
    });
    await processQueue();
    expect(notifee.displayNotification.mock.calls.filter(([{ id }]) => id === 'download_summary')).toEqual([]);
    expect(await nextStart()).toEqual([]);
  });

  // In the middle of it the folder would be gone, and the chapter would count as one that has failed.
  test('all, while a text is being saved', async () => {
    for (let wait = 0; wait < 20; wait++) {
      await downloadChapter('7', 71);
      const saved = downloadChapter('7', 72);
      for (let i = 0; i < wait; i++) await null;
      const deleted = deleteAllDownloads();
      await saved;
      expect(await deleted).toBeUndefined();
      await deleteAllDownloads();
    }
  });

  test('a list that cannot be written does not make a deleted chapter one that is still there', async () => {
    await downloadChapter('7', 71);
    await AsyncStorage.setItem('failedDownloads', JSON.stringify([{ ...item('7', 71), waits: true }]));
    AsyncStorage.setItem.mockRejectedValueOnce(new Error('disk'));
    DeviceEventEmitter.emit.mockClear();
    await deleteDownloaded('7', 71);
    expect(DeviceEventEmitter.emit.mock.calls).toEqual([['chapter_deleted', { chapterId: '71', success: true }]]);
  });
});

test.each(['setItem', 'getItem'])('a list that fails once at the start does not keep a chapter from being downloaded (%s)', async call => {
  await AsyncStorage.setItem('failedDownloads', JSON.stringify([{ ...item('7', 71), waits: true }]));
  await addToDownloadQueue([item('8', 81)]);
  const works = AsyncStorage[call].getMockImplementation();
  AsyncStorage[call].mockImplementation((key, value) => {
    if (key !== 'failedDownloads') return works(key, value);
    AsyncStorage[call].mockImplementation(works);
    return Promise.reject(new Error('disk'));
  });
  await processQueue();
  expect(await isDownloaded('8', 81)).toBe(true);
});

describe('when the lists cannot be written, as on a full phone', () => {
  const full = () => Promise.reject(Object.assign(new Error('database or disk is full (code 13 SQLITE_FULL)'), { code: 'EUNSPECIFIED' }));
  const { exists } = RNFS;
  let write;
  beforeEach(() => {
    write = AsyncStorage.setItem.getMockImplementation();
    // A run without an end would leave the test without one as well.
    let looks = 0;
    RNFS.exists = path => (++looks > 60 ? new Promise(() => {}) : exists(path));
  });
  afterEach(() => {
    AsyncStorage.setItem.mockImplementation(write);
    RNFS.exists = exists;
  });

  test('the downloads end, and go on with the next tap once there is room', async () => {
    await addToDownloadQueue([item('7', 71), item('7', 72)]);
    AsyncStorage.setItem.mockImplementation(full);
    RNFS.fails = call => {
      if (call === 'writeFile') throw Object.assign(new Error('ENOSPC'), { code: 'EUNSPECIFIED' });
    };
    await processQueue();
    expect(fetchChapter).toHaveBeenCalledTimes(1);
    // The reader hears of it.
    expect(notifee.displayNotification).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'download_summary' }));
    AsyncStorage.setItem.mockImplementation(write);
    RNFS.fails = () => {};
    await addToDownloadQueue([item('8', 81)]);
    await processQueue();
    for (const [work, id] of [['7', 71], ['7', 72], ['8', 81]]) expect([id, await isDownloaded(work, id)]).toEqual([id, true]);
  });

  test('a chapter that came in is not looked at again and again', async () => {
    await addToDownloadQueue([item('7', 71), item('7', 72)]);
    AsyncStorage.setItem.mockImplementation(full);
    await processQueue();
    expect(fetchChapter).toHaveBeenCalledTimes(1);
    expect(await getDownloaded('7', 71)).toEqual(['<p>7 71</p>', '']);
    expect((await getDownloadQueue()).map(({ chapterId }) => chapterId)).toEqual([71, 72]);
  });

  // The list of the failures gets longer, the one of the waiting shorter.
  test('a chapter that failed stays on the one list if there is no room for the other', async () => {
    await addToDownloadQueue([item('7', 71), item('7', 72)]);
    AsyncStorage.setItem.mockImplementation((key, value) => (key === 'failedDownloads' ? full() : write(key, value)));
    fetchChapter.mockRejectedValue(OFFLINE);
    await processQueue();
    expect((await getDownloadQueue()).map(({ chapterId }) => chapterId)).toEqual([71, 72]);
  });

  test('a chapter that waits stays on the other list if there is no room for it on this one', async () => {
    const waiting = [{ ...item('7', 71), waits: 1 }];
    await AsyncStorage.setItem('failedDownloads', JSON.stringify(waiting));
    AsyncStorage.setItem.mockImplementation((key, value) => (key === 'downloadQueue' ? full() : write(key, value)));
    await processQueue();
    expect(JSON.parse(await AsyncStorage.getItem('failedDownloads'))).toEqual(waiting);
  });
});

test('a chapter whose styles had no room on the phone is downloaded again as a whole', async () => {
  await addToDownloadQueue([item('7', 71)]);
  fetchChapter.mockImplementation(async () => ['<p>text</p>', '.sms { color: red }']);
  // Android leaves what had room.
  RNFS.fails = (call, path) => {
    if (call !== 'writeFile' || !path.endsWith('.css')) return;
    RNFS.disk.set(path, '.sms {');
    throw Object.assign(new Error('ENOSPC'), { code: 'EUNSPECIFIED' });
  };
  await processQueue();
  RNFS.fails = () => {};
  expect(await isDownloaded('7', 71)).toBe(false);
  await processQueue();
  expect(await getDownloaded('7', 71)).toEqual(['<p>text</p>', '.sms { color: red }']);
});
