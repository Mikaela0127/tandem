// What the app's own requests for a work do when a guest is refused it: Cloudflare stops the request, or AO3 does not show
// the work yet. As in guestRequests.test.js they meet AO3's rules (helpers/fakeAo3.js), and the library is a real SQLite
// file.
import { fakeAo3, refused } from '../helpers/fakeAo3';
import { phoneDb } from '../helpers/phoneDb';

const mockPhone = { platform: 'android', storage: new Map() };
jest.mock('react-native', () => ({
  Platform: { get OS() { return mockPhone.platform; } },
  DeviceEventEmitter: { emit: () => {} },
}));
jest.mock('ky', () => ({ __esModule: true, default: { get: (...args) => mockPhone.ao3.get(...args) } }));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async key => mockPhone.storage.get(key) ?? null,
    setItem: async (key, value) => { mockPhone.storage.set(key, value); },
    removeItem: async key => { mockPhone.storage.delete(key); },
  },
}));
jest.mock('react-native-sqlite-storage', () => ({
  __esModule: true,
  default: { enablePromise: () => {}, openDatabase: async () => mockPhone.library },
}));
jest.mock('react-native-fs', () => ({ DocumentDirectoryPath: '/doc', exists: async file => file.endsWith('library.db') }));
jest.mock('react-native-toast-message', () => ({}));
jest.mock('i18next', () => ({ t: key => key }));
jest.mock('../../main/app', () => ({ navigationRef: {} }));
jest.mock('../../main/storage/dbPath', () => ({ databasePath: name => `/db/${name}` }));
jest.mock('../../main/storage/jsonSettings', () => ({ getJsonSettings: async () => ({}) }));
jest.mock('../../main/storage/onlyChapter', () => ({ keepOnlyChapter: async () => {} }));
jest.mock('../../main/downloads/DownloadManager', () => ({ processQueue: () => {} }));
jest.mock('../../main/web/WebviewFetcher', () => ({ fetchViaWebView: async url => mockPhone.ao3.webView(url) }));
jest.mock('../../main/storage/Credentials', () => ({
  getLastLogin: async () => new Date().toISOString(),
  getUsername: async () => 'reader',
  setLastLogin: async () => {},
  setCredsToken: async () => {},
}));
jest.mock('../../main/web/account/fetchAuthenticityToken', () => ({}));
jest.mock('../../main/web/account/logout', () => ({ forgetLogout: async () => {} }));
// The real pace, but nobody waits for it.
jest.mock('../../main/web/ao3Pace', () => {
  const real = jest.requireActual('../../main/web/ao3Pace');
  return { ...real, ao3Pacer: real.createPacer({ sleep: async () => {} }) };
});

const HOUR = 60 * 60 * 1000;
const chapters = (...ids) => ids.map(id => ({ id, text: `Text of chapter ${id}, as its author wrote it.` }));
const WORK = { id: '7', title: 'A Title', chapters: chapters(71, 72), adult: true };
const AS_READER = 'session /works/7?view_adult=true';
const FIRST = 'guest /works/7/chapters/71?view_adult=true';

let app;
let ao3;

/** Someone is logged in, and the library is empty. */
async function start() {
  jest.resetModules();
  mockPhone.storage.clear();
  ao3 = mockPhone.ao3 = fakeAo3({ work: WORK, account: {}, platform: mockPhone.platform });
  mockPhone.library = phoneDb();
  const { database } = require('../../main/storage/DatabaseManager');
  const { WorkDAO } = require('../../main/storage/dao/WorkDAO');
  const { ChapterDAO } = require('../../main/storage/dao/ChapterDAO');
  const db = await database.open();
  app = {
    works: new WorkDAO(db),
    chapters: new ChapterDAO(db),
    fetchWork: require('../../main/web/worksScreen/fetchWork').fetchWorkFromWorkID,
    keepLogin: require('../../main/web/account/login').keepLogin,
  };
}
/** The reader opens the work: it is in the library as they see it. */
async function openWork() {
  await app.fetchWork('7', app.works, app.chapters);
  ao3.sinceThen();
}
/** The library update looks at the work. */
const update = () => app.fetchWork('7', app.works, app.chapters, true, false, true, { rethrow: true });
const library = async () => ({ ...(await app.works.get('7')), chapters: await app.chapters.getChaptersForWork('7') });

beforeEach(() => {
  for (const how of ['log', 'warn', 'error']) jest.spyOn(console, how).mockImplementation(() => {});
  jest.spyOn(Date, 'now').mockReturnValue(Date.now());
});
afterEach(() => jest.restoreAllMocks());

// Cloudflare sends these for a server that it cannot reach for a moment, and for a visitor whom it takes for a bot.
describe('a status that can be an outage or a block', () => {
  const BOTH = [FIRST, AS_READER];
  beforeEach(async () => {
    await start();
    await openWork();
  });

  test.each([
    ['once', [525, null], [BOTH, [FIRST]]],
    ['now and then', [520, null, 522, null, 525, null], [BOTH, [FIRST], BOTH, [FIRST], BOTH, [FIRST]]],
  ])('that a guest gets %s sends that one request out with the session', async (_, statuses, asked) => {
    for (const [i, status] of statuses.entries()) {
      ao3.instead = who => (status && who === 'guest' ? refused(status) : undefined);
      await expect(update()).resolves.toMatchObject({ title: 'A Title' });
      expect(ao3.sinceThen()).toEqual({ asked: asked[i], visits: status ? 1 : 0 });
    }
  });

  test('that a guest gets twice in a row is a block: for an hour no page is asked for as one, and then one', async () => {
    ao3.instead = who => (who === 'guest' ? refused(525) : undefined);
    const now = Date.now();
    for (const [later, asked] of [[0, BOTH], [0, BOTH], [0, [AS_READER]], [HOUR + 1, BOTH], [HOUR + 1, [AS_READER]]]) {
      Date.now.mockReturnValue(now + later);
      await update();
      expect(ao3.sinceThen()).toEqual({ asked, visits: 1 });
    }
  });

  test('that the reader gets, too, is an outage: the check fails, and says nothing about guests', async () => {
    const down = refused(522);
    ao3.instead = () => down;
    await expect(update()).rejects.toBe(down);
    expect(ao3.sinceThen().asked).toEqual(BOTH);
    const answers = [refused(522)];
    ao3.instead = () => answers.shift();
    for (const asked of [BOTH, [FIRST]]) {
      await update();
      expect(ao3.sinceThen().asked).toEqual(asked);
    }
  });
});

// The reader's own pages then come through the WebView for an hour, which has room for the check.
describe('a status that can be an outage or a block, on a page that the reader has opened,', () => {
  const page = () => app.fetchWork('7', app.works, app.chapters, true, false, false, { rethrow: true });
  beforeEach(async () => {
    await start();
    await openWork();
    const seen = await ao3.get('https://archiveofourown.org/works/7?view_adult=true', { credentials: 'include' }).text();
    ao3.webView = jest.fn(async () => seen);
    ao3.instead = () => refused(525);
    await page();
    ao3.sinceThen();
    ao3.instead = () => undefined;
  });

  test('says nothing about guests: what the app asks for by itself leaves no visit', async () => {
    const now = Date.now();
    for (const later of [0, HOUR / 2, HOUR - 1, HOUR + 1]) {
      Date.now.mockReturnValue(now + later);
      await update();
      expect(ao3.sinceThen()).toEqual({ asked: [FIRST], visits: 0 });
    }
    // The next page of the reader's comes through the WebView all the same.
    Date.now.mockReturnValue(now);
    await page();
    expect(ao3.webView).toHaveBeenCalledTimes(2);
  });

  test('is a block if guests get it, too: the reader still gets the page', async () => {
    ao3.instead = who => (who === 'guest' ? refused(525) : undefined);
    for (const asked of [[FIRST, AS_READER], [FIRST, AS_READER], [AS_READER]]) {
      await expect(update()).resolves.toMatchObject({ title: 'A Title' });
      expect(ao3.sinceThen()).toEqual({ asked, visits: 1 });
    }
  });
});

describe.each(['android', 'ios'])('a work that its author has put into a collection that is not revealed yet, on %s', platform => {
  const HIDDEN = { ...WORK, unrevealed: true };
  const LONGER = { ...WORK, chapters: chapters(71, 72, 73) };
  beforeEach(async () => {
    mockPhone.platform = platform;
    await start();
  });

  test('is asked for with the session once, and has its new chapter as soon as it is revealed', async () => {
    await openWork();
    const before = await library();
    ao3.work = HIDDEN;
    for (const seen of [{ asked: [FIRST, AS_READER], visits: 1 }, { asked: [FIRST], visits: 0 }, { asked: [FIRST], visits: 0 }]) {
      await expect(update()).resolves.toBeNull();
      expect(ao3.sinceThen()).toEqual(seen);
    }
    expect(await library()).toEqual(before);
    ao3.work = LONGER;
    expect(await update()).toMatchObject({ currentChapter: 3 });
    expect(ao3.sinceThen()).toEqual({ asked: [FIRST], visits: 0 });
    // The next time that it is hidden is a new one.
    ao3.work = HIDDEN;
    await update();
    expect(ao3.sinceThen().asked).toEqual([FIRST, AS_READER]);
  });

  // Its authors, those they have invited, and who runs the collection.
  test('is checked as before for those who are shown it all the same, also after a login', async () => {
    await openWork();
    ao3.work = HIDDEN;
    await update();
    await app.keepLogin('token');
    ao3.sinceThen();
    ao3.olderForGuests = () => HIDDEN;
    for (const now of [LONGER, { ...WORK, chapters: chapters(71, 72, 73, 74) }]) {
      ao3.work = now;
      expect(await update()).toMatchObject({ currentChapter: now.chapters.length });
      expect(ao3.sinceThen().asked).toEqual([FIRST, AS_READER]);
    }
  });

  // On iOS the guest's request comes back from the login page as the reader's own.
  test.each([
    ['two chapters', WORK],
    ['one so far', { ...WORK, chapters: chapters(71), planned: '?' }],
  ])('and that is for members leaves one visit at a check: %s', async (_, work) => {
    ao3.work = work;
    await openWork();
    ao3.work = { ...HIDDEN, membersOnly: true };
    for (let i = 0; i < 2; i++) {
      await expect(update()).resolves.toBeNull();
      expect(ao3.sinceThen().visits).toBe(1);
    }
    ao3.work = { ...LONGER, membersOnly: true };
    expect(await update()).toMatchObject({ currentChapter: 3 });
  });

  // From its index AO3 leads to the front page, and a guest from that of a work for members, too.
  test('before the app has seen its chapters is found when it is revealed, also if it is for members', async () => {
    await app.works.add({ id: '7', title: 'A Title', author: 'someone', currentChapter: 2, chapterCount: '?' });
    ao3.work = { ...HIDDEN, membersOnly: true };
    await expect(update()).resolves.toBeNull();
    ao3.work = { ...WORK, membersOnly: true };
    expect(await update()).toMatchObject({ currentChapter: 2 });
    expect((await library()).chapters).toHaveLength(2);
  });
});
