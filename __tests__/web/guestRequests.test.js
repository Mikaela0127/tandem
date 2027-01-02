// What the app asks of AO3 for a work by itself, in the library update and for downloads, and what that leaves there:
// AO3 counts every page of a work that it gives to a logged-in reader as a visit, with its time. Here the requests
// meet AO3's rules (helpers/fakeAo3.js) and the library is a real SQLite file.
import { fakeAo3, refused, tooSlow } from '../helpers/fakeAo3';
import { phoneDb } from '../helpers/phoneDb';
import { BULK_GAP_MS } from '../../main/web/ao3Pace';

const mockPhone = { platform: 'android', storage: new Map(), settings: {}, sleeps: [] };
jest.mock('react-native', () => ({
  Platform: { get OS() { return mockPhone.platform; } },
  DeviceEventEmitter: { emit: () => {} },
  Dimensions: { get: () => ({ width: 411, height: 914 }) },
  PixelRatio: { getFontScale: () => 1 },
}));
jest.mock('ky', () => ({ __esModule: true, default: { get: (...args) => mockPhone.ao3.get(...args) } }));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async key => mockPhone.storage.get(key) ?? null,
    setItem: async (key, value) => { mockPhone.storage.set(key, value); },
  },
}));
jest.mock('react-native-sqlite-storage', () => ({
  __esModule: true,
  default: { enablePromise: () => {}, openDatabase: async () => mockPhone.library },
}));
jest.mock('react-native-fs', () => ({ DocumentDirectoryPath: '/doc', exists: async file => file.endsWith('library.db') }));
jest.mock('react-native-toast-message', () => ({ show: jest.fn(), hide: jest.fn() }));
jest.mock('i18next', () => ({ t: key => key }));
jest.mock('../../main/app', () => ({ navigationRef: {} }));
jest.mock('../../main/storage/dbPath', () => ({ databasePath: name => `/db/${name}` }));
jest.mock('../../main/storage/jsonSettings', () => ({ getJsonSettings: async () => mockPhone.settings }));
jest.mock('../../main/storage/onlyChapter', () => ({ keepOnlyChapter: async () => {} }));
jest.mock('../../main/downloads/DownloadManager', () => ({ processQueue: () => {} }));
jest.mock('../../main/web/WebviewFetcher', () => ({ fetchViaWebView: async url => mockPhone.webView(url) }));
jest.mock('../../main/storage/Credentials', () => ({
  getLastLogin: async () => mockPhone.lastLogin,
  setLastLogin: async () => { mockPhone.lastLogin = 'renewed'; },
  hasSavedPassword: async () => false,
  getUsername: async () => mockPhone.username,
}));
jest.mock('../../main/web/account/login', () => ({ isLoginInProgress: () => false, loginStamp: () => mockPhone.loginStamp }));
jest.mock('../../main/web/account/logout', () => ({
  endLocalSession: async () => { Object.assign(mockPhone, { lastLogin: null, isEnded: true }); },
}));
// The real pace, but nobody waits for it.
jest.mock('../../main/web/ao3Pace', () => {
  const real = jest.requireActual('../../main/web/ao3Pace');
  return { ...real, ao3Pacer: real.createPacer({ sleep: async ms => { mockPhone.sleeps.push(ms); } }) };
});

const HOUR = 60 * 60 * 1000;
const loggedInAgo = ms => new Date(Date.now() - ms).toISOString();
const text = id => `Text of chapter ${id}, as its author wrote it.`;
const chapters = (...ids) => ids.map(id => ({ id, text: text(id) }));
const WORK = { id: '7', title: 'A Title', chapters: chapters(71, 72), adult: true };
const ONE = { ...WORK, chapters: chapters(71), planned: 1 };

let app;
let ao3;

/** A phone with an account on AO3, if any, that was used just now. */
async function start(state) {
  jest.resetModules();
  mockPhone.storage.clear();
  ao3 = fakeAo3({ account: {}, platform: mockPhone.platform, ...state });
  Object.assign(mockPhone, {
    ao3,
    library: phoneDb(),
    settings: state.settings ?? {},
    lastLogin: ao3.account ? loggedInAgo(HOUR) : null,
    loginStamp: 0,
    username: ao3.account ? 'reader' : null,
    isEnded: false,
    webView: url => { throw new Error(`No WebView for ${url}`); },
  });
  mockPhone.sleeps.length = 0;
  const { database } = require('../../main/storage/DatabaseManager');
  const { WorkDAO } = require('../../main/storage/dao/WorkDAO');
  const { ChapterDAO } = require('../../main/storage/dao/ChapterDAO');
  const db = await database.open();
  app = {
    works: new WorkDAO(db),
    chapters: new ChapterDAO(db),
    getUrl: require('../../main/web/requestManager').default,
    fetchWork: require('../../main/web/worksScreen/fetchWork').fetchWorkFromWorkID,
    fetchChapter: require('../../main/web/worksScreen/fetchChapter').fetchChapter,
  };
}

/** The reader opens the work: it is in the library as the account sees it. */
async function openWork() {
  await app.fetchWork('7', app.works, app.chapters);
  return ao3.sinceThen();
}
/** The reader opens it while the answer to this request of a check is on its way, and AO3 shows it as it is `now`. */
const openWhile = (asked, now) => {
  let seen;
  ao3.meanwhile = async request => {
    if (request !== asked) return;
    ao3.meanwhile = async () => {};
    ao3.work = now;
    await app.fetchWork('7', app.works, app.chapters, true);
    seen = await library();
  };
  return () => seen;
};
/** The work is in the library as a list showed it: with the number of its chapters, but none of them. */
const addFromList = (currentChapter, author = 'someone') =>
  app.works.add({ id: '7', title: 'A Title', author, currentChapter, chapterCount: ao3.work.planned ?? '?' });
/** The library update looks at the work. */
const update = () => app.fetchWork('7', app.works, app.chapters, true, false, true, { rethrow: true });
const download = async id => (await app.fetchChapter('7', id, true))?.[0];

const library = async () => ({ ...(await app.works.get('7')), chapters: await app.chapters.getChaptersForWork('7') });

beforeEach(() => {
  for (const how of ['log', 'warn', 'error']) jest.spyOn(console, how).mockImplementation(() => {});
  // Where a page has no date for a chapter, it gets the time of the request.
  jest.spyOn(Date, 'now').mockReturnValue(Date.now());
});
afterEach(() => jest.restoreAllMocks());

const AS_READER = 'session /works/7?view_adult=true';
const FIRST = 'guest /works/7/chapters/71?view_adult=true';
const WHOLE = 'guest /works/7?view_adult=true&view_full_work=true';
const INDEX = 'guest /works/7/navigate?view_adult=true';
const INDEX_AS_READER = 'session /works/7/navigate?view_adult=true';
const asReader = asked => asked.replace('guest', 'session');
const LONG = 'A name so long that the menu of the chapters on the page of a work has no room for it';
// As AO3 keeps a title. The menu is cut in the middle of the second "&amp;".
const SIGNS = `Tom &amp; Jerry &lt;3 ${'\u{1F319}'.repeat(23)}&amp; the others, who are too many to name`;

describe.each(['android', 'ios'])('on %s', platform => {
  beforeEach(() => { mockPhone.platform = platform; });

  test.each([
    ['of several chapters', { work: WORK }, [FIRST], 0],
    ['of one chapter', { work: ONE }, [WHOLE], 0],
    ['of one chapter, with more to come', { work: { ...ONE, planned: '?' } }, [WHOLE], 0],
    ['with the dates of the chapters', { work: WORK, settings: { showChapterDate: true } }, [FIRST, INDEX], 0],
    ['with the date of its one chapter', { work: ONE, settings: { showChapterDate: true } }, [FIRST, INDEX], 0],
    ['while nobody is logged in', { work: WORK, account: null }, [AS_READER], 0],
    ['for an account that sees whole works', {
      work: { ...WORK, chapters: chapters(71, 72).map(ch => ({ ...ch, title: LONG })) }, account: { wholeWork: true },
    }, [FIRST], 0],
    ['for that account, with names of which the menu shows even less', {
      work: { ...WORK, chapters: [{ ...WORK.chapters[0], title: SIGNS }, { ...WORK.chapters[1], title: 'Storm [warning: sad]' }] },
      account: { wholeWork: true },
    }, [FIRST], 0],
    ['for an account that hides tags', { work: WORK, account: { hidesTags: true, hidesWarnings: true } }, [FIRST], 0],
    ['for an account where it was a day later', { work: WORK, account: { updated: '2026-05-07' } }, [FIRST], 0],
    ['of the reader, with a chapter that is not posted yet', {
      work: { ...WORK, chapters: [...chapters(71, 72), { id: 73, text: text(73), draft: true }] }, account: { isAuthor: true },
    }, [FIRST, AS_READER], 0],
    ['of the reader, who is not named to others', { work: { ...WORK, anonymous: true }, account: { isAuthor: true } }, [FIRST, AS_READER], 0],
  ])('nothing is new about a work %s', async (_, state, asked, visits) => {
    await start(state);
    await openWork();
    const before = await library();
    await expect(update()).resolves.toMatchObject({ title: 'A Title' });
    expect(ao3.sinceThen()).toEqual({ asked, visits });
    expect(await library()).toEqual(before);
  });

  test('what the reader opens is asked for as the reader', async () => {
    await start({ work: WORK });
    expect(await openWork()).toEqual({ asked: [AS_READER], visits: 1 });
    await app.fetchChapter('7', 72);
    expect(ao3.sinceThen()).toEqual({ asked: ['session /works/7/chapters/72?view_adult=true'], visits: 1 });
  });

  test('a new chapter is found without a visit', async () => {
    await start({ work: WORK });
    await openWork();
    ao3.work = { ...WORK, chapters: chapters(71, 72, 73), updated: '2026-05-07', tags: ['Tea'] };
    expect(await update()).toMatchObject({ currentChapter: 3, updated: Date.UTC(2026, 4, 7), tags: ['Some Fandom', 'Tea'] });
    expect(ao3.sinceThen()).toEqual({ asked: [FIRST], visits: 0 });
    expect((await library()).chapters.map(({ id }) => id)).toEqual([71, 72, 73]);
  });

  // The stored one that a guest's page lacks can only be gone if the reader's lacks it, too. What is new its id tells
  // (updateScope.js).
  test('a chapter in the place of one that was taken away comes with its id, by the page of the reader, once', async () => {
    await start({ work: WORK });
    await openWork();
    ao3.work = { ...WORK, chapters: chapters(71, 73) };
    expect(await update()).toMatchObject({ currentChapter: 2, chapters: [{ id: 71 }, { id: 73 }] });
    expect(ao3.sinceThen()).toEqual({ asked: [FIRST, AS_READER], visits: 1 });
    await update();
    expect(ao3.sinceThen()).toEqual({ asked: [FIRST], visits: 0 });
  });

  test('the second chapter of a work is, too', async () => {
    await start({ work: { ...ONE, planned: '?' } });
    await openWork();
    ao3.work = { ...WORK, planned: '?' };
    expect((await update()).chapters.map(({ id }) => id)).toEqual([71, 72]);
    expect(ao3.sinceThen()).toEqual({ asked: [WHOLE, INDEX], visits: 0 });
    await update();
    expect(ao3.sinceThen()).toEqual({ asked: [FIRST], visits: 0 });
  });

  describe('where the page of the whole work does not come in time', () => {
    beforeEach(() => start({ work: { ...ONE, planned: '?' } }).then(openWork));

    test('the later chapters of a work that had one are found by its index', async () => {
      const before = await library();
      ao3.instead = (who, address) => (address.includes('view_full_work') ? tooSlow(address) : undefined);
      await update();
      expect(await library()).toEqual(before);
      ao3.sinceThen();
      ao3.work = { ...WORK, planned: '?' };
      expect((await update()).chapters.map(({ id }) => id)).toEqual([71, 72]);
      expect(ao3.sinceThen()).toEqual({ asked: [WHOLE, INDEX, FIRST], visits: 0 });
    });

    test('because AO3 is slow, the check ends, without asking for the same page again', async () => {
      ao3.instead = (who, address) => tooSlow(address);
      await expect(update()).rejects.toMatchObject({ name: 'TimeoutError' });
      expect(ao3.sinceThen().asked).toEqual([WHOLE, INDEX]);
      mockPhone.lastLogin = null;
      await expect(update()).rejects.toMatchObject({ name: 'TimeoutError' });
      expect(ao3.sinceThen().asked).toEqual([AS_READER, INDEX_AS_READER]);
    });
  });

  // The index would not come either.
  test.each([
    ['has no such work any more', refused(404)],
    ['cannot be reached', new TypeError('Network request failed')],
  ])('the check of a work of one chapter ends at once where AO3 %s', async (_, error) => {
    await start({ work: { ...ONE, planned: '?' } });
    await openWork();
    ao3.instead = () => error;
    await expect(update()).rejects.toBe(error);
    expect(ao3.sinceThen().asked).toEqual([WHOLE]);
  });

  describe('of an account that hides warnings and additional tags', () => {
    const HIDES = { hidesTags: true, hidesWarnings: true };
    const DEATH = 'Major Character Death';
    const NOW = { ...WORK, fandoms: ['Some Fandom', 'Another'], tags: ['Fluff', 'Tea'], warnings: [DEATH] };

    test('none of them is stored, nor what AO3 has in their place, and the other tags are kept up to date', async () => {
      await start({ work: WORK, account: HIDES });
      await openWork();
      expect(await library()).toMatchObject({ tags: ['Some Fandom'], warnings: [], warningStatus: 'No' });
      ao3.work = NOW;
      expect(await update()).toMatchObject({ tags: ['Some Fandom', 'Another'], warnings: [], warningStatus: 'No' });
      expect(ao3.sinceThen()).toEqual({ asked: [FIRST], visits: 0 });
    });

    test('those that were stored before stay while the work has them', async () => {
      await start({ work: { ...NOW, fandoms: ['Some Fandom'] } });
      await openWork();
      ao3.account = HIDES;
      ao3.work = NOW;
      await app.fetchWork('7', app.works, app.chapters, true);
      const real = { tags: ['Some Fandom', 'Another', 'Fluff', 'Tea'], warnings: [DEATH], warningStatus: 'Yes' };
      expect(await library()).toMatchObject(real);
      await update();
      expect(await library()).toMatchObject(real);
      ao3.work = { ...NOW, tags: ['Tea', 'Snow'], warnings: ['No Archive Warnings Apply'] };
      expect(await update()).toMatchObject({ tags: ['Some Fandom', 'Another', 'Tea'], warnings: [], warningStatus: 'No' });
    });

    // Which of the stored tags are additional ones, only the others tell.
    test('the additional ones stay where no other tag is as it was', async () => {
      await start({ work: { ...NOW, fandoms: ['Some Fandom'] } });
      await openWork();
      ao3.account = HIDES;
      ao3.work = { ...NOW, fandoms: ['A New Name'] };
      await app.fetchWork('7', app.works, app.chapters, true);
      await update();
      expect((await library()).tags).toEqual(['A New Name', 'Fluff', 'Tea']);
    });

    // On iOS the page that a guest is led on to is the reader's own.
    test('those that were stored before stay for a work for members, too', async () => {
      await start({ work: { ...NOW, membersOnly: true } });
      await openWork();
      ao3.account = HIDES;
      for (let i = 0; i < 2; i++) {
        await update();
        expect(await library()).toMatchObject({ tags: ['Some Fandom', 'Another', 'Fluff', 'Tea'], warnings: [DEATH], warningStatus: 'Yes' });
      }
    });

    // AO3 shows authors the tags of their own work, whatever they hide. Its page for a guest tells by the name.
    test.each([
      ['the work of the reader', 'Someone', true],
      ['a work of somebody else', 'some', false],
      ['a work while no name is known', null, false],
    ])('whether a check brings the new ones of %s', async (_, username, brings) => {
      await start({ work: WORK, account: { ...HIDES, isAuthor: brings } });
      mockPhone.storage.set('HidesTags', JSON.stringify({ warnings: true, freeforms: true }));
      mockPhone.username = username;
      await openWork();
      const before = await library();
      ao3.work = NOW;
      const checked = await update();
      // For newChapters, too: the list of an own work has drafts.
      expect(checked.isReaders).toBe(brings);
      expect(checked).toMatchObject(brings
        ? { tags: ['Some Fandom', 'Another', 'Fluff', 'Tea'], warnings: [DEATH], warningStatus: 'Yes' }
        : { tags: ['Some Fandom', 'Another'], warnings: before.warnings, warningStatus: 'No' });
      expect(ao3.sinceThen()).toEqual({ asked: [FIRST], visits: 0 });
      // It stays known what the account hides of others.
      expect(JSON.parse(mockPhone.storage.get('HidesTags'))).toEqual({ warnings: true, freeforms: true });
    });

    // Of each work in a library of before.
    const WORDS = { tags: ['Some Fandom', 'Show additional tags'], warnings: ['Show warnings'], warningStatus: 'Yes' };
    test.each([
      ['a check', () => update()],
      ['the reader', () => app.fetchWork('7', app.works, app.chapters, true)],
    ])('the words that were stored as tags go with the next save, by %s', async (_, save) => {
      await start({ work: WORK, account: HIDES });
      await openWork();
      mockPhone.storage.clear();
      await app.works.add({ ...(await app.works.get('7')), ...WORDS });
      await save();
      // The next one finds no such words any more.
      for (let i = 0; i < 2; i++) {
        expect(await library()).toMatchObject({ tags: ['Some Fandom'], warnings: [], warningStatus: 'No' });
        await update();
      }
    });

    test('a check brings them once the account shows them again', async () => {
      await start({ work: NOW, account: HIDES });
      await openWork();
      await app.works.add({ ...(await app.works.get('7')), ...WORDS });
      // What authors see of their own work says nothing about others.
      ao3.account = { ...HIDES, isAuthor: true };
      ao3.work = { ...NOW, id: '8' };
      await app.fetchWork('8', app.works, app.chapters, true);
      ao3.work = NOW;
      expect(await update()).toMatchObject({ tags: ['Some Fandom', 'Another'], warnings: [] });

      ao3.account = {};
      ao3.work = { ...NOW, id: '8' };
      await app.fetchWork('8', app.works, app.chapters, true);
      ao3.work = NOW;
      expect(await update()).toMatchObject({ tags: ['Some Fandom', 'Another', 'Fluff', 'Tea'], warnings: [DEATH], warningStatus: 'Yes' });
    });

    // A guest is shown them whatever the account hides, and authors see those of their own works. Of a bookmark AO3 says
    // whether it is the reader's own, not whether the work is.
    test.each([
      ['a list of works', 'work blurb', true, true],
      ['a work of the reader', 'own work blurb', true, false],
      ['a list for a guest', 'work blurb', false, false],
      ['a list of bookmarks', 'bookmark blurb', true, false],
    ])('whether %s says that the account shows them again', async (_, kind, isSignedIn, brings) => {
      await start({ work: NOW, account: HIDES });
      await openWork();
      ao3.account = {};
      const { listOnPage } = require('../../main/web/browse/fetchWorks');
      listOnPage(`<html><body>${isSignedIn ? '<a href="/users/logout">Log Out</a>' : ''}<div id="main"><ol><li class="${kind} group work-9">
<h4 class="heading"><a href="/works/9">Another Title</a> by <a rel="author" href="/users/someone">someone</a></h4>
<ul class="tags commas"><li class="warnings"><strong><a class="tag" href="/tags/x/works">${DEATH}</a></strong></li><li class="freeforms"><a class="tag" href="/tags/x/works">Fluff</a></li></ul>
<dl class="stats"><dd class="chapters">1/1</dd></dl></li></ol></div></body></html>`, kind.replace('own ', ''));
      await new Promise(resolve => setImmediate(resolve));
      expect(await update()).toMatchObject(brings
        ? { tags: ['Some Fandom', 'Another', 'Fluff', 'Tea'], warnings: [DEATH], warningStatus: 'Yes' }
        : { tags: ['Some Fandom', 'Another'], warnings: [], warningStatus: 'No' });
    });

    test('a check does not bring them for a work that was added from a list, before the reader has opened any', async () => {
      await start({ work: NOW, account: HIDES });
      const { listOnPage } = require('../../main/web/browse/fetchWorks');
      const hidden = (type, words) =>
        `<li class="${type}" id="work_7_category_${type}"><strong><a data-remote="true" href="/tags/show_hidden?creation_id=7&amp;creation_type=Work&amp;tag_type=${type}">${words}</a></strong></li>`;
      const { works } = listOnPage(`<html><body><div id="main"><ol><li id="work_7" class="work blurb group">
<h4 class="heading"><a href="/works/7">A Title</a> by <a rel="author" href="/users/someone">someone</a></h4>
<ul class="tags commas">${hidden('warnings', 'Show warnings')}${hidden('freeforms', 'Show additional tags')}</ul>
<dl class="stats"><dd class="chapters">2/?</dd></dl></li></ol></div></body></html>`);
      await app.works.add(works[0]);
      expect(await update()).toMatchObject({ tags: ['Some Fandom', 'Another'], warnings: [] });
    });

    // Its lists have the symbol for them all the same.
    test('the symbol that a list had for the warnings stays', async () => {
      await start({ work: NOW, account: HIDES });
      await app.works.add({ id: '7', title: 'A Title', author: 'someone', currentChapter: 2, chapterCount: '?', warningStatus: 'Yes' });
      await app.fetchWork('7', app.works, app.chapters, true);
      expect(await library()).toMatchObject({ warnings: [], warningStatus: 'Yes' });
      expect(await update()).toMatchObject({ warnings: [], warningStatus: 'Yes' });
    });
  });

  // Three dots at its end do not make it a name that the menu has cut.
  test.each([['Home again', 'Home...'], [undefined, '...'], [LONG, 'A name...'], ['Home...', 'Home']])(
    'a chapter called %s that is called %s from now on has its new name',
    async (before, now) => {
      const called = title => ({ ...WORK, chapters: chapters(71, 72).map(ch => ({ ...ch, title })) });
      for (const wholeWork of [false, true]) {
        for (const showChapterDate of [false, true]) {
          await start({ work: called(before), account: { wholeWork }, settings: { showChapterDate } });
          await openWork();
          ao3.work = called(now);
          await update();
          expect((await library()).chapters.map(({ name }) => name)).toEqual([`1. ${now}`, `2. ${now}`]);
          expect(ao3.sinceThen().visits).toBe(0);
        }
      }
    },
  );

  test('the only chapter has the new name of its work', async () => {
    await start({ work: { ...ONE, title: 'What now, my love' } });
    await openWork();
    ao3.work = { ...ONE, title: 'What now...' };
    await update();
    expect(await library()).toMatchObject({ title: 'What now...', chapters: [{ name: 'What now...' }] });
  });

  // A list names no chapters. Up to 0.1.7 a bookmark was stored with 0 of them.
  test.each([[2, WORK, [INDEX, FIRST]], ['?', WORK, [INDEX, FIRST]], [0, ONE, [INDEX, FIRST]], [1, ONE, [WHOLE]]])(
    'the chapters of a work from a list, which counted %s, are found without a visit',
    async (currentChapter, work, asked) => {
      for (const showChapterDate of [false, true]) {
        await start({ work, settings: { showChapterDate } });
        await addFromList(currentChapter);
        const found = await update();
        // The index is not asked for twice.
        expect(ao3.sinceThen()).toEqual({ asked: showChapterDate && currentChapter === 1 ? [WHOLE, INDEX] : asked, visits: 0 });
        expect(found.chapters.map(({ number }) => number)).toEqual(work.chapters.map((__, i) => i + 1));
        expect(found.chapters.at(-1).id).toBe(work === ONE && !showChapterDate ? -7 : work.chapters.at(-1).id);
      }
    },
  );

  test('the chapters from a list are found as before while nobody is logged in', async () => {
    await start({ work: WORK, account: null });
    await addFromList(2);
    await update();
    expect(ao3.sinceThen().asked).toEqual([AS_READER]);
    expect((await library()).chapters).toHaveLength(2);
  });

  // On iOS AO3 leads the guest's request to its login page, where the session is with it, and from there back.
  const REFUSED = platform === 'ios' ? [FIRST] : [FIRST, AS_READER];

  test('a work for members is asked for as a guest once, and again when it is open to all', async () => {
    await start({ work: { ...WORK, membersOnly: true } });
    await openWork();
    const before = await library();
    for (const asked of [REFUSED, [AS_READER], [AS_READER]]) {
      await expect(update()).resolves.toMatchObject({ title: 'A Title' });
      expect(ao3.sinceThen()).toEqual({ asked, visits: 1 });
    }
    expect(await library()).toEqual(before);
    ao3.work = WORK;
    await update();
    expect(ao3.sinceThen().asked).toEqual([AS_READER]);
    await update();
    expect(ao3.sinceThen()).toEqual({ asked: [FIRST], visits: 0 });
  });

  // On iOS the page is that of a chapter, which has the menu with its cut names for such an account, too.
  test('a work for members keeps the names of its chapters for an account that sees whole works', async () => {
    await start({ work: { ...WORK, membersOnly: true, chapters: chapters(71, 72).map(ch => ({ ...ch, title: LONG })) }, account: { wholeWork: true } });
    await openWork();
    const before = await library();
    await update();
    expect(await library()).toEqual(before);
  });

  test('a work for members from a list has its chapters after one update', async () => {
    await start({ work: { ...WORK, membersOnly: true } });
    await addFromList(2);
    await update();
    expect(ao3.sinceThen()).toEqual({ asked: [INDEX, AS_READER], visits: 1 });
    expect((await library()).chapters).toHaveLength(2);
    await update();
    expect(ao3.sinceThen().asked).toEqual([AS_READER]);
  });

  // The pages that AO3 keeps for guests can be older than what the reader has seen.
  test.each([
    ['page', [FIRST, AS_READER], 1],
    ['page and index', [FIRST, AS_READER, INDEX_AS_READER], 1],
    ['index', [FIRST, INDEX, INDEX_AS_READER], 0],
  ])('an older %s is not taken for the work as it is', async (which, asked, visits) => {
    await start({ work: WORK, settings: { showChapterDate: which !== 'page' } });
    await openWork();
    const before = await library();
    const older = { ...WORK, chapters: chapters(71) };
    ao3.olderForGuests = address => (which === 'index' && !address.includes('/navigate') ? null : older);
    await update();
    expect(ao3.sinceThen()).toEqual({ asked, visits });
    expect(await library()).toEqual(before);
  });

  // With "2/2" stored no check would ask for the work again, and that page can be from before its author went on.
  test.each([
    ['of several chapters', WORK, 2, [FIRST, asReader(FIRST)]],
    ['of one chapter', { ...ONE, planned: '?' }, 1, [WHOLE, asReader(WHOLE)]],
  ])('that a work %s is complete, without a new chapter, the page of the reader tells, once', async (_, open, planned, asked) => {
    await start({ work: open });
    await openWork();
    const before = await library();
    ao3.olderForGuests = () => ({ ...open, planned });
    await update();
    expect(ao3.sinceThen()).toEqual({ asked, visits: 1 });
    expect(await library()).toEqual(before);

    ao3.olderForGuests = () => null;
    ao3.work = { ...open, planned };
    await update();
    expect(ao3.sinceThen()).toEqual({ asked, visits: 1 });
    expect(await library()).toMatchObject({ currentChapter: planned, chapterCount: planned });
  });

  // AO3 has the summary with the first chapter only, and that of a chapter is none of the work.
  test.each([['?'], [3]])('its summary stays where that page is no longer the first one (planned: %s)', async planned => {
    const own = ch => ({ ...ch, summary: `Of chapter ${ch.id}` });
    await start({ work: WORK });
    await openWork();
    const { description, descriptionHTML } = await library();
    expect(description).toBe('What it is about.');
    ao3.olderForGuests = () => ({ ...WORK, planned: 2 });
    ao3.work = { ...WORK, chapters: chapters(70, 71, 72).map(own), planned };
    expect(await update()).toMatchObject({ currentChapter: 3, chapterCount: planned });
    expect(ao3.sinceThen()).toEqual({ asked: [FIRST, asReader(FIRST)], visits: 1 });
    expect(await library()).toMatchObject({ description, descriptionHTML });

    ao3.olderForGuests = () => null;
    ao3.work = { ...ao3.work, summary: 'What it is about by now.' };
    await update();
    expect(ao3.sinceThen()).toEqual({ asked: ['guest /works/7/chapters/70?view_adult=true'], visits: 0 });
    expect(await library()).toMatchObject({ description: 'What it is about by now.' });
  });

  // Work#first_chapter counts a draft, too, and the menu, if there is one, does not name it.
  describe.each([['with', ch => ({ ...ch, summary: `Of chapter ${ch.id}` })], ['without', ch => ch]])('with a draft before its first chapter, each %s a summary of its own', (_, each) => {
    const withDraft = (...ids) => ({ ...WORK, chapters: [{ ...each(chapters(73)[0]), draft: true }, ...chapters(...ids).map(each)] });

    test.each([[[71, 72]], [[71]]])('it keeps the summary, whoever asks (chapters: %j)', async ids => {
      await start({ work: { ...WORK, chapters: chapters(...ids).map(each) } });
      await openWork();
      const { description, descriptionHTML } = await library();
      expect(description).toBe('What it is about.');
      ao3.work = withDraft(...ids);
      await update();
      expect(await library()).toMatchObject({ description, descriptionHTML });
      await app.fetchWork('7', app.works, app.chapters, true);
      expect(await library()).toMatchObject({ description, descriptionHTML });
      ao3.account = { wholeWork: true };
      await app.fetchWork('7', app.works, app.chapters, true);
      expect(await library()).toMatchObject({ description, descriptionHTML });
      // Posted, the draft is the first chapter, and the summary is with it.
      ao3.work = { ...WORK, chapters: chapters(73, ...ids).map(each), summary: 'What it is about by now.' };
      await update();
      expect(await library()).toMatchObject({ description: 'What it is about by now.' });
    });

    test('it has none when it is opened for the first time, rather than that of a chapter', async () => {
      await start({ work: withDraft(71, 72) });
      await openWork();
      expect(await library()).toMatchObject({ title: 'A Title', description: '', descriptionHTML: '' });
    });
  });

  test('it does so for a work from a list, too', async () => {
    await start({ work: WORK });
    await addFromList(2);
    ao3.olderForGuests = () => ({ ...WORK, planned: 2 });
    expect(await update()).toMatchObject({ currentChapter: 2, chapterCount: '?' });
    expect(ao3.sinceThen()).toEqual({ asked: [INDEX, FIRST, asReader(FIRST)], visits: 1 });
  });

  // At the address of a work AO3 gives such an account all of it.
  test('it does so for an account that sees whole works, too, also where all of a long one does not come in time', async () => {
    const open = { ...WORK, chapters: chapters(71, 72).map(ch => ({ ...ch, title: LONG })) };
    await start({ work: open, account: { wholeWork: true } });
    await openWork();
    const before = await library();
    ao3.work = { ...open, planned: 2 };
    ao3.instead = (who, address) => (address.startsWith('/works/7?') ? tooSlow(address) : undefined);
    await update();
    expect(ao3.sinceThen()).toEqual({ asked: [FIRST, asReader(FIRST)], visits: 1 });
    expect(await library()).toMatchObject({ chapterCount: 2, chapters: before.chapters });
  });

  // The menu on the page of a chapter has such names cut, for that account, too.
  test("the reader's page in a check keeps the names of the chapters for an account that sees whole works", async () => {
    const open = { ...WORK, chapters: chapters(71, 72).map(ch => ({ ...ch, title: LONG })) };
    await start({ work: open, account: { wholeWork: true } });
    await openWork();
    const before = await library();
    ao3.olderForGuests = () => ({ ...open, planned: 2 });
    await update();
    expect(ao3.sinceThen()).toEqual({ asked: [FIRST, asReader(FIRST)], visits: 1 });
    expect(await library()).toEqual(before);
  });

  // At the address of a work AO3 gives such an account all of it, and a long one does not come in time.
  describe('a very long work for an account that sees whole works', () => {
    const NOW = { ...WORK, chapters: chapters(71, 72).map(ch => ({ ...ch, title: LONG })) };
    const names = async () => (await library()).chapters.map(({ name }) => name);
    const isTooLong = (who, address) => (address.startsWith('/works/7?') ? tooSlow(address) : undefined);
    const ALL_NAMES = [`1. ${LONG}`, `2. ${LONG}`];

    test('for members has its new chapters after a check', async () => {
      await start({ work: { ...NOW, membersOnly: true }, account: { wholeWork: true } });
      await openWork();
      ao3.instead = isTooLong;
      ao3.work = { ...NOW, membersOnly: true, chapters: [...NOW.chapters, ...chapters(73)] };
      await update();
      ao3.sinceThen();
      // By now it is known that the work is one for members.
      ao3.work = { ...ao3.work, chapters: [...ao3.work.chapters, ...chapters(74)] };
      expect(await update()).toMatchObject({ currentChapter: 4 });
      expect(ao3.sinceThen().asked).toEqual([AS_READER, INDEX_AS_READER, asReader(FIRST)]);
      expect(await names()).toEqual([...ALL_NAMES, '3. Chapter 3', '4. Chapter 4']);
    });

    // Its own page, which would tell, never comes.
    test('that is open to everybody again is asked for as a guest again', async () => {
      await start({ work: { ...NOW, membersOnly: true }, account: { wholeWork: true } });
      await openWork();
      ao3.instead = isTooLong;
      await update();
      ao3.work = NOW;
      await update();
      ao3.sinceThen();
      await update();
      expect(ao3.sinceThen()).toEqual({ asked: [FIRST], visits: 0 });
    });

    test('for members that had one chapter when it was opened has its new ones, too', async () => {
      const one = { ...ONE, planned: '?', membersOnly: true };
      await start({ work: one, account: { wholeWork: true } });
      await openWork();
      await update();
      const before = await library();
      ao3.sinceThen();
      ao3.instead = isTooLong;
      await update();
      expect(await library()).toEqual(before);
      ao3.sinceThen();
      ao3.work = { ...one, chapters: chapters(71, 72) };
      expect((await update()).chapters.map(({ id }) => id)).toEqual([71, 72]);
      expect(ao3.sinceThen().asked).toEqual([AS_READER, INDEX_AS_READER, asReader(FIRST)]);
    });

    test('has them, too, where the author has put one before the first', async () => {
      await start({ work: NOW, account: { wholeWork: true } });
      await openWork();
      ao3.instead = isTooLong;
      ao3.work = { ...NOW, chapters: [...chapters(70), ...NOW.chapters] };
      expect(await update()).toMatchObject({ currentChapter: 3, description: 'What it is about.' });
      expect(ao3.sinceThen().asked).toEqual([FIRST, AS_READER, INDEX_AS_READER, 'session /works/7/chapters/70?view_adult=true']);
      expect((await library()).chapters.map(({ id }) => id)).toEqual([70, 71, 72]);
    });

    // The number of a chapter stands before its name.
    test('keeps the names of its chapters, too, where each has another number since', async () => {
      await start({ work: NOW, account: { wholeWork: true } });
      await openWork();
      ao3.instead = isTooLong;
      ao3.work = { ...NOW, chapters: [...chapters(70), ...NOW.chapters] };
      await update();
      expect(await names()).toEqual(['1. Chapter 1', `2. ${LONG}`, `3. ${LONG}`]);
    });

    test('for members that was added from a list has its chapters after a check', async () => {
      await start({ work: { ...NOW, membersOnly: true }, account: { wholeWork: true } });
      await addFromList(2);
      ao3.instead = isTooLong;
      expect((await update()).chapters.map(({ id }) => id)).toEqual([71, 72]);
      expect(ao3.sinceThen().asked).toEqual([INDEX, AS_READER, INDEX_AS_READER, asReader(FIRST)]);
    });

    test.each([[false], [true]])('can be opened and refreshed, too (with the dates of the chapters: %s)', async showChapterDate => {
      await start({ work: NOW, account: { wholeWork: true }, settings: { showChapterDate } });
      ao3.instead = isTooLong;
      const open = force => app.fetchWork('7', app.works, app.chapters, force);
      expect(await open(false)).toMatchObject({ title: 'A Title', description: 'What it is about.', currentChapter: 2 });
      expect(ao3.sinceThen().asked).toEqual([AS_READER, INDEX_AS_READER, asReader(FIRST)]);
      expect(await names()).toEqual(ALL_NAMES);

      ao3.work = { ...NOW, chapters: [...NOW.chapters, ...chapters(73)] };
      expect(await open(true)).toMatchObject({ currentChapter: 3 });
      expect(ao3.sinceThen().asked).toEqual([AS_READER, INDEX_AS_READER, asReader(FIRST)]);
      expect(await names()).toEqual([...ALL_NAMES, '3. Chapter 3']);
    });

    // From that chapter AO3 leads to the address of the work, on iOS with the cookies of the reader.
    test('has its new chapters after a check, too, where the author has taken the first one away', async () => {
      await start({ work: NOW, account: { wholeWork: true } });
      await openWork();
      const isGone = address => platform === 'ios' && address.includes('/chapters/71');
      ao3.instead = (who, address) => (isGone(address) ? tooSlow(address) : isTooLong(who, address));
      ao3.work = { ...NOW, chapters: [NOW.chapters[1], ...chapters(73)] };
      expect(await update()).toMatchObject({ currentChapter: 2, description: 'What it is about.' });
      expect((await library()).chapters.map(({ id }) => id)).toEqual([72, 73]);
      const begins = 'session /works/7/chapters/72?view_adult=true';
      expect(ao3.sinceThen()).toEqual({
        asked: platform === 'ios' ? [FIRST, INDEX_AS_READER, begins] : [FIRST, AS_READER, INDEX_AS_READER, begins],
        visits: 1,
      });
      await update();
      expect(ao3.sinceThen()).toEqual({ asked: [begins.replace('session', 'guest')], visits: 0 });
    });

    // The index tells that the chapter is there, and then it is not asked for a second time.
    test('costs a check the index alone where AO3 is slow, and only on iOS', async () => {
      await start({ work: NOW, account: { wholeWork: true } });
      await openWork();
      const before = await library();
      ao3.instead = (who, address) => (address.includes('/navigate') ? undefined : tooSlow(address));
      await expect(update()).rejects.toMatchObject({ name: 'TimeoutError' });
      expect(ao3.sinceThen()).toEqual({ asked: platform === 'ios' ? [FIRST, INDEX_AS_READER] : [FIRST], visits: 0 });
      ao3.instead = (who, address) => tooSlow(address);
      await expect(update()).rejects.toMatchObject({ name: 'TimeoutError' });
      expect(ao3.sinceThen().asked).toEqual(platform === 'ios' ? [FIRST, INDEX_AS_READER] : [FIRST]);
      expect(await library()).toEqual(before);
    });

    // Stored while it was the only one, and without the id that it has by now.
    test.each([
      ['after', chapters(71, 72)],
      ['before', chapters(72, 71)],
    ])('opens at the chapter that was the only one, with a new one %s it', async (_, now) => {
      await start({ work: { ...ONE, planned: '?' }, account: { wholeWork: true } });
      await openWork();
      ao3.work = { ...WORK, chapters: now };
      ao3.instead = isTooLong;
      const [html] = await app.fetchChapter('7', -7);
      expect(html).toContain(text(71));
      expect(html).not.toContain(text(72));
      expect(ao3.sinceThen()).toEqual({ asked: [AS_READER, INDEX_AS_READER, asReader(FIRST)], visits: 1 });
      // Another chapter has an address of its own, and there is no other way to it.
      ao3.instead = (who, address) => tooSlow(address);
      await expect(app.fetchChapter('7', 72)).rejects.toMatchObject({ name: 'TimeoutError' });
      expect(ao3.sinceThen().asked).toEqual(['session /works/7/chapters/72?view_adult=true']);
    });

    // Its page has no menu, whoever asks, and the chapter keeps the name of the work.
    test('of one chapter that came too late the first time is stored as ever', async () => {
      await start({ work: ONE });
      ao3.instead = isTooLong;
      expect((await app.fetchWork('7', app.works, app.chapters)).chapters).toMatchObject([{ id: -7, name: 'A Title' }]);
    });

    test('is not asked for in another way where AO3 answers the reader with an error', async () => {
      await start({ work: NOW, account: { wholeWork: true } });
      ao3.instead = () => refused(503, '<h1>Busy</h1>');
      await app.fetchWork('7', app.works, app.chapters).catch(() => {});
      expect(ao3.sinceThen().asked).toEqual([AS_READER]);
    });

    test('does not cost a check more where AO3 answers with an error', async () => {
      await start({ work: { ...NOW, membersOnly: true }, account: { wholeWork: true } });
      await openWork();
      await update();
      ao3.sinceThen();
      // ky says for which address it is, as with one that takes too long.
      const error = Object.assign(refused(503, '<h1>Busy</h1>'), { request: { url: 'https://archiveofourown.org/works/7?view_adult=true' } });
      ao3.instead = () => error;
      await expect(update()).rejects.toBe(error);
      expect(ao3.sinceThen().asked).toEqual([AS_READER]);
    });
  });

  // On iOS a work for members came as the reader's already.
  test.each([
    ['with a new last chapter, by the index, without a visit', WORK, { chapters: chapters(71, 72, 73), planned: 3 }, [FIRST, INDEX_AS_READER], 0],
    ['for members, at once', { ...WORK, membersOnly: true }, { planned: 2 }, REFUSED, 1],
  ])('that it is complete is known for a work %s', async (_, open, change, asked, visits) => {
    await start({ work: open });
    await openWork();
    ao3.work = { ...open, ...change };
    await update();
    expect(ao3.sinceThen()).toEqual({ asked, visits });
    expect(await library()).toMatchObject({ currentChapter: change.planned, chapterCount: change.planned });
  });

  // The older page can have a chapter that the library lacks, and be from before the ones after it.
  describe('a work that a page for guests calls complete, with a new chapter,', () => {
    const OLDER = { ...WORK, chapters: chapters(71, 72, 73), planned: 3 };
    beforeEach(async () => {
      await start({ work: WORK });
      await openWork();
      ao3.olderForGuests = address => (address.includes('/navigate') ? null : OLDER);
    });

    test.each([
      ['has got more since', chapters(71, 72, 73, 74), 4],
      ['has lost one again', chapters(71, 72), 3],
      ['has another one in place of the last', chapters(71, 72, 74), 3],
    ])('is stored as the page of the reader has it where it %s', async (_, now, planned) => {
      ao3.work = { ...WORK, chapters: now, planned };
      expect(await update()).toMatchObject({ currentChapter: now.length, chapterCount: planned });
      expect(ao3.sinceThen()).toEqual({ asked: [FIRST, INDEX_AS_READER, asReader(FIRST)], visits: 1 });
      expect((await library()).chapters.map(({ id }) => id)).toEqual(now.map(({ id }) => id));
    });

    // AO3 has it with the first chapter only, and no later check asks for a complete work.
    test('keeps its summary where the author has put a chapter before the first one since', async () => {
      ao3.work = { ...WORK, chapters: chapters(70, 71, 72, 73), planned: 4 };
      expect(await update()).toMatchObject({ currentChapter: 4, chapterCount: 4 });
      expect(ao3.sinceThen()).toEqual({ asked: [FIRST, INDEX_AS_READER, 'session /works/7/chapters/70?view_adult=true'], visits: 1 });
      expect(await library()).toMatchObject({ description: 'What it is about.' });
    });

    test('is asked for again by the next check if the index does not come', async () => {
      const before = await library();
      ao3.work = { ...WORK, chapters: chapters(71, 72, 73, 74), planned: 4 };
      ao3.instead = (who, address) => (address.includes('/navigate') ? tooSlow(address) : undefined);
      await expect(update()).rejects.toMatchObject({ name: 'TimeoutError' });
      expect(ao3.sinceThen()).toEqual({ asked: [FIRST, INDEX_AS_READER], visits: 0 });
      expect(await library()).toEqual(before);
      ao3.instead = () => undefined;
      expect(await update()).toMatchObject({ currentChapter: 4, chapterCount: 4 });
    });

    test('is not stored while AO3 shows the reader nothing of it', async () => {
      const before = await library();
      ao3.work = { ...OLDER, unrevealed: true };
      await expect(update()).resolves.toBeNull();
      expect(await library()).toEqual(before);
    });
  });

  // The new chapter would be counted, and announced, without being in the list.
  test('an index that is older than the page beside it is asked for as the reader', async () => {
    const now = { ...WORK, chapters: chapters(71, 72, 73) };
    await start({ work: WORK, settings: { showChapterDate: true } });
    await openWork();
    ao3.work = now;
    ao3.olderForGuests = address => (address.includes('/navigate') ? WORK : null);
    expect((await update()).chapters.map(({ id }) => id)).toEqual([71, 72, 73]);
    expect(ao3.sinceThen()).toEqual({ asked: [FIRST, INDEX, INDEX_AS_READER], visits: 0 });

    // A guest who has asked for the index first is not sent there again.
    await start({ work: now, settings: { showChapterDate: true } });
    await addFromList(2);
    ao3.olderForGuests = address => (address.includes('/navigate') ? WORK : null);
    expect((await update()).chapters.map(({ id }) => id)).toEqual([71, 72, 73]);
    expect(ao3.sinceThen()).toEqual({ asked: [INDEX, FIRST, INDEX_AS_READER], visits: 0 });
  });

  test('a work that is anonymous from now on loses its author, by the page of the reader, once', async () => {
    await start({ work: WORK });
    await openWork();
    ao3.work = { ...WORK, anonymous: true };
    await update();
    expect(ao3.sinceThen().asked).toEqual([FIRST, AS_READER]);
    expect(await library()).toMatchObject({ author: 'Anonymous' });
    await update();
    expect(ao3.sinceThen()).toEqual({ asked: [FIRST], visits: 0 });
  });

  test('a work that shows nothing for now stays as it is', async () => {
    await start({ work: WORK });
    await openWork();
    const before = await library();
    ao3.work = { ...WORK, unrevealed: true };
    await expect(update()).resolves.toBeNull();
    expect(ao3.sinceThen().asked).toEqual([FIRST, AS_READER]);
    expect(await library()).toEqual(before);

    // So does one from a list of which nothing is known that a guest's page could lack.
    await start({ work: ao3.work });
    await addFromList('?', 'Anonymous');
    await expect(update()).resolves.toBeNull();
    expect(ao3.sinceThen().asked).toEqual([INDEX, AS_READER]);
  });

  // From a chapter that is gone AO3 leads to the first one, on iOS with the cookies of the reader: that is the page.
  test.each([
    ['has taken the first chapter away', chapters(72, 73), platform === 'ios' ? [FIRST] : [FIRST, AS_READER], []],
    ['has left one chapter, not the first', chapters(72),
      platform === 'ios' ? [FIRST, INDEX_AS_READER] : [FIRST, AS_READER, INDEX_AS_READER], [INDEX]],
    ['has put a chapter before it', chapters(70, 71, 72), [FIRST, AS_READER], []],
  ])('when the author %s, the page of the reader tells, once', async (_, now, asked, askedAgain) => {
    await start({ work: WORK });
    await openWork();
    ao3.work = { ...WORK, chapters: now };
    expect(await update()).toMatchObject({ description: 'What it is about.' });
    expect(ao3.sinceThen()).toEqual({ asked, visits: 1 });
    expect((await library()).chapters.map(({ id }) => id)).toEqual(now.map(({ id }) => id));
    await update();
    expect(ao3.sinceThen()).toEqual({ asked: [`guest /works/7/chapters/${now[0].id}?view_adult=true`, ...askedAgain], visits: 0 });
  });

  describe('when the reader opens the work in the middle of a check', () => {
    const NOW = { ...WORK, chapters: chapters(71, 72, 73), updated: '2026-05-07', tags: ['Tea'], words: '2,345' };
    const ids = work => work.chapters.map(({ id }) => id);

    // What the update needs to announce the new chapter: the work as it is stored by now.
    test.each([
      ['page of before', WORK],
      ['page that is older still', { ...WORK, chapters: chapters(71) }],
      ['page that shows nothing', { ...WORK, unrevealed: true }],
      ['page that calls it complete', { ...WORK, planned: 2 }],
    ])('its new chapter stays, whatever a %s says, and no visit is left', async (_, older) => {
      for (const showChapterDate of [false, true]) {
        await start({ work: WORK, settings: { showChapterDate } });
        await openWork();
        ao3.olderForGuests = () => older;
        const seen = openWhile(FIRST, NOW);
        const found = await update();
        expect(found).toMatchObject({ currentChapter: 3, tags: ['Some Fandom', 'Tea'], words: 2345 });
        expect(ids(found)).toEqual([71, 72, 73]);
        expect(await library()).toEqual(seen());
        // The visit is the reader's own.
        expect(ao3.sinceThen()).toEqual({ asked: showChapterDate ? [FIRST, AS_READER, INDEX_AS_READER] : [FIRST, AS_READER], visits: 1 });
      }
    });

    test('its new chapter stays, too, while the check waits for the index', async () => {
      await start({ work: WORK, settings: { showChapterDate: true } });
      await openWork();
      ao3.olderForGuests = address => (address.includes('/navigate') ? { ...WORK, chapters: chapters(71) } : WORK);
      const seen = openWhile(INDEX, NOW);
      expect(ids(await update())).toEqual([71, 72, 73]);
      expect(await library()).toEqual(seen());
      expect(ao3.sinceThen()).toEqual({ asked: [FIRST, INDEX, AS_READER, INDEX_AS_READER], visits: 1 });
    });

    test('a work from a list has the chapters that the reader was shown', async () => {
      await start({ work: WORK });
      await addFromList(2);
      ao3.olderForGuests = () => WORK;
      const seen = openWhile(INDEX, NOW);
      expect(ids(await update())).toEqual([71, 72, 73]);
      expect(await library()).toEqual(seen());
      expect(ao3.sinceThen()).toEqual({ asked: [INDEX, AS_READER], visits: 1 });
    });

    test('a page with the session is overtaken in the same way', async () => {
      await start({ work: { ...WORK, membersOnly: true } });
      await openWork();
      await update();
      ao3.sinceThen();
      const seen = openWhile(AS_READER, { ...NOW, membersOnly: true });
      expect(ids(await update())).toEqual([71, 72, 73]);
      expect(await library()).toEqual(seen());
      expect(ao3.sinceThen().asked).toEqual([AS_READER, AS_READER]);
    });

    test.each([
      ['tags and words', WORK, { ...NOW, chapters: WORK.chapters }],
      ['a chapter that the author has taken away', { ...WORK, chapters: chapters(71, 72, 73) }, WORK],
      ['the second chapter, which gives the first its id', { ...ONE, planned: '?' }, WORK],
    ])('what the reader saw of %s stays', async (_, before, now) => {
      await start({ work: before });
      await openWork();
      ao3.olderForGuests = () => before;
      const seen = openWhile(before.chapters.length === 1 ? WHOLE : FIRST, now);
      expect(await update()).toMatchObject(seen());
      expect(await library()).toEqual(seen());
    });

    test('a chapter that the check alone was shown is found', async () => {
      await start({ work: NOW });
      ao3.work = WORK;
      await openWork();
      ao3.work = NOW;
      openWhile(FIRST, WORK);
      expect(await update()).toMatchObject({ currentChapter: 3 });
      expect(ids(await library())).toEqual([71, 72, 73]);
      expect(ao3.sinceThen()).toEqual({ asked: [FIRST, AS_READER], visits: 1 });
    });

    // The chapters are stored first, and how many there are after them.
    test('the check waits until the work is stored', async () => {
      await start({ work: WORK });
      await openWork();
      ao3.olderForGuests = () => WORK;
      const add = app.works.add.bind(app.works);
      let opening;
      ao3.meanwhile = async request => {
        if (request !== FIRST) return;
        ao3.work = NOW;
        await new Promise(isStoring => {
          app.works.add = async work => {
            isStoring();
            await new Promise(resolve => setTimeout(resolve, 20));
            return add(work);
          };
          opening = app.fetchWork('7', app.works, app.chapters, true);
        });
      };
      expect(await update()).toMatchObject({ currentChapter: 3 });
      await opening;
      expect(await library()).toMatchObject({ currentChapter: 3, tags: ['Some Fandom', 'Tea'] });
      expect(ids(await library())).toEqual([71, 72, 73]);
    });
  });

  describe('the text of a chapter to download', () => {
    const SECOND = '/works/7/chapters/72?view_adult=true';

    test('comes without a visit', async () => {
      await start({ work: WORK });
      expect(await download(72)).toContain(text(72));
      expect(ao3.sinceThen()).toEqual({ asked: [`guest ${SECOND}`], visits: 0 });
    });

    test('comes with the session while nobody is known to be logged in', async () => {
      await start({ work: WORK, account: null });
      expect(await download(72)).toContain(text(72));
      expect(ao3.sinceThen().asked).toEqual([`session ${SECOND}`]);
    });

    test('of a work for members comes with the session, and the next one at once', async () => {
      await start({ work: { ...WORK, membersOnly: true } });
      expect(await download(72)).toContain(text(72));
      expect(ao3.sinceThen()).toEqual({ asked: platform === 'ios' ? [`guest ${SECOND}`] : [`guest ${SECOND}`, `session ${SECOND}`], visits: 1 });
      expect(await download(71)).toContain(text(71));
      expect(ao3.sinceThen().asked).toEqual(['session /works/7/chapters/71?view_adult=true']);
    });

    test('that is the only one comes without a visit', async () => {
      for (const planned of [1, '?']) {
        await start({ work: { ...ONE, planned } });
        expect(await download(-7)).toContain(text(71));
        expect(ao3.sinceThen()).toEqual({ asked: [WHOLE], visits: 0 });
      }
    });

    // The page for a guest is that of the whole work then.
    test('that was the only one is not the text of them all', async () => {
      for (const membersOnly of [false, true]) {
        await start({ work: { ...WORK, membersOnly } });
        const saved = await download(-7);
        expect(saved).toContain(text(71));
        expect(saved).not.toContain(text(72));
        expect(ao3.sinceThen().asked).toEqual([WHOLE, AS_READER]);
      }
      // The oldest is the one, wherever it stands now.
      await start({ work: { ...WORK, chapters: chapters(72, 71) } });
      expect(await download(-7)).toContain(text(71));
      expect(ao3.sinceThen().asked).toEqual([WHOLE, AS_READER, FIRST]);
    });

    // Such an account has no menu of the chapters on the page, but the text of them all.
    test('that was the only one is not the text of them all for an account that sees whole works', async () => {
      for (const [now, isAuthor] of [[chapters(71, 72)], [chapters(72, 71)], [[chapters(71)[0], { ...chapters(72)[0], draft: true }], true]]) {
        await start({ work: { ...WORK, chapters: now }, account: { wholeWork: true, isAuthor } });
        const read = await app.fetchChapter('7', -7);
        const askedToRead = ao3.sinceThen().asked;
        const saved = await app.fetchChapter('7', -7, true);
        for (const [html] of [read, saved]) {
          expect(html).toContain(text(71));
          expect(html).not.toContain(text(72));
        }
        expect(askedToRead).toEqual([AS_READER, FIRST.replace('guest', 'session')]);
        // A guest is shown no draft: to him it is the only one still.
        expect(ao3.sinceThen().asked).toEqual(isAuthor ? [WHOLE] : [WHOLE, AS_READER, FIRST]);
      }
      // While it is the only one, its page is enough.
      for (const planned of [1, '?']) {
        await start({ work: { ...ONE, planned }, account: { wholeWork: true } });
        expect((await app.fetchChapter('7', -7))[0]).toContain(text(71));
        expect(ao3.sinceThen().asked).toEqual([AS_READER]);
      }
    });

    // AO3 leads on to the first chapter then, without "view_adult": for adults its notice could come in between. On iOS
    // the cookies of the reader are with the request from there on, "view_adult" too, since a work was opened.
    test('that the author has taken away is not that of another one', async () => {
      for (const adult of [false, true]) {
        await start({ work: { ...WORK, adult } });
        await openWork();
        expect(await download(79)).toBeUndefined();
        expect(ao3.sinceThen()).toEqual({
          asked: ['guest /works/7/chapters/79?view_adult=true'], visits: platform === 'ios' ? 1 : 0,
        });
      }
    });

    // AO3 leads to all of the work then, which can be too long to come in time. That alone would be no reason to give up.
    describe('that does not come in time, for an account that sees whole works,', () => {
      const late = id => (who, address) => (address.includes(`/chapters/${id}?`) && !(who === 'guest' && platform === 'android') ? tooSlow(address) : undefined);
      const session = id => `session /works/7/chapters/${id}?view_adult=true`;
      const guest = id => `guest /works/7/chapters/${id}?view_adult=true`;

      test('is none any more where the index lacks it', async () => {
        await start({ work: { ...WORK, membersOnly: true }, account: { wholeWork: true } });
        ao3.instead = late(79);
        expect(await download(79)).toBeUndefined();
        expect(ao3.sinceThen()).toEqual({
          asked: platform === 'ios' ? [guest(79), INDEX_AS_READER] : [guest(79), session(79), INDEX_AS_READER], visits: 0,
        });
        // For everybody: on Android a guest is led to the first chapter.
        await start({ work: WORK, account: { wholeWork: true } });
        ao3.instead = late(79);
        expect(await download(79)).toBeUndefined();
        expect(ao3.sinceThen().asked).toEqual(platform === 'ios' ? [guest(79), INDEX_AS_READER] : [guest(79)]);
      });

      // The index that AO3 keeps for guests can be older than the chapter.
      test('is tried again where the index has it', async () => {
        await start({ work: { ...WORK, membersOnly: true }, account: { wholeWork: true } });
        ao3.olderForGuests = address => (address.includes('/navigate') ? { ...WORK, chapters: chapters(71) } : null);
        ao3.instead = late(72);
        for (let i = 0; i < 2; i++) await expect(download(72)).rejects.toMatchObject({ name: 'TimeoutError' });
        expect(ao3.sinceThen().asked.slice(-2)).toEqual([platform === 'ios' ? guest(72) : session(72), INDEX_AS_READER]);
      });

      test('costs no index without an account, for which AO3 has no such page', async () => {
        await start({ work: WORK, account: null });
        ao3.instead = (who, address) => tooSlow(address);
        await expect(download(72)).rejects.toMatchObject({ name: 'TimeoutError' });
        expect(ao3.sinceThen().asked).toEqual([session(72)]);
      });

      test('costs no index where the address leads to no long page, nor where the reader waits for it', async () => {
        await start({ work: WORK, account: { wholeWork: true } });
        ao3.instead = (who, address) => tooSlow(address);
        await expect(app.fetchChapter('7', 72)).rejects.toMatchObject({ name: 'TimeoutError' });
        expect(ao3.sinceThen().asked).toEqual([session(72)]);
        if (platform === 'ios') return;
        await expect(download(72)).rejects.toMatchObject({ name: 'TimeoutError' });
        expect(ao3.sinceThen().asked).toEqual([guest(72)]);
      });
    });

    // Without a menu, the page itself says which chapter it shows, if any.
    test.each([
      ['one is left', { ...ONE, planned: '?' }, {}],
      ['one is left and no more are to come', ONE, {}],
      ['one is left, for an account that sees whole works', { ...ONE, planned: '?' }, { wholeWork: true }],
      ['the account sees whole works', WORK, { wholeWork: true }],
    ])('that the author has taken away is not that of another one where %s', async (_, work, account) => {
      await start({ work, account });
      await openWork();
      expect(await app.fetchChapter('7', 79)).toBeNull();
      expect(ao3.sinceThen().asked).toEqual(['session /works/7/chapters/79?view_adult=true']);
      expect(await download(79)).toBeUndefined();
      expect(ao3.sinceThen().asked).toEqual(['guest /works/7/chapters/79?view_adult=true']);
      // The one that is there comes by its number.
      expect((await app.fetchChapter('7', 71))[0]).toContain(text(71));
      expect(await download(71)).toContain(text(71));
      expect(ao3.sinceThen().asked).toEqual([FIRST.replace('guest', 'session'), FIRST]);
    });

    describe("has the creator's style as the reader has it", () => {
      const STYLE = '#workskin .letter { color: red; }';
      const STYLED = { ...WORK, style: STYLE };
      const read = async () => {
        const [, css] = await app.fetchChapter('7', 71);
        ao3.sinceThen();
        return css;
      };
      const stylesOf = async id => (await app.fetchChapter('7', id, true))[1];

      test('for an account that hides them, and again for one that no longer does', async () => {
        await start({ work: STYLED, account: { hidesStyles: true } });
        expect(await read()).toBe('');
        expect(await stylesOf(72)).toBe('');
        expect(ao3.sinceThen()).toEqual({ asked: [`guest ${SECOND}&style=disable`], visits: 0 });

        ao3.account = {};
        expect(await read()).toContain(STYLE);
        expect(await stylesOf(72)).toContain(STYLE);
        expect(ao3.sinceThen()).toEqual({ asked: [`guest ${SECOND}`], visits: 0 });
      });

      test('for the only chapter, too', async () => {
        await start({ work: { ...ONE, style: STYLE }, account: { hidesStyles: true } });
        await read();
        expect(await stylesOf(-7)).toBe('');
        expect(ao3.sinceThen().asked).toEqual([`${WHOLE}&style=disable`]);
      });

      test('where the page has to come with the session: that follows the account by itself', async () => {
        await start({ work: { ...STYLED, membersOnly: true }, account: { hidesStyles: true } });
        await read();
        expect(await stylesOf(72)).toBe('');
        ao3.sinceThen();
        expect(await stylesOf(71)).toBe('');
        expect(ao3.sinceThen().asked).toEqual(['session /works/7/chapters/71?view_adult=true']);
      });

      test('and a work without one, or a page for a guest, says nothing about the account', async () => {
        await start({ work: STYLED, account: { hidesStyles: true } });
        await read();
        ao3.work = WORK;
        await read();
        ao3.work = STYLED;
        // Logged out: the app asks as before, and the page has the style.
        Object.assign(mockPhone, { lastLogin: null });
        ao3.account = null;
        expect(await read()).toContain(STYLE);
        expect(await stylesOf(72)).toContain(STYLE);
        expect(ao3.sinceThen().asked).toEqual([`session ${SECOND}`]);
        // The same reader again.
        Object.assign(mockPhone, { lastLogin: loggedInAgo(HOUR) });
        ao3.account = { hidesStyles: true };
        expect(await stylesOf(72)).toBe('');
      });
    });
  });
});

describe('the pause and the bot check', () => {
  const CHECK = '<script>window._cf_chl_opt={}</script>';
  const botCheck = () => JSON.parse(mockPhone.storage.get('cf_domains') ?? '{}')['archiveofourown.org'];
  beforeEach(async () => {
    mockPhone.platform = 'android';
    await start({ work: WORK });
    await openWork();
  });

  test('while the check is on, requests go out as before', async () => {
    mockPhone.storage.set('cf_domains', JSON.stringify({ 'archiveofourown.org': Date.now() + 24 * HOUR }));
    await update();
    expect(ao3.sinceThen()).toEqual({ asked: [AS_READER], visits: 1 });
    mockPhone.storage.set('cf_domains', 'not to be read');
    await update();
    expect(ao3.sinceThen().asked).toEqual([AS_READER]);
  });

  test.each([
    ['a check', () => CHECK],
    ['a check sent as a 403', () => refused(403, CHECK)],
    ['a check sent as a 503', () => refused(503, CHECK)],
  ])('%s for guests alone: the reader still gets the page, and for an hour at once', async (_, answer) => {
    ao3.instead = who => (who === 'guest' ? answer() : undefined);
    await expect(update()).resolves.toMatchObject({ title: 'A Title' });
    expect(ao3.sinceThen()).toEqual({ asked: [FIRST, AS_READER], visits: 1 });
    await update();
    expect(ao3.sinceThen().asked).toEqual([AS_READER]);
    // The reader's own requests are not sent through the WebView for this.
    expect(botCheck()).toBeUndefined();
    const now = Date.now();
    jest.spyOn(Date, 'now').mockReturnValue(now + HOUR + 1);
    ao3.instead = () => undefined;
    await update();
    expect(ao3.sinceThen().asked).toEqual([FIRST]);
  });

  test('a check for the reader, too, fails and is on from then, as before', async () => {
    ao3.instead = () => refused(403, CHECK);
    await expect(update()).rejects.toMatchObject({ name: 'CloudflareBlockedError' });
    expect(ao3.sinceThen().asked).toEqual([FIRST, AS_READER]);
    expect(botCheck()).toBeGreaterThan(Date.now());
  });

  test('the second request for a page keeps the distance of any other', async () => {
    ao3.work = { ...WORK, membersOnly: true };
    const waited = [];
    ao3.instead = () => { waited.push(mockPhone.sleeps.reduce((sum, ms) => sum + ms, 0)); };
    await update();
    expect(ao3.sinceThen().asked).toEqual([FIRST, AS_READER]);
    expect(waited[1] - waited[0]).toBe(BULK_GAP_MS);
  });

  test.each([
    ['guest', [FIRST, FIRST, AS_READER]],
    ['session', [FIRST, AS_READER, AS_READER]],
  ])('a 429 for the %s: the pause holds, and that request is sent once more', async (stopped, asked) => {
    ao3.work = { ...WORK, membersOnly: true };
    let refusedAt;
    const waited = [];
    ao3.instead = who => {
      if (refusedAt !== undefined) waited.push(mockPhone.sleeps.slice(refusedAt).reduce((sum, ms) => sum + ms, 0));
      if (who !== stopped || refusedAt !== undefined) return undefined;
      refusedAt = mockPhone.sleeps.length;
      return refused(429, 'Retry later', { 'Retry-After': '40' });
    };
    await expect(update()).resolves.toMatchObject({ title: 'A Title' });
    expect(ao3.sinceThen().asked).toEqual(asked);
    expect(waited[0]).toBeGreaterThanOrEqual(40 * 1000);
  });

  test.each([
    ['a timeout', () => Object.assign(new Error('Request timed out'), { name: 'TimeoutError' })],
    ['no network', () => new TypeError('Network request failed')],
    ['a work that is gone', () => refused(404)],
    ['a page that AO3 itself refuses', () => refused(403, '<h1>Forbidden</h1>')],
    ['an AO3 that has too much to do', () => refused(503, '<h1>Busy</h1>')],
  ])('%s is no reason to ask again', async (_, answer) => {
    const error = answer();
    ao3.instead = () => error;
    await expect(update()).rejects.toBe(error);
    expect(ao3.sinceThen().asked).toEqual([FIRST]);
  });
});

describe("the reader's login", () => {
  const settled = () => new Promise(resolve => setImmediate(resolve));
  const DAY = 24 * HOUR;
  beforeEach(() => { mockPhone.platform = 'android'; });

  test('does not end by a page for a guest, however long ago it was, but by one for the reader', async () => {
    await start({ work: WORK });
    await openWork();
    mockPhone.lastLogin = loggedInAgo(15 * DAY);
    await update();
    await download(72);
    await settled();
    expect(ao3.sinceThen().asked).toEqual([FIRST, 'guest /works/7/chapters/72?view_adult=true']);
    expect(mockPhone).toMatchObject({ isEnded: false, lastLogin: expect.stringMatching(/^2/) });

    // AO3 has forgotten the session.
    ao3.account = null;
    await app.getUrl('https://archiveofourown.org/works/7?view_adult=true');
    await settled();
    expect(mockPhone).toMatchObject({ isEnded: true, lastLogin: null });
  });

  test('that has ended shows at a work for members', async () => {
    await start({ work: { ...WORK, membersOnly: true } });
    await openWork();
    mockPhone.lastLogin = loggedInAgo(15 * DAY);
    ao3.account = null;
    await expect(update()).resolves.toBeNull();
    await settled();
    expect(mockPhone.isEnded).toBe(true);
    expect((await library()).chapters).toHaveLength(2);
  });

  test('is renewed by a page for the reader alone', async () => {
    await start({ work: { ...WORK, membersOnly: true } });
    mockPhone.platform = 'ios';
    ao3 = mockPhone.ao3 = fakeAo3({ work: ao3.work, account: {}, platform: 'ios' });
    const at = mockPhone.lastLogin;
    // Signed in, but the cookies that came with it were not stored.
    await download(71);
    await settled();
    expect(ao3.sinceThen().visits).toBe(1);
    expect(mockPhone.lastLogin).toBe(at);
    await download(72);
    await settled();
    expect(mockPhone.lastLogin).toBe('renewed');
  });

  test('under way: requests go out as before', async () => {
    await start({ work: WORK });
    mockPhone.loginStamp = null;
    await download(72);
    expect(ao3.sinceThen().asked).toEqual(['session /works/7/chapters/72?view_adult=true']);
  });

  test('counts as it is when the request has its turn', async () => {
    await start({ work: WORK });
    const first = download(71);
    const second = download(72);
    ao3.instead = () => {
      mockPhone.lastLogin = null;
      ao3.instead = () => undefined;
    };
    expect(await Promise.all([first, second])).toEqual([expect.stringContaining(text(71)), expect.stringContaining(text(72))]);
    expect(ao3.sinceThen().asked).toEqual([FIRST, 'session /works/7/chapters/72?view_adult=true']);
  });

  test('goes with the requests that are not for a work, as for the bookmarks', async () => {
    await start({ work: WORK });
    ao3.instead = () => '<html></html>';
    await app.getUrl('https://archiveofourown.org/users/me/bookmarks', true);
    expect(ao3.sinceThen().asked).toEqual(['session /users/me/bookmarks']);
  });
});
