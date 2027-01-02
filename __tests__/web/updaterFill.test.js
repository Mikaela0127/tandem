// The library update fetches the chapters missing from complete works. Runs on real SQLite.
import { DatabaseSync } from 'node:sqlite';

jest.mock('react-native', () => ({
  AppRegistry: {}, NativeModules: {}, Platform: { OS: 'ios' },
}));
jest.mock('react-native-fs', () => ({
  exists: async file => file.endsWith('library.db'),
  unlink: async () => {},
  moveFile: async () => {},
}));
jest.mock('react-native-notify-kit', () => ({
  __esModule: true,
  default: {
    createChannel: jest.fn(async o => o.id),
    displayNotification: jest.fn(async () => {}),
    requestPermission: async () => {},
    cancelNotification: jest.fn(async () => {}),
    stopForegroundService: jest.fn(async () => {}),
  },
  AndroidForegroundServiceType: {}, AndroidImportance: {}, AndroidStyle: {}, EventType: {},
}));
const mockStore = new Map();
let mockSettings = {};
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async key => mockStore.get(key) ?? null,
    setItem: async (key, value) => { mockStore.set(key, value); },
  },
}));
jest.mock('../../main/storage/dbPath', () => ({ databasePath: name => `/db/${name}` }));
jest.mock('../../main/downloads/DownloadQueue', () => ({ addToDownloadQueue: jest.fn() }));
jest.mock('../../main/downloads/DownloadManager', () => ({ processQueue: jest.fn() }));
jest.mock('../../main/storage/jsonSettings', () => ({
  getJsonSettings: async () => ({ downloadOnUpdate: true, ...mockSettings }),
  updateJsonSettings: async change => void Object.assign(mockSettings, change),
}));
jest.mock('../../main/storage/Credentials', () => ({ getUsername: async () => (mockSettings.addBookmarksToCategory ? 'reader' : null) }));
jest.mock('../../main/web/other/bookmarks', () => ({ fetchBookmarks: jest.fn() }));
// For the tests that read a page of AO3.
jest.mock('../../main/web/requestManager', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('../../main/web/pacedFetch', () => ({}));
jest.mock('../../main/web/userAgent', () => ({}));
jest.mock('../../main/web/worksScreen/fetchWork', () => ({ fetchWorkFromWorkID: jest.fn() }));
jest.mock('../../main/web/download/exportWork', () => ({ rememberDownloadLinks: jest.fn() }));
jest.mock('../../main/storage/onlyChapter', () => ({ keepOnlyChapters: jest.fn(async () => {}), keepOnlyChapter: jest.fn(async () => {}) }));
let mockDb;
jest.mock('react-native-sqlite-storage', () => ({
  __esModule: true,
  default: { enablePromise: () => {}, openDatabase: async () => mockDb },
}));

const notifee = require('react-native-notify-kit').default;
const { database } = require('../../main/storage/DatabaseManager');
const { WorkDAO } = require('../../main/storage/dao/WorkDAO');
const { LibraryDAO } = require('../../main/storage/dao/LibraryDAO');
const { ChapterDAO } = require('../../main/storage/dao/ChapterDAO');
const { UpdateDAO } = require('../../main/storage/dao/UpdateDAO');
const { addToDownloadQueue } = require('../../main/downloads/DownloadQueue');
const { fetchWorkFromWorkID } = require('../../main/web/worksScreen/fetchWork');
const { keepOnlyChapters } = require('../../main/storage/onlyChapter');
const { fetchBookmarks } = require('../../main/web/other/bookmarks');
const getUrl = require('../../main/web/requestManager').default;
const { RateLimitedError } = require('../../main/web/ao3Pace');
const { run } = require('../../main/web/updater');

function phoneDb() {
  const raw = new DatabaseSync(':memory:', { enableForeignKeyConstraints: false });
  const exec = (sql, params = []) => {
    const st = raw.prepare(sql);
    const values = params.map(v => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v));
    if (!st.columns().length) {
      st.run(...values);
      return { rows: { length: 0, item: () => undefined } };
    }
    const rows = st.all(...values);
    return { rows: { length: rows.length, item: i => ({ ...rows[i] }) } };
  };
  return {
    raw,
    executeSql: async (sql, params) => [exec(sql, params)],
    transaction: async fn => fn({ executeSql: exec }),
    close: async () => {},
  };
}

const work = (posted, total = posted) => ({
  id: '7', title: 'A Title', author: 'someone', tags: [], warnings: [],
  currentChapter: posted, chapterCount: total,
});
const chapters = n =>
  Array.from({ length: n }, (_, i) => ({ id: 70 + i, workId: '7', number: i + 1, name: `${i + 1}`, date: 1 }));

// AO3 shows `posted` chapters and lists `listed`; saved as fetchWork.js does.
const ao3Has = (posted, listed = posted) =>
  fetchWorkFromWorkID.mockImplementation(async (id, workDAO, chapterDAO, force, downloadOnUpdate) => {
    const fetched = { ...work(posted), chapters: chapters(listed) };
    await workDAO.add(fetched);
    await chapterDAO.syncChaptersForWork(id, fetched.chapters, downloadOnUpdate);
    return fetched;
  });

const all = sql => db.raw.prepare(sql).all().map(row => ({ ...row }));
// The queue takes a chapter once, however often it is given.
const queued = () => [...new Set(addToDownloadQueue.mock.calls.flat(2).map(({ workId, chapterId }) => `${workId}/${chapterId}`))];
const shown = () => notifee.displayNotification.mock.calls.map(([n]) => n.id);

let db;
beforeEach(async () => {
  jest.clearAllMocks();
  mockStore.clear();
  mockSettings = {};
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(global, 'setTimeout').mockImplementation(fn => { fn(); });
  await database.close();
  mockDb = phoneDb();
  db = Object.assign(await database.open(), { raw: mockDb.raw });
  await new LibraryDAO(db).add('7', 'Mine');
});
afterEach(() => jest.restoreAllMocks());

it('stores the chapters of a complete work added from a list, once and without a notice', async () => {
  await new WorkDAO(db).add(work(3));
  const library = all('SELECT * FROM library');
  ao3Has(3);
  await run();
  expect(all('SELECT number FROM chapters').map(c => c.number)).toEqual([1, 2, 3]);
  expect(all('SELECT * FROM updates')).toEqual([]);
  expect(shown().filter(id => id !== 'scanning_progress')).toEqual([]);
  expect(addToDownloadQueue).not.toHaveBeenCalled();
  expect(all('SELECT * FROM library')).toEqual(library);
  await run();
  expect(fetchWorkFromWorkID).toHaveBeenCalledTimes(1);
});

it('fills a work whose later chapters were never saved, and keeps its progress and history', async () => {
  await new WorkDAO(db).add(work(3));
  await new ChapterDAO(db).syncChaptersForWork('7', chapters(1));
  db.raw.exec(`
    INSERT INTO progress_entries (workId, chapterID, progress) VALUES ('7', 70, 0.5);
    INSERT INTO history (workId, date, chapter) VALUES ('7', 1, 1);
  `);
  const kept = () => [all('SELECT * FROM progress_entries'), all('SELECT * FROM history')];
  const before = kept();
  ao3Has(3);
  await run();
  expect(all('SELECT id FROM chapters').map(c => c.id)).toEqual([70, 71, 72]);
  expect(kept()).toEqual(before);
  expect(all('SELECT * FROM updates')).toEqual([]);
});

// The first start after an update of the app can be a check in the background. The next one finds the ids
// changed already and would leave the files behind.
it('lets the text of an only chapter follow the id that it got as the library was opened', async () => {
  await new WorkDAO(db).add(work(2));
  await new ChapterDAO(db).syncChaptersForWork('7', chapters(2));
  db.raw.exec("INSERT INTO progress_entries (workId, chapterID, progress) VALUES ('7', -7, 0.5)");
  await database.close();
  const order = [];
  keepOnlyChapters.mockImplementation(async moved => { order.push(...moved); });
  fetchWorkFromWorkID.mockImplementation(async () => { order.push('asked'); return null; });
  await new WorkDAO(await database.open()).add(work(2, 3));
  await run();
  expect(order).toEqual([{ workId: '7', id: 70 }, 'asked']);
});

it('announces only the chapters posted since the work was saved', async () => {
  await new WorkDAO(db).add(work(3));
  ao3Has(5);
  await run();
  expect(all('SELECT chapterNumber FROM updates').map(u => u.chapterNumber)).toEqual([4, 5]);
  // What a tap on it needs (app.jsx).
  const { data } = notifee.displayNotification.mock.calls.map(([n]) => n).find(({ id }) => id === 'work_7');
  expect(data).toEqual({ action: 'OPEN_WORK', workId: '7', chapterNumber: 4, chapterID: '73' });
  // The setting "download on update" is for new chapters, not for the three old ones.
  expect(addToDownloadQueue.mock.calls).toEqual([
    [[{ workId: '7', chapterId: 73 }, { workId: '7', chapterId: 74 }]],
  ]);
});

it("names no chapter in the notification of one that AO3's list does not have yet", async () => {
  await new WorkDAO(db).add(work(3, 9));
  await new ChapterDAO(db).syncChaptersForWork('7', chapters(3));
  ao3Has(4, 3);
  await run();
  const { data } = notifee.displayNotification.mock.calls.map(([n]) => n).find(({ id }) => id === 'work_7');
  expect(data).toEqual({ action: 'OPEN_WORK', workId: '7', chapterNumber: 4 });
});

// The check comes to this work before it comes to 7, if that is stored after it.
const addAnother = async () => {
  await new WorkDAO(db).add({ ...work(3, 9), id: '6' });
  await new LibraryDAO(db).add('6', 'Mine');
};

describe('a new chapter that the reader\'s own opening of the work has stored first', () => {
  const open = async posted => {
    await new ChapterDAO(db).syncChaptersForWork('7', chapters(posted));
    await new WorkDAO(db).add(work(posted, 9));
  };
  beforeEach(async () => {
    await addAnother();
    await open(3);
  });
  const longer = id => (id === '7' ? { ...work(5, 9), chapters: chapters(5) } : null);
  const fails = error => () => { throw error; };

  it.each([
    ['while the check waited for AO3', '7', longer],
    ['while it was at another work', '6', longer],
    ['before the check of the work failed', '7', fails(new TypeError('Network request failed'))],
    ['before it brought another page', '7', () => null],
    ['before AO3 asked for a pause, which ended the check', '6', fails(new RateLimitedError(0))],
  ])('is announced and fetched like any other, %s', async (_, asked, answer) => {
    fetchWorkFromWorkID.mockImplementation(async id => {
      if (id === asked) await open(5);
      return answer(id);
    });
    await run();
    expect(all('SELECT chapterNumber FROM updates').map(u => u.chapterNumber)).toEqual([4, 5]);
    expect(queued()).toEqual(['7/73', '7/74']);
    expect(shown().filter(id => id === 'work_7')).toHaveLength(1);
    addToDownloadQueue.mockClear();
    await run();
    expect(queued()).toEqual([]);
  });

  // By a save that came to no end, or just as the check began.
  it('is announced and fetched also if it was stored before the check looked, which then fails for the work', async () => {
    await new ChapterDAO(db).syncChaptersForWork('7', chapters(5));
    fetchWorkFromWorkID.mockImplementation(async () => {
      await open(5);
      return null;
    });
    await run();
    expect(all('SELECT chapterNumber FROM updates').map(u => u.chapterNumber)).toEqual([4, 5]);
    expect(queued()).toEqual(['7/73', '7/74']);
  });

  it('does not keep the check from its end when it cannot be noted, because the phone is full', async () => {
    jest.spyOn(UpdateDAO.prototype, 'add').mockRejectedValue(new Error('database or disk is full'));
    fetchWorkFromWorkID.mockImplementation(async id => {
      await open(5);
      return longer(id);
    });
    await run();
    expect(shown().at(-1)).toBe('updateError');
  });

  it('is not when the setting is off', async () => {
    mockSettings = { downloadOnUpdate: false };
    fetchWorkFromWorkID.mockImplementation(async () => {
      await open(5);
      return { ...work(5, 9), chapters: chapters(5) };
    });
    await run();
    expect(addToDownloadQueue).not.toHaveBeenCalled();
  });
});

describe('a new chapter that the author has put before others', () => {
  // They are stored when the check asks for the work `asked`, as the reader's own opening does: it downloads none.
  const ao3Lists = (ids, asked = '7') =>
    fetchWorkFromWorkID.mockImplementation(async (id, workDAO, chapterDAO) => {
      const fetched = { ...work(ids.length, 9), chapters: ids.map((ch, i) => ({ ...chapters(1)[0], id: ch, number: i + 1 })) };
      if (id === asked) {
        await chapterDAO.syncChaptersForWork('7', fetched.chapters);
        await workDAO.add(fetched);
      }
      return id === '7' ? fetched : null;
    });
  const listed = () => all('SELECT chapterNumber, chapterID FROM updates').map(u => `${u.chapterNumber}: ${u.chapterID}`);
  beforeEach(async () => {
    await addAnother();
    await new WorkDAO(db).add(work(3, 9));
    await new ChapterDAO(db).syncChaptersForWork('7', chapters(3));
  });

  it.each([['', '7'], [', also if the reader has opened the work since the check began', '6']])('is the one that is announced, downloaded and opened%s', async (_, asked) => {
    ao3Lists([70, 99, 71, 72], asked);
    await run();
    expect(listed()).toEqual(['2: 99']);
    expect(queued()).toEqual(['7/99']);
    const { data } = notifee.displayNotification.mock.calls.map(([n]) => n).find(({ id }) => id === 'work_7');
    expect(data.chapterNumber).toBe(2);
  });

  it.each([['', '7'], [', also if the reader has opened the work since the check began', '6']])('is announced and downloaded, too, in the place of one that was taken away%s', async (_, asked) => {
    ao3Lists([70, 99, 72], asked);
    for (let i = 0; i < 2; i++) await run();
    expect(listed()).toEqual(['2: 99']);
    expect(queued()).toEqual(['7/99']);
    expect(shown().filter(id => id === 'work_7')).toHaveLength(1);
  });

  it('is so where the check fails for the work that the reader has opened meanwhile', async () => {
    ao3Lists([70, 99, 72], '6');
    const answer = fetchWorkFromWorkID.getMockImplementation();
    fetchWorkFromWorkID.mockImplementation(async (...given) => {
      const fetched = await answer(...given);
      if (given[0] === '7') throw new TypeError('Network request failed');
      return fetched;
    });
    for (let i = 0; i < 2; i++) await run();
    expect(listed()).toEqual(['2: 99']);
    expect(queued()).toEqual(['7/99']);
  });

  // With the dates of the chapters shown, the list is that of the index, which can be newer than the page beside it.
  it('is announced as itself, once, when the list had it before it was counted', async () => {
    let posted = 3;
    fetchWorkFromWorkID.mockImplementation(async (id, workDAO, chapterDAO) => {
      if (id !== '7') return null;
      const fetched = { ...work(posted, 9), chapters: [70, 99, 71, 72].map((ch, i) => ({ ...chapters(1)[0], id: ch, number: i + 1 })) };
      await chapterDAO.syncChaptersForWork('7', fetched.chapters);
      await workDAO.add(fetched);
      return fetched;
    });
    await run();
    expect(listed()).toEqual([]);
    posted = 4;
    for (let i = 0; i < 2; i++) await run();
    expect(listed()).toEqual(['2: 99']);
    expect(queued()).toEqual(['7/99']);
  });

  it('is on the list of updates also if the one before had the same number', async () => {
    ao3Lists([98, 70, 71, 72]);
    await run();
    ao3Lists([99, 98, 70, 71, 72]);
    await run();
    expect(listed()).toEqual(['1: 98', '1: 99']);
  });
});

// Up to 0.1.8 "1,234/1,234" was read as 234 of 1.
it.each([[0], [1000]])('announces only what is new of a work whose number was read without its thousands, %i chapters stored', async stored => {
  await new WorkDAO(db).add(work(234, 1));
  await new ChapterDAO(db).syncChaptersForWork('7', chapters(stored && 1234));
  ao3Has(1236);
  await run();
  expect(all('SELECT chapterNumber FROM updates').map(u => u.chapterNumber)).toEqual([1235, 1236]);
  expect(queued()).toEqual(['7/1304', '7/1305']);
});

it.each([
  ['lists too few chapters', () => ao3Has(3, 2)],
  ['has no page for it', () => fetchWorkFromWorkID.mockResolvedValue(null)],
  ['says it is gone', () => fetchWorkFromWorkID.mockRejectedValue({ response: { status: 404 } })],
])('stops asking about a work when AO3 always %s', async (_, answer) => {
  await new WorkDAO(db).add(work(3));
  answer();
  for (let i = 0; i < 6; i++) await run();
  expect(fetchWorkFromWorkID).toHaveBeenCalledTimes(3);
});

it.each([
  ['without a network', new TypeError('Network request failed')],
  ['with a slow network', new TypeError('Network request timed out')],
  ['while AO3 is slow', Object.assign(new Error('AO3 did not answer in time'), { name: 'RequestTimeoutError' })],
  ['while AO3 is down', Object.assign(new Error('Request failed'), { response: { status: 502 } })],
])('goes on asking after runs %s', async (_, error) => {
  await new WorkDAO(db).add(work(3));
  fetchWorkFromWorkID.mockRejectedValue(error);
  for (let i = 0; i < 4; i++) await run();
  ao3Has(3);
  await run();
  expect(all('SELECT id FROM chapters')).toHaveLength(3);
});

// A hotel's page, with status 200, in the place of each page of AO3.
it('goes on asking after runs in a network that shows its own login page, and does not count them as checks', async () => {
  await new WorkDAO(db).add(work(3));
  for (let id = 11; id <= 19; id++) {
    await new WorkDAO(db).add({ ...work(3), id: String(id) });
    await new LibraryDAO(db).add(String(id), 'Mine');
  }
  fetchWorkFromWorkID.mockImplementation(jest.requireActual('../../main/web/worksScreen/fetchWork').fetchWorkFromWorkID);
  getUrl.mockResolvedValue('<html><body><h1>Welcome to our hotel</h1><form action="/login"></form></body></html>');
  jest.spyOn(console, 'error').mockImplementation(() => {});
  for (let i = 0; i < 4; i++) {
    fetchWorkFromWorkID.mockClear();
    await run();
    // As when AO3 is down.
    expect(fetchWorkFromWorkID).toHaveBeenCalledTimes(5);
  }
  expect(mockSettings.lastCheck).toBeUndefined();
  for (let id = 11; id <= 19; id++) await new LibraryDAO(db).remove(String(id));
  ao3Has(3);
  await run();
  expect(all('SELECT id FROM chapters')).toHaveLength(3);
});

it('leaves a work alone after three runs in which AO3 itself had another page for it', async () => {
  await new WorkDAO(db).add(work(3));
  fetchWorkFromWorkID.mockImplementation(jest.requireActual('../../main/web/worksScreen/fetchWork').fetchWorkFromWorkID);
  getUrl.mockResolvedValue('<html><body><div id="login"><a id="login-dropdown" href="/users/login">Log In</a></div><div id="main"></div></body></html>');
  jest.spyOn(console, 'error').mockImplementation(() => {});
  for (let i = 0; i < 5; i++) await run();
  expect(fetchWorkFromWorkID).toHaveBeenCalledTimes(3);
  expect(mockSettings.lastCheck).toBeGreaterThan(0);
});

it('stops when a backup is restored meanwhile, and writes nothing into its library', async () => {
  await new WorkDAO(db).add(work(3));
  await new WorkDAO(db).add({ ...work(3), id: '8' });
  await new LibraryDAO(db).add('8', 'Mine');
  fetchWorkFromWorkID.mockImplementation(async (id, workDAO) => {
    (await database.hold())();
    database.libraryReplaced();
    await workDAO.add({ ...work(5), id });
  });
  await run();
  expect(fetchWorkFromWorkID).toHaveBeenCalledTimes(1);
  expect(all('SELECT currentChapter AS n FROM works').map(w => w.n)).toEqual([3, 3]);
  expect(shown()).not.toContain('updateError');
  expect(notifee.cancelNotification).toHaveBeenCalledWith('scanning_progress');
});

it('does not make a work a complete one of one chapter when the reader has opened it meanwhile and it has two', async () => {
  const [workDAO, chapterDAO] = [new WorkDAO(db), new ChapterDAO(db)];
  await workDAO.add(work(1, '?'));
  await chapterDAO.syncChaptersForWork('7', [{ ...chapters(1)[0], id: -7 }]);
  fetchWorkFromWorkID.mockImplementation(jest.requireActual('../../main/web/worksScreen/fetchWork').fetchWorkFromWorkID);
  // As AO3 had it when the check asked.
  getUrl.mockResolvedValue(
    '<html><body><dl class="work meta group"><dt class="stats">Stats:</dt><dd class="stats"><dl class="stats">' +
      '<dt class="chapters">Chapters:</dt><dd class="chapters">1/1</dd></dl></dd></dl>' +
      '<div id="workskin"><h2 class="title heading">A Title</h2></div></body></html>',
  );
  jest.spyOn(ChapterDAO.prototype, 'hadOwnIds').mockImplementationOnce(async () => {
    await chapterDAO.syncChaptersForWork('7', chapters(2));
    await workDAO.add(work(2, '?'));
    return false;
  });
  await run();
  expect(all('SELECT id FROM chapters').map(c => c.id)).toEqual([70, 71]);
  expect(all('SELECT currentChapter, chapterCount FROM works')).toEqual([{ currentChapter: 2, chapterCount: '?' }]);
});

// The Updates page shows it beside the button.
it.each([
  ['when nothing is new', () => ao3Has(3), true],
  ['when the library is empty', () => new LibraryDAO(db).remove('7'), true],
  ['when AO3 no longer has a work', () => fetchWorkFromWorkID.mockRejectedValue({ response: { status: 404 } }), true],
  ['not when AO3 asks for a pause', () => fetchWorkFromWorkID.mockRejectedValue(new RateLimitedError(1)), false],
  ['not without a network', () => fetchWorkFromWorkID.mockRejectedValue(new TypeError('Network request failed')), false],
])('notes the time of a check that came to its end, %s', async (_, answer, noted) => {
  await new WorkDAO(db).add(work(3));
  await answer();
  const before = Date.now();
  await run();
  expect(mockSettings.lastCheck >= before).toBe(noted);
});

describe('the bookmarks that are put into the library', () => {
  const inLibrary = () => all('SELECT workId FROM library').map(row => row.workId).sort();
  beforeEach(async () => {
    mockSettings = { addBookmarksToCategory: true, bookmarksCategory: 'Default' };
    await new WorkDAO(db).add(work(3, 5));
    fetchWorkFromWorkID.mockResolvedValue(null);
  });

  it.each([
    ['cannot be read', () => fetchBookmarks.mockRejectedValue(new Error('No title'))],
    ['are not there', () => fetchBookmarks.mockRejectedValue(Object.assign(new Error('Not found'), { response: { status: 404 } }))],
    ['are not on the page', () => fetchBookmarks.mockResolvedValue(null)],
  ])('do not end the check when they %s', async (_, answer) => {
    answer();
    await run();
    expect(fetchWorkFromWorkID.mock.calls.map(([id]) => id)).toEqual(['7']);
  });

  // The works would fail too, and each is another request.
  it('end the check, and it says so, when AO3 has asked for a pause', async () => {
    fetchBookmarks.mockRejectedValue(new RateLimitedError(0));
    await run();
    expect(fetchWorkFromWorkID).not.toHaveBeenCalled();
    expect(shown().at(-1)).toBe('updateError');
    expect(notifee.cancelNotification).toHaveBeenCalledWith('scanning_progress');
  });

  describe.each([
    ['is down', Object.assign(new Error('Bad gateway'), { response: { status: 502 } })],
    ['cannot be reached', new TypeError('Network request failed')],
    ['is too slow', Object.assign(new Error('Timed out'), { name: 'TimeoutError' })],
  ])('when AO3 %s', (_, error) => {
    beforeEach(async () => {
      fetchBookmarks.mockRejectedValue(error);
      for (let id = 11; id <= 19; id++) {
        await new WorkDAO(db).add({ ...work(3, 5), id: String(id) });
        await new LibraryDAO(db).add(String(id), 'Mine');
      }
    });

    it('do not end the check: it can have been this one page', async () => {
      await run();
      expect(fetchWorkFromWorkID).toHaveBeenCalledTimes(10);
    });

    it('are the first of the five failures in a row that end it', async () => {
      fetchWorkFromWorkID.mockRejectedValue(error);
      await run();
      expect(fetchWorkFromWorkID).toHaveBeenCalledTimes(4);
      expect(shown().at(-1)).toBe('updateError');
    });
  });

  it('are found also on a page with one of a deleted work', async () => {
    fetchBookmarks.mockImplementation(jest.requireActual('../../main/web/other/bookmarks').fetchBookmarks);
    getUrl.mockResolvedValue(
      '<html><body><div id="main"><ol class="bookmark index group">' +
        '<li id="bookmark_1" class="bookmark blurb group"><p class="message">Gone</p></li>' +
        '<li id="bookmark_2" class="bookmark blurb group work-8"><h4 class="heading"><a href="/works/8">Tea</a></h4>' +
        '<dl class="stats"><dd class="chapters">1/1</dd></dl></li></ol></div></body></html>',
    );
    await run();
    expect(inLibrary()).toEqual(['7', '8']);
  });

  it('are works: a series is left out, and one that AO3 does not show yet', async () => {
    const other = { ...work(1), id: null, currentChapter: '?', chapterCount: '?' };
    fetchBookmarks.mockResolvedValue({ works: [other, { ...other, id: '9' }, { ...work(1), id: '8' }] });
    await run();
    expect(inLibrary()).toEqual(['7', '8']);
    expect(fetchWorkFromWorkID.mock.calls.map(([id]) => id).sort()).toEqual(['7', '8']);
  });

  it.each([
    ['a complete one', 12, 12, null],
    ['an unfinished one', 12, '?', null],
    ['one that an earlier version stored without its number', 12, 12, 0],
  ])('are not announced nor downloaded with their old chapters: %s', async (_, posted, total, stored) => {
    await new LibraryDAO(db).remove('7');
    const bookmark = { ...work(posted, total), id: '8' };
    fetchBookmarks.mockResolvedValue({ works: [bookmark] });
    if (stored != null) {
      await new WorkDAO(db).add({ ...bookmark, currentChapter: stored });
      await new LibraryDAO(db).add('8', 'Default');
    }
    let listed = posted;
    fetchWorkFromWorkID.mockImplementation(async (id, workDAO, chapterDAO, force, downloadOnUpdate) => {
      const fetched = { ...bookmark, currentChapter: listed, chapters: chapters(listed).map(c => ({ ...c, workId: id })) };
      await workDAO.add(fetched);
      await chapterDAO.syncChaptersForWork(id, fetched.chapters, downloadOnUpdate);
      return fetched;
    });
    await run();
    expect(all('SELECT id FROM chapters')).toHaveLength(12);
    expect(all('SELECT * FROM updates')).toEqual([]);
    expect(shown().filter(id => id !== 'scanning_progress')).toEqual([]);
    expect(addToDownloadQueue).not.toHaveBeenCalled();

    // What is posted later is.
    if (total !== '?') return;
    listed = 13;
    await run();
    expect(all('SELECT chapterNumber FROM updates').map(u => u.chapterNumber)).toEqual([13]);
    expect(queued()).toEqual(['8/82']);
  });
});

describe('new bookmarks go to the category the reader chose', () => {
  const bookmark = { ...work(1), id: '8' };
  const setTo = (chosen, categories) => {
    mockSettings = { addBookmarksToCategory: true, bookmarksCategory: chosen };
    mockStore.set('Categories', JSON.stringify(categories));
  };
  const put = () => all("SELECT collection FROM library WHERE workId = '8'").map(row => row.collection);

  it('also when it is renamed while the check asks AO3', async () => {
    setTo('Winter', ['Default', 'Winter']);
    fetchBookmarks.mockImplementation(async () => {
      setTo('Snow', ['Default', 'Snow']);
      return { works: [bookmark] };
    });
    await run();
    expect(put()).toEqual(['Snow']);
  });

  it('or to the default one when it is gone', async () => {
    setTo('Winter', ['Default', 'Autumn']);
    fetchBookmarks.mockResolvedValue({ works: [bookmark] });
    await run();
    expect(put()).toEqual(['Default']);
  });

  it('but not one that the reader puts into another while the check adds it', async () => {
    setTo('Winter', ['Default', 'Winter', 'Mine']);
    fetchBookmarks.mockResolvedValue({ works: [bookmark] });
    const add = WorkDAO.prototype.add;
    jest.spyOn(WorkDAO.prototype, 'add').mockImplementationOnce(async function (...given) {
      await add.apply(this, given);
      await new LibraryDAO(db).add('8', 'Mine');
    });
    await run();
    expect(put()).toEqual(['Mine']);
  });
});
