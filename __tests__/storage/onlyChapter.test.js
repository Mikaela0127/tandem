// A work of one chapter gets a second: its first chapter has an id of its own then, and what was read,
// translated and downloaded before goes with it. Runs on real SQLite.
import { phoneDb } from '../helpers/phoneDb';

const mockFiles = new Map();
let mockSettings = {};
let mockLibrary;
let mockTranslations;
jest.mock('react-native-sqlite-storage', () => ({
  __esModule: true,
  default: {
    enablePromise: () => {},
    openDatabase: async ({ name }) => (name === 'translations.db' ? mockTranslations : mockLibrary),
  },
}));
jest.mock('react-native', () => ({ Platform: { OS: 'ios' }, DeviceEventEmitter: { emit: jest.fn() } }));
jest.mock('react-native-fs', () => ({
  DocumentDirectoryPath: '/doc',
  exists: async file => mockFiles.has(file) || file.endsWith('library.db'),
  moveFile: async (from, to) => {
    if (mockFiles.has(to)) throw new Error(`${to} already exists`);
    mockFiles.set(to, mockFiles.get(from));
    mockFiles.delete(from);
  },
  unlink: async file => { mockFiles.delete(file); },
}));
jest.mock('../../main/downloads/DownloadManager', () => ({ processQueue: jest.fn() }));
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('../../main/storage/dbPath', () => ({ databasePath: name => `/db/${name}` }));
jest.mock('../../main/storage/Credentials', () => ({ getUsername: async () => null }));
jest.mock('../../main/storage/jsonSettings', () => ({ getJsonSettings: async () => mockSettings }));
jest.mock('../../main/web/download/exportWork', () => ({ rememberDownloadLinks: jest.fn() }));
jest.mock('../../main/web/requestManager', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('../../main/web/worksScreen/fetchChapter', () => ({ fetchChapter: jest.fn() }));

const { DeviceEventEmitter } = require('react-native');
const AsyncStorage = require('@react-native-async-storage/async-storage');
const { deleteDownloaded, isDownloaded, moveDownloaded } = require('../../main/downloads/Downloader');
const { database } = require('../../main/storage/DatabaseManager');
const { ChapterDAO } = require('../../main/storage/dao/ChapterDAO');
const { ProgressDAO, onChapterOpened, onProgressSaved } = require('../../main/storage/dao/ProgressDAO');
const { WorkDAO } = require('../../main/storage/dao/WorkDAO');
const { keepOnlyChapters } = require('../../main/storage/onlyChapter');
const { forgetNames, idNow, nameOnly } = require('../../main/storage/chapterIds');
const { chapterKey, lookupChapter, writeTranslations } = require('../../main/translation/cache');
const { translationCache } = require('../../main/translation/cacheDb');
const { loadStopped, setStopped, stopName } = require('../../main/translation/stoppedChapters');
const { default: getUrl } = require('../../main/web/requestManager');
const { startJob, getJob } = require('../../main/translation/wholeWork/jobStore');
const { fetchWorkFromWorkID } = require('../../main/web/worksScreen/fetchWork');

const page = ids => `<html><body>
${ids.length > 1 ? `<select id="selected_id">${ids.map((id, i) => `<option value="${id}">${i + 1}. Part ${i + 1}</option>`).join('')}</select>` : ''}
<dl class="work meta group"><dt class="stats">Stats:</dt><dd class="stats"><dl class="stats">
<dt class="chapters">Chapters:</dt><dd class="chapters">${ids.length}/?</dd></dl></dd></dl>
<div id="workskin"><h2 class="title heading">A Title</h2></div></body></html>`;
// Names the chapter also if there is only one.
const index = ids => `<html><body><ol class="chapter index group">${ids
  .map((id, i) => `<li><a href="/works/7/chapters/${id}">${i + 1}. Part ${i + 1}</a> <span class="datetime">(2026-01-02)</span></li>`)
  .join('')}</ol></body></html>`;

let daos;
// Opened once, like the app does.
const translations = phoneDb();
mockTranslations = translations;
const read = (ids, downloadOnUpdate = false) => {
  getUrl.mockImplementation(async url => (url.includes('/navigate') ? index(ids) : page(ids)));
  return fetchWorkFromWorkID('7', daos.work, daos.chapter, true, downloadOnUpdate);
};
const full = () =>
  mockLibrary.raw.exec("CREATE TRIGGER full BEFORE INSERT ON chapters BEGIN SELECT RAISE(ABORT, 'disk full'); END");
const stored = async () => (await daos.chapter.getChaptersForWork('7')).map(({ id }) => id);
const places = async () => (await daos.progress.getProgressList('7')).map(({ chapterID, progress }) => [chapterID, progress]);
const translated = async id =>
  translations.raw.prepare('SELECT translation FROM translation_segment WHERE chapter_id = ?').all(id).map(row => row.translation);
const translate = (id, hash, translation, created_at) =>
  translations.raw
    .prepare(
      `INSERT INTO translation_segment (${TRANSLATION.join(', ')}) VALUES (${TRANSLATION.map(() => '?').join(', ')})`,
    )
    .run(...TRANSLATION.map(name => ({ work_id: 7, chapter_id: id, source_hash: hash, target_lang: 'zh-Hans', translation, created_at })[name] ?? 0));
let TRANSLATION;

beforeEach(async () => {
  for (const how of ['log', 'warn', 'error']) jest.spyOn(console, how).mockImplementation(() => {});
  await database.close();
  forgetNames();
  mockLibrary = phoneDb();
  mockFiles.clear();
  mockSettings = {};
  await AsyncStorage.clear();
  getUrl.mockReset();
  const db = await database.open();
  daos = { work: new WorkDAO(db), chapter: new ChapterDAO(db), progress: new ProgressDAO(db) };
  await translationCache();
  translations.raw.exec('DELETE FROM translation_segment');
  TRANSLATION = translations.raw.prepare('PRAGMA table_info(translation_segment)').all().map(({ name }) => name);
});
afterEach(() => jest.restoreAllMocks());

const FILES = ['html', 'css'];
const files = id => FILES.map(type => mockFiles.get(`/doc/CO3/downloads/7/${id}.${type}`));

test('its place, its translation and its downloaded text stay', async () => {
  const { chapters: [only] } = await read([71]);
  expect(only.id).toBe(-7);
  await daos.progress.set('7', only.id, 0.6, { seg: 4, offset: 0.5 });
  await daos.progress.setLastRead('7', only.id);
  translate(only.id, 'h1', 'Tea');
  FILES.forEach(type => mockFiles.set(`/doc/CO3/downloads/7/-7.${type}`, type));
  await setStopped(stopName('7', only.id, 'zh-Hans'), true, true);

  await read([71, 72]);
  expect((await daos.chapter.getChaptersForWork('7')).map(({ id }) => id)).toEqual([71, 72]);
  expect(await daos.progress.getPosition('7', 71)).toEqual({ progress: 0.6, anchor: { seg: 4, offset: 0.5 } });
  expect(await daos.progress.getReadOrder('7')).toEqual([71]);
  expect((await daos.progress.readingIn(['7'])).get('7')).toMatchObject({ index: 0, progress: 0.6, started: true });
  expect(await translated(71)).toEqual(['Tea']);
  expect(await translated(-7)).toEqual([]);
  expect(await loadStopped()).toEqual(['7:71:zh-Hans']);
  expect(files(71)).toEqual(FILES);
  expect(files(-7)).toEqual([undefined, undefined]);
  // A reader that has it open does not have to ask AO3 for it.
  expect(await isDownloaded('7', only.id)).toBe(true);
  // An open page of the work still has the old id.
  expect(DeviceEventEmitter.emit).toHaveBeenCalledWith('chapters_named', { workId: '7' });
  // Read again nothing moves any more.
  await read([71, 72, 73]);
  expect(await daos.progress.getReadOrder('7')).toEqual([71]);
});

test('what an older version left behind comes back, but not over what was read and translated since', async () => {
  await read([71, 72]);
  mockLibrary.raw.exec("INSERT INTO progress_entries (workId, chapterID, progress) VALUES ('7', -7, 0.6), ('7', 71, 0.2)");
  translate(-7, 'h1', 'old');
  translate(-7, 'h2', 'only there');
  translate(71, 'h1', 'new');
  await read([71, 72]);
  expect(await places()).toEqual([[71, 0.2]]);
  expect((await translated(71)).sort()).toEqual(['new', 'only there']);
});

// What stayed under the old one would go to the next chapter once the author takes this one away, and
// until then stand over a translation that the reader has chosen in another chapter.
test('of two translations of a paragraph the later one stays, and none under the old id', async () => {
  await read([71, 72]);
  translate(-7, 'h1', 'older', 1);
  translate(71, 'h1', 'later 1', 2);
  translate(-7, 'h2', 'later 2', 2);
  translate(71, 'h2', 'older', 1);
  translate(72, 'h2', 'in the next chapter', 1);
  await read([71, 72]);
  expect((await translated(71)).sort()).toEqual(['later 1', 'later 2']);
  expect(await translated(-7)).toEqual([]);
  expect((await lookupChapter(translations, chapterKey('7', 72, 'zh-Hans'))).get('h2').translation).toBe('in the next chapter');
});

describe('a reader that stays open while the second chapter comes', () => {
  test('goes on in the chapter under its new id', async () => {
    const told = [];
    const quiet = [onProgressSaved(save => told.push(save.chapterID)), onChapterOpened(opened => told.push(opened.chapterID))];
    await read([71]);
    // Saved at every moment while the chapters are being stored.
    let storing = true;
    const work = read([71, 72]).finally(() => { storing = false; });
    const saves = [];
    while (storing) {
      saves.push(daos.progress.set('7', -7, saves.length / 1000));
      await null;
    }
    await Promise.all([work, ...saves]);
    expect(await places()).toEqual([[71, (saves.length - 1) / 1000]]);
    expect(await daos.progress.getPosition('7', -7)).toMatchObject({ progress: (saves.length - 1) / 1000 });
    await daos.progress.set('7', -7, 0.9);
    await daos.progress.setLastRead('7', -7);
    expect(await places()).toEqual([[71, 0.9]]);
    expect(await daos.progress.getReadOrder('7')).toEqual([71]);
    // The work's page under the reader lists the new one only.
    expect(told.slice(-2)).toEqual([71, 71]);
    // The author takes that chapter away: the reader's place is not one in the next.
    await read([72, 73]);
    await daos.progress.set('7', -7, 1);
    await read([72, 73]);
    expect(await daos.progress.get('7', 72)).toBe(0);
    quiet.forEach(stop => stop());
  });

  test('has its translations in one place', async () => {
    const segment = (segIndex, hash) => ({ segIndex, hash, translation: hash });
    const meta = { providerId: 'p', model: 'm', promptVersion: 1, now: 1 };
    // A translation under way has the key it began with.
    const key = chapterKey('7', -7, 'zh-Hans');
    await read([71]);
    await writeTranslations(translations, key, [segment(0, 'before-1')], meta);
    await read([71, 72]);
    await writeTranslations(translations, key, [segment(1, 'after-1')], meta);
    expect(await translated(71)).toEqual(['before-1', 'after-1']);
    expect([...(await lookupChapter(translations, key)).keys()]).toEqual(['before-1', 'after-1']);
    // Translated again, and paid for.
    await writeTranslations(translations, key, [{ ...segment(0, 'before-1'), translation: 'again' }], { ...meta, now: 5, replaceOlderThan: 4 });
    expect((await lookupChapter(translations, key)).get('before-1').translation).toBe('again');
  });

  test('goes on as before when the chapters cannot be stored', async () => {
    await read([71]);
    await daos.progress.set('7', -7, 0.2);
    full();
    expect(await read([71, 72])).toBeNull();
    expect(await daos.progress.getPosition('7', -7)).toMatchObject({ progress: 0.2 });
    await daos.progress.set('7', -7, 0.3);
    expect(await places()).toEqual([[-7, 0.3]]);
  });

  test('keeps the new id when a later refresh cannot be stored', async () => {
    await read([71]);
    await read([71, 72]);
    full();
    expect(await read([71, 72, 73])).toBeNull();
    await daos.progress.set('7', -7, 0.9);
    expect(await places()).toEqual([[71, 0.9]]);
  });

  // The library update and the reader ask for the work at the same moment.
  test.each(['fails', 'still has one chapter'])('goes on in the chapter when the other of two refreshes %s', async how => {
    await read([71]);
    await daos.progress.set('7', -7, 0.2);
    let failures = how === 'fails' ? 1 : 0;
    const { transaction } = mockLibrary;
    mockLibrary.transaction = async run => {
      if (failures-- > 0) throw new Error('disk full');
      return transaction(run);
    };
    let asked = 0;
    getUrl.mockImplementation(async () => page(asked++ || how === 'fails' ? [71, 72] : [71]));
    await Promise.all([1, 2].map(() => fetchWorkFromWorkID('7', daos.work, daos.chapter, true)));
    expect(await stored()).toEqual([71, 72]);
    await daos.progress.set('7', -7, 0.9);
    expect(await places()).toEqual([[71, 0.9]]);
  });

  test('goes on in the chapter whichever of three refreshes can be stored', async () => {
    const two = [71, 72].map((id, i) => ({ id, workId: '7', number: i + 1, name: '', date: 1 }));
    const { transaction } = mockLibrary;
    const wait = async n => { for (let i = 0; i < n; i++) await null; };
    for (let good = 0; good < 3; good++) {
      for (let second = 0; second < 16; second++) {
        for (let third = 0; third < 16; third++) {
          mockLibrary.transaction = transaction;
          forgetNames();
          mockLibrary.raw.exec('DELETE FROM chapters');
          await daos.chapter.syncChaptersForWork('7', [{ id: -7, workId: '7', number: 1, name: '', date: 1 }]);
          // One after the other, as in the plugin.
          let count = 0;
          let last = Promise.resolve();
          mockLibrary.transaction = run => {
            const mine = count++;
            last = last.catch(() => {}).then(async () => {
              await wait(4);
              if (mine !== good) throw new Error('disk full');
              return transaction(run);
            });
            return last;
          };
          await Promise.allSettled([0, second, third].map(later => wait(later).then(() => daos.chapter.syncChaptersForWork('7', two))));
          expect([good, second, third, idNow(-7)]).toEqual([good, second, third, 71]);
        }
      }
    }
    mockLibrary.transaction = transaction;
  });

  // The older answer is stored in the same moment, before the chapters have changed.
  test('goes on in the chapter while an answer from before is stored as well', async () => {
    const two = [71, 72].map((id, i) => ({ id, workId: '7', number: i + 1, name: '', date: 1 }));
    const one = [{ id: -7, workId: '7', number: 1, name: '', date: 1 }];
    await daos.chapter.syncChaptersForWork('7', one);
    const { transaction } = mockLibrary;
    let goOn;
    mockLibrary.transaction = async run => {
      await new Promise(resolve => { goOn = resolve; });
      return transaction(run);
    };
    const longer = daos.chapter.syncChaptersForWork('7', two);
    while (!goOn) await null;
    mockLibrary.transaction = transaction;
    await daos.chapter.syncChaptersForWork('7', one);
    expect(idNow(-7)).toBe(71);
    goOn();
    await longer;
    expect([idNow(-7), await stored()]).toEqual([71, [71, 72]]);
  });

  // Its cache was cleared meanwhile, so the work is stored as if it were new.
  test('is one of the only chapter when the work has one again', async () => {
    await read([71]);
    await read([71, 72]);
    mockLibrary.raw.exec('DELETE FROM chapters; DELETE FROM works');
    await read([71]);
    await daos.progress.set('7', -7, 0.4);
    expect(await stored()).toEqual([-7]);
    expect(await places()).toEqual([[-7, 0.4]]);
  });

  test('is not taken for one of a library that is restored afterwards', async () => {
    await read([71]);
    translate(-7, 'h1', 'Tea');
    await read([71, 72]);
    // Android's restart keeps this JS runtime. The work has one chapter in that library.
    database.libraryReplaced();
    await database.close();
    mockLibrary = phoneDb();
    daos.progress = new ProgressDAO(await database.open());
    await daos.progress.set('7', -7, 0.3);
    expect(await places()).toEqual([[-7, 0.3]]);
    // The translations are no part of a backup: they stay.
    expect([...(await lookupChapter(translations, chapterKey('7', -7, 'zh-Hans'))).keys()]).toEqual(['h1']);
  });
});

describe('what waits for its download', () => {
  const item = (chapterId, more = {}) => ({ workId: '7', chapterId, ...more });
  const other = { workId: '8', chapterId: 81 };
  const list = async key => JSON.parse(await AsyncStorage.getItem(key));

  test('waits under the new id', async () => {
    await read([71]);
    await AsyncStorage.setItem('downloadQueue', JSON.stringify([item(-7), other]));
    await AsyncStorage.setItem('failedDownloads', JSON.stringify([other, item(-7, { waits: true })]));
    await read([71, 72]);
    expect(await list('downloadQueue')).toEqual([item(71), other]);
    expect(await list('failedDownloads')).toEqual([other, item(71, { waits: true })]);
  });

  // A download that starts in between would ask AO3 for a text that is there.
  test('has the new id only when the text has it', async () => {
    await read([71]);
    FILES.forEach(type => mockFiles.set(`/doc/CO3/downloads/7/-7.${type}`, type));
    await AsyncStorage.setItem('downloadQueue', JSON.stringify([item(-7)]));
    const write = AsyncStorage.setItem.getMockImplementation();
    const seen = [];
    AsyncStorage.setItem.mockImplementation((key, value) => {
      if (value.includes('71')) seen.push(files(71));
      return write(key, value);
    });
    await read([71, 72]);
    AsyncStorage.setItem.mockImplementation(write);
    expect(seen).toEqual([FILES]);
  });

  test('is not downloaded twice when new chapters are downloaded as well', async () => {
    mockSettings = { downloadOnUpdate: true };
    await read([71]);
    await AsyncStorage.setItem('downloadQueue', JSON.stringify([item(-7)]));
    await read([71, 72], true);
    expect(await list('downloadQueue')).toEqual([item(71), item(72)]);
  });
});

test('the first chapter is no new one to download when the second comes', async () => {
  mockSettings = { downloadOnUpdate: true };
  await read([71]);
  await read([71, 72], true);
  expect(JSON.parse(await AsyncStorage.getItem('downloadQueue'))).toEqual([{ workId: '7', chapterId: 72 }]);
});

test('what an app that was ended in the middle left behind comes with the next opening of the work', async () => {
  await read([71]);
  await daos.chapter.syncChaptersForWork('7', [71, 72].map((id, i) => ({ id, workId: '7', number: i + 1, name: '', date: 1 })));
  translate(-7, 'h1', 'Tea');
  FILES.forEach(type => mockFiles.set(`/doc/CO3/downloads/7/-7.${type}`, type));
  await AsyncStorage.setItem('downloadQueue', JSON.stringify([{ workId: '7', chapterId: -7 }]));
  // The reader, opened before that, does not pay for it again.
  expect([...(await lookupChapter(translations, chapterKey('7', 71, 'zh-Hans'))).keys()]).toEqual(['h1']);
  getUrl.mockReset();
  await fetchWorkFromWorkID('7', daos.work, daos.chapter);
  expect(getUrl).not.toHaveBeenCalled();
  expect(await translated(71)).toEqual(['Tea']);
  expect(files(71)).toEqual(FILES);
  expect(JSON.parse(await AsyncStorage.getItem('downloadQueue'))).toEqual([{ workId: '7', chapterId: 71 }]);
});

test('what it left behind is not taken for that of another chapter when the author has taken the first one away since', async () => {
  await read([71]);
  await daos.chapter.syncChaptersForWork('7', [71, 72].map((id, i) => ({ id, workId: '7', number: i + 1, name: '', date: 1 })));
  translate(-7, 'h1', 'Tea');
  FILES.forEach(type => mockFiles.set(`/doc/CO3/downloads/7/-7.${type}`, type));
  await AsyncStorage.setItem('downloadQueue', JSON.stringify([{ workId: '7', chapterId: -7 }]));
  await read([72, 73]);
  expect(files(72)).toEqual([undefined, undefined]);
  expect(await translated(72)).toEqual([]);
  expect(JSON.parse(await AsyncStorage.getItem('downloadQueue'))).toEqual([{ workId: '7', chapterId: 71 }]);
});

test('a text that the chapter has under its new id too is gone when the reader deletes it', async () => {
  FILES.forEach(type => mockFiles.set(`/doc/CO3/downloads/7/-7.${type}`, 'old'));
  FILES.forEach(type => mockFiles.set(`/doc/CO3/downloads/7/71.${type}`, type));
  await read([71, 72]);
  expect(files(71)).toEqual(FILES);
  await deleteDownloaded('7', 71);
  await read([71, 72]);
  expect(files(71)).toEqual([undefined, undefined]);
});

test('the page of updates names the chapter by its new id', async () => {
  await read([71]);
  mockLibrary.raw.exec("INSERT INTO updates (workId, chapterNumber, chapterID, date) VALUES ('7', 1, -7, 1), ('7', 2, 72, 1)");
  await read([71, 72]);
  expect(mockLibrary.raw.prepare('SELECT chapterID FROM updates ORDER BY id').all().map(row => row.chapterID)).toEqual([71, 72]);
});

test('a chapter put before the only one does not get what belongs to that', async () => {
  await read([71]);
  await daos.progress.set('7', -7, 1);
  translate(-7, 'h1', 'Tea');
  FILES.forEach(type => mockFiles.set(`/doc/CO3/downloads/7/-7.${type}`, type));
  await read([99, 71]);
  expect(await daos.progress.get('7', 71)).toBe(1);
  expect(await daos.progress.get('7', 99)).toBe(0);
  expect(await translated(71)).toEqual(['Tea']);
  expect(files(71)).toEqual(FILES);
  expect(files(99)).toEqual([undefined, undefined]);
});

test('the only chapter keeps its own id when the dates of the chapters are switched off', async () => {
  mockSettings = { showChapterDate: true };
  expect((await read([71])).chapters.map(({ id }) => id)).toEqual([71]);
  await daos.progress.set('7', 71, 0.6);
  await daos.progress.setLastRead('7', 71);
  mockSettings = {};
  await read([71]);
  expect(await stored()).toEqual([71]);
  expect((await daos.progress.readingIn(['7'])).get('7')).toMatchObject({ index: 0, progress: 0.6, started: true });
  // The author has put another chapter in its place: nothing of the old one belongs to that.
  await read([73]);
  expect(await stored()).toEqual([73]);
  expect(await daos.progress.get('7', 73)).toBe(0);
});

// The dates are switched off while a refresh with them is under way, or the second chapter comes.
test.each([[[71]], [[71, 72]]])('an older answer without ids does not take them away again (%j)', async ids => {
  await read([71]);
  await daos.progress.set('7', -7, 0.6);
  let answerFirst;
  getUrl.mockImplementationOnce(() => new Promise(resolve => { answerFirst = () => resolve(page([71])); }));
  const first = fetchWorkFromWorkID('7', daos.work, daos.chapter, true);
  for (let i = 0; !answerFirst && i < 100; i++) await null;
  mockSettings = { showChapterDate: true };
  await read(ids);
  mockSettings = {};
  // It has looked for ids before there were any.
  const { hadOwnIds } = daos.chapter;
  daos.chapter.hadOwnIds = async () => false;
  answerFirst();
  await first;
  daos.chapter.hadOwnIds = hadOwnIds;
  expect(await stored()).toEqual(ids);
  // Nor does it make a longer work one that is complete.
  expect(await daos.work.get('7')).toMatchObject({ currentChapter: ids.length });
  await daos.progress.set('7', -7, 0.7);
  expect(await places()).toEqual([[71, 0.7]]);
});

test('a place that an older version hid when the dates were switched off is there again', async () => {
  await read([71]);
  mockLibrary.raw.exec("INSERT INTO progress_entries (workId, chapterID, progress) VALUES ('7', 71, 0.6)");
  FILES.forEach(type => mockFiles.set(`/doc/CO3/downloads/7/71.${type}`, type));
  await read([71]);
  expect(await stored()).toEqual([71]);
  expect(await daos.progress.get('7', 71)).toBe(0.6);
});

test('the chapter that is left when an author takes the others away keeps its place', async () => {
  await read([71, 72]);
  await daos.progress.set('7', 71, 0.6);
  await read([71]);
  expect(await stored()).toEqual([71]);
  expect(await daos.progress.getPosition('7', 71)).toMatchObject({ progress: 0.6 });
});

test('a work whose chapters AO3 does not name now keeps those it has', async () => {
  await read([71, 72]);
  getUrl.mockImplementation(async url => {
    if (url.includes('/navigate')) throw Object.assign(new Error('AO3 asked for a pause (HTTP 429)'), { status: 429 });
    return page([71]);
  });
  expect(await fetchWorkFromWorkID('7', daos.work, daos.chapter, true)).toBeNull();
  await expect(fetchWorkFromWorkID('7', daos.work, daos.chapter, true, false, false, { rethrow: true })).rejects.toThrow('429');
  expect(await stored()).toEqual([71, 72]);
});

test('a work costs one request, whether it has one chapter or several', async () => {
  await read([71]);
  await read([71]);
  expect(await stored()).toEqual([-7]);
  expect(getUrl).toHaveBeenCalledTimes(2);
  await read([71, 72]);
  expect(getUrl).toHaveBeenCalledTimes(3);
});

// A preference of the reader's account.
test('the chapters are asked for when AO3 shows the work as a whole, without a window in the background', async () => {
  const whole = page([71, 72]).replace(/<select.*<\/select>/, '');
  getUrl.mockImplementation(async url => (url.includes('/navigate') ? index([71, 72]) : whole));
  await fetchWorkFromWorkID('7', daos.work, daos.chapter, true, false, true);
  expect(await stored()).toEqual([71, 72]);
  expect(getUrl.mock.calls.map(([, noWebview]) => noWebview)).toEqual([true, true]);
});

test('files whose move was cut off are moved the next time', async () => {
  mockFiles.set('/doc/CO3/downloads/7/71.css', 'css');
  mockFiles.set('/doc/CO3/downloads/7/-7.html', 'html');
  await read([71, 72]);
  expect(files(71)).toEqual(FILES);
});

test('one of two files under the new id does not keep the old ones from moving', async () => {
  mockFiles.set('/doc/CO3/downloads/7/71.css', 'cut off');
  FILES.forEach(type => mockFiles.set(`/doc/CO3/downloads/7/-7.${type}`, type));
  await read([71, 72]);
  expect(files(71)).toEqual(FILES);
  expect(files(-7)).toEqual([undefined, undefined]);
});

test('a work that is opened twice at once does not take its text away from itself', async () => {
  for (let later = 0; later < 12; later++) {
    mockFiles.clear();
    FILES.forEach(type => mockFiles.set(`/doc/CO3/downloads/7/-7.${type}`, type));
    const moves = [moveDownloaded('7', -7, 71)];
    for (let i = 0; i < later; i++) await null;
    moves.push(moveDownloaded('7', -7, 71));
    await Promise.allSettled(moves);
    expect(files(71)).toEqual(FILES);
  }
});

test('a download that is deleted in the moment its chapter gets another id stays deleted', async () => {
  await read([71]);
  for (let later = 0; later < 40; later++) {
    forgetNames();
    FILES.forEach(type => mockFiles.set(`/doc/CO3/downloads/7/-7.${type}`, type));
    nameOnly('7', 71);
    const deleted = deleteDownloaded('7', -7);
    for (let i = 0; i < later; i++) await null;
    await Promise.all([deleted, moveDownloaded('7', -7, 71)]);
    expect([...mockFiles.keys()]).toEqual([]);
  }
});

test('a paused translation of the whole work goes on with the chapter it had', async () => {
  const job = { workId: 7, target: 'zh-Hans', providerId: 'p', model: 'm', chapters: ['-7'] };
  await startJob(translations, job, 1);
  await read([71, 72]);
  expect((await getJob(translations, 7, 'zh-Hans')).chapters).toEqual(['71']);
});

test('a work that can keep nothing is saved all the same', async () => {
  await read([71]);
  await AsyncStorage.setItem('downloadQueue', JSON.stringify([{ workId: '7', chapterId: -7 }]));
  jest.spyOn(translations, 'sqlBatch').mockRejectedValue(new Error('disk'));
  AsyncStorage.setItem.mockRejectedValueOnce(new Error('disk'));
  expect((await read([71, 72])).chapters).toHaveLength(2);
});

// Up to 0.1.7 a link with "?view_adult=true" stored the work under that id, and the chapters with it.
test('a work whose chapters a link has stored under another id can be read', async () => {
  await daos.chapter.syncChaptersForWork('7?view_adult=true', [{ id: 71, number: 1, name: '1', date: 1 }, { id: 72, number: 2, name: '2', date: 1 }]);
  await read([71, 72]);
  expect((await daos.chapter.getChaptersForWork('7')).map(({ id }) => id)).toEqual([71, 72]);
});

// Every table that names a work, with the work under both ids or only under that of the link.
test.each([['only', false], ['also', true]])('such a work is one again at the next start (%s under the id of the link)', async (_, both) => {
  const db = mockLibrary.raw;
  const LINK = '7?view_adult=true';
  if (both) await read([71, 72]);
  db.exec(`INSERT INTO works (id, title, author) VALUES ('${LINK}', 'A', 'B'), ('8', 'C', 'D');
    INSERT OR REPLACE INTO chapters (id, workId, number) VALUES (71, '${LINK}', 1), (72, '${LINK}', 2), (81, '8', 1);
    INSERT INTO library (workId, dateAdded) VALUES ('${LINK}', 5), ('8', 6);
    INSERT INTO progress_entries (workId, chapterID, progress) VALUES ('${LINK}', 71, 0.4);
    INSERT INTO last_read (workId, chapterID) VALUES ('${LINK}', 71);
    INSERT INTO history (workId, date, chapter) VALUES ('${LINK}', 1, 0);
    INSERT INTO kudo_history (workId, date) VALUES ('${LINK}', 1);
    INSERT INTO updates (workId, chapterNumber, chapterID, date) VALUES ('${LINK}', 2, 72, 1);
    INSERT INTO glossary (name, scope, scope_key, updated_at) VALUES ('Names', 'work', '${LINK}', 1), ('All', 'global', NULL, 1), ('Others', 'work', '8', 1);`);
  await database.close();
  await database.open();
  const of = (table, column = 'workId') => db.prepare(`SELECT ${column} AS id FROM ${table} ORDER BY 1`).all().map(({ id }) => id);
  expect(of('works', 'id')).toEqual(['7', '8']);
  expect(of('library')).toEqual(['7', '8']);
  expect(of('chapters')).toEqual(['7', '7', '8']);
  for (const table of ['progress_entries', 'last_read', 'history', 'kudo_history', 'updates']) expect([table, of(table)]).toEqual([table, ['7']]);
  expect(of('glossary', 'scope_key')).toEqual([null, '7', '8']);
});

// CO3 counts its versions too: its library can have this version's number without the tables of the word lists.
test('such a work is one again in a library without word lists', async () => {
  mockLibrary.raw.exec(`DROP TABLE glossary_entry; DROP TABLE glossary;
    INSERT INTO works (id, title, author) VALUES ('7?view_adult=true', 'A', 'B');
    INSERT INTO library (workId, dateAdded) VALUES ('7?view_adult=true', 5);`);
  await database.close();
  await database.open();
  expect(mockLibrary.raw.prepare('SELECT workId FROM library').all().map(({ workId }) => workId)).toEqual(['7']);
});

// The library update leaves out a work that is complete.
test.each([
  ['1/1', '2/?', '2/?'],
  ['1/1', '1/?', '1/?'],
  ['3/?', '2/2', '3/?'],
  ['2/?', '2/2', '2/?'],
])('such a work is looked at for new chapters again (stored as %s and by the link as %s)', async (plain, link, left) => {
  const row = (id, stat) => `('${id}', 'A', 'B', ${stat.split('/').map(n => (n === '?' ? "'?'" : n)).join(', ')})`;
  mockLibrary.raw.exec(`INSERT INTO works (id, title, author, currentChapter, chapterCount)
    VALUES ${row('7', plain)}, ${row('7?view_adult=true', link)}, ${row('8', '1/1')}`);
  await database.close();
  await database.open();
  const works = mockLibrary.raw.prepare('SELECT id, currentChapter, chapterCount FROM works ORDER BY id').all();
  expect(works.map(work => `${work.id}: ${work.currentChapter}/${work.chapterCount}`)).toEqual([`7: ${left}`, '8: 1/1']);
});

// "Clear unused works" leaves the word lists, for the work can be opened again.
test('the word list of such a work is found again also when the work itself was cleared', async () => {
  mockLibrary.raw.exec("INSERT INTO glossary (name, scope, scope_key, updated_at) VALUES ('Names', 'work', '7?view_adult=true', 1)");
  await database.close();
  await database.open();
  expect(mockLibrary.raw.prepare('SELECT scope_key FROM glossary').all().map(row => row.scope_key)).toEqual(['7']);
});

// Stored once with its only chapter, and once later, when it had two.
test.each([
  ['the link', '7?view_adult=true', '7'],
  ['the work itself', '7', '7?view_adult=true'],
])('such a work has no chapter too many (%s was stored first)', async (_, first, later) => {
  mockLibrary.raw.exec(`INSERT INTO works (id, title, author) VALUES ('${first}', 'A', 'B'), ('${later}', 'A', 'B');
    INSERT INTO chapters (id, workId, number) VALUES (-7, '${first}', 1), (71, '${later}', 1), (72, '${later}', 2);
    INSERT INTO progress_entries (workId, chapterID, progress) VALUES ('${later}', 71, 0.2), ('${first}', -7, 0.9);
    INSERT INTO last_read (workId, chapterID) VALUES ('${first}', -7);`);
  await database.close();
  await database.open();
  expect(await stored()).toEqual([71, 72]);
  expect(await places()).toEqual([[71, 0.9]]);
  expect(await daos.progress.getReadOrder('7')).toEqual([71]);
});

// Each statement may be the one that finds the phone full.
describe('a phone that gets full in the middle loses nothing', () => {
  const TABLES = ['works', 'library', 'history', 'kudo_history', 'last_read', 'progress_entries', 'updates', 'chapters', 'work_tags', 'glossary'];
  const all = () => TABLES.map(table => [table, mockLibrary.raw.prepare(`SELECT * FROM ${table} ORDER BY 1, 2`).all().map(row => ({ ...row }))]);
  const reopen = async () => {
    await database.close();
    await database.open();
  };

  // One work is stored under the id of the link only, one under both, one has left its place behind.
  const library = `INSERT INTO works (id, title, author, currentChapter, chapterCount) VALUES
      ('7?view_adult=true', 'A', 'B', 2, 2), ('8', 'C', 'D', 1, 1), ('8#comments', 'C', 'D', 2, 3), ('9', 'E', 'F', 2, 2);
    INSERT INTO library (workId, dateAdded) VALUES ('7?view_adult=true', 5), ('8', 6), ('8#comments', 7), ('9', 8);
    INSERT INTO history (workId, date, chapter) VALUES ('7?view_adult=true', 1, 0), ('8', 2, 0), ('8#comments', 3, 1);
    INSERT INTO kudo_history (workId, date) VALUES ('7?view_adult=true', 1), ('8#comments', 1);
    INSERT INTO last_read (workId, chapterID) VALUES ('7?view_adult=true', 72), ('8', -8), ('8#comments', 82), ('9', -9);
    INSERT INTO progress_entries (workId, chapterID, progress) VALUES
      ('7?view_adult=true', 71, 1), ('7?view_adult=true', 72, 0.4), ('8#comments', 81, 0.1), ('8', -8, 0.8), ('8#comments', 82, 0.2), ('9', -9, 0.9);
    INSERT INTO updates (workId, chapterNumber, chapterID, date) VALUES ('7?view_adult=true', 2, 72, 1), ('9', 1, -9, 1);
    INSERT INTO chapters (id, workId, number) VALUES
      (71, '7?view_adult=true', 1), (72, '7?view_adult=true', 2), (-8, '8', 1), (81, '8#comments', 1), (82, '8#comments', 2), (91, '9', 1), (92, '9', 2);
    INSERT INTO tags (id, name) VALUES (1, 'Tea');
    INSERT INTO work_tags (workId, tagId) VALUES ('7?view_adult=true', 1), ('8', 1), ('8#comments', 1);
    INSERT INTO glossary (name, scope, scope_key, updated_at) VALUES ('Names', 'work', '7?view_adult=true', 1);`;

  test('at the start: the next one with room ends as if there had been room at once', async () => {
    mockLibrary.raw.exec(library);
    await reopen();
    const right = all();
    expect(await places()).toEqual([[71, 1], [72, 0.4]]);
    expect(right[0][1].map(({ id, currentChapter }) => `${id}: ${currentChapter}`)).toEqual(['7: 2', '8: 2', '9: 2']);
    let failed;
    for (let at = 0; failed !== false; at++) {
      await database.close();
      mockLibrary = phoneDb();
      await database.open();
      mockLibrary.raw.exec(library);
      console.error.mockClear();
      mockLibrary.fullAt = at;
      await reopen();
      failed = console.error.mock.calls.length > 0;
      mockLibrary.fullAt = undefined;
      await reopen();
      expect([at, all()]).toEqual([at, right]);
    }
  });

  test('when the second chapter comes', async () => {
    let work;
    for (let at = 0; !work; at++) {
      await database.close();
      forgetNames();
      mockLibrary = phoneDb();
      const db = await database.open();
      daos = { work: new WorkDAO(db), chapter: new ChapterDAO(db), progress: new ProgressDAO(db) };
      await read([71]);
      // An older version has saved a place under its new id as well.
      await daos.progress.set('7', 71, 0.2);
      await daos.progress.set('7', -7, 0.6);
      mockLibrary.fullAt = at;
      work = await read([71, 72]);
      expect([at, (await stored()).length > 0]).toEqual([at, true]);
      mockLibrary.fullAt = undefined;
      await read([71, 72]);
      expect([at, await stored(), await places()]).toEqual([at, [71, 72], [[71, 0.6]]]);
    }
  });

  // Else the reader finds it at its start, and that is the later place then.
  test.each([[[71, 72]], [[99, 71]]])('when the second chapter comes, and the place stays with the chapter that is stored (%j)', async ids => {
    let work;
    for (let at = 0; !work; at++) {
      await database.close();
      forgetNames();
      mockLibrary = phoneDb();
      const db = await database.open();
      daos = { work: new WorkDAO(db), chapter: new ChapterDAO(db), progress: new ProgressDAO(db) };
      await read([71]);
      await daos.progress.set('7', -7, 0.6);
      await daos.progress.setLastRead('7', -7);
      mockLibrary.fullAt = at;
      work = await read(ids);
      mockLibrary.fullAt = undefined;
      const chapters = await stored();
      const chapter = chapters.includes(-7) ? -7 : 71;
      expect([at, chapters.includes(chapter), await places()]).toEqual([at, true, [[chapter, 0.6]]]);
      expect([at, await daos.progress.getReadOrder('7')]).toEqual([at, [chapter]]);
    }
  });

  test('when the translations move', async () => {
    await read([71, 72]);
    for (let at = 0; at < 3; at++) {
      translations.raw.exec('DELETE FROM translation_segment');
      translate(-7, 'h1', 'only there');
      translate(-7, 'h2', 'later', 2);
      translate(71, 'h2', 'older', 1);
      translate(-7, 'h3', 'older', 1);
      translate(71, 'h3', 'later', 2);
      translations.fullAt = at;
      await read([71, 72]);
      translations.fullAt = undefined;
      await read([71, 72]);
      expect([at, (await translated(71)).sort(), await translated(-7)]).toEqual([at, ['later', 'later', 'only there'], []]);
    }
  });
});

test('what 0.1.7 has left behind has its chapter at the next start, and nothing else is touched', async () => {
  await read([71, 72]);
  mockLibrary.raw.exec(`INSERT INTO progress_entries (workId, chapterID, progress) VALUES ('3', 31, 0.1), ('3', -3, 0.2), ('7', -7, 0.8), ('8', -8, 0.3), ('9', -9, 0.4);
    INSERT INTO updates (workId, chapterNumber, chapterID, date) VALUES ('5', 1, -5, 1), ('8', 1, -8, 1);
    INSERT INTO last_read (workId, chapterID) VALUES ('6', -6), ('8', -8);
    INSERT INTO chapters (id, workId, number) VALUES (-4, '4', 1), (41, '4', 1), (51, '5', 1), (62, '6', 1), (61, '6', 2), (-8, '8', 1);`);
  await database.close();
  await database.open();
  const of = table => mockLibrary.raw.prepare(`SELECT workId, chapterID FROM ${table} ORDER BY 1, rowid`).all().map(row => [row.workId, row.chapterID]);
  expect(await places()).toEqual([[71, 0.8]]);
  expect(of('progress_entries')).toEqual([['3', 31], ['3', -3], ['7', 71], ['8', -8], ['9', -9]]);
  expect(of('updates')).toEqual([['5', 51], ['8', -8]]);
  expect(of('last_read')).toEqual([['6', 61], ['8', -8]]);
  expect(mockLibrary.raw.prepare('SELECT id FROM chapters ORDER BY id').all().map(({ id }) => id)).toEqual([-8, 41, 51, 61, 62, 71, 72]);
});

// The author took it away while the reader had 0.1.7, but the app had seen it.
test.each([
  ["INSERT INTO progress_entries (workId, chapterID, progress) VALUES ('7', 71, 0.1)"],
  ["INSERT INTO last_read (workId, chapterID) VALUES ('7', 71)"],
  ["INSERT INTO updates (workId, chapterNumber, chapterID, date) VALUES ('7', 1, 71, 1)"],
])('nothing of an only chapter that is gone goes to the next one: %s', async seen => {
  await read([72, 73]);
  mockLibrary.raw.exec(`${seen}; INSERT INTO progress_entries (workId, chapterID, progress) VALUES ('7', -7, 1)`);
  translate(-7, 'h1', 'Tea');
  FILES.forEach(type => mockFiles.set(`/doc/CO3/downloads/7/-7.${type}`, type));
  await database.close();
  await database.open();
  await keepOnlyChapters(database.onlyMoved);
  await read([72, 73]);
  expect(await places()).toEqual([[71, 1]]);
  expect([files(71), files(72), await translated(71), await translated(72)]).toEqual([FILES, [], ['Tea'], []]);
});

// The pages look for it under the new id from the start on: an entry on the page of updates showed a
// downloaded chapter as one that is not.
test('its text, its translation and its waiting download follow at that start', async () => {
  await read([71, 72]);
  mockLibrary.raw.exec("INSERT INTO updates (workId, chapterNumber, chapterID, date) VALUES ('7', 1, -7, 1)");
  translate(-7, 'h1', 'Tea');
  FILES.forEach(type => mockFiles.set(`/doc/CO3/downloads/7/-7.${type}`, type));
  await AsyncStorage.setItem('downloadQueue', JSON.stringify([{ workId: '7', chapterId: -7 }]));
  await database.close();
  await database.open();
  await keepOnlyChapters(database.onlyMoved);
  expect(files(71)).toEqual(FILES);
  expect(await translated(71)).toEqual(['Tea']);
  expect(JSON.parse(await AsyncStorage.getItem('downloadQueue'))).toEqual([{ workId: '7', chapterId: 71 }]);
  // Once is enough.
  await database.close();
  await database.open();
  expect(database.onlyMoved).toEqual([]);
});
