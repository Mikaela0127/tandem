// What the app asks of AO3 for a work by itself, in the library update and for downloads, and what that leaves there:
// AO3 counts every page of a work that it gives to a logged-in reader as a visit, with its time. Here the requests
// meet AO3's rules (helpers/fakeAo3.js) and the library is a real SQLite file.
import { fakeAo3 } from '../helpers/fakeAo3';
import { phoneDb } from '../helpers/phoneDb';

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
    fetchChapter: require('../../main/web/worksScreen/fetchChapter').fetchChapter,
  };
}

const download = async id => (await app.fetchChapter('7', id, true))?.[0];

beforeEach(() => {
  for (const how of ['log', 'warn', 'error']) jest.spyOn(console, how).mockImplementation(() => {});
  // Where a page has no date for a chapter, it gets the time of the request.
  jest.spyOn(Date, 'now').mockReturnValue(Date.now());
});
afterEach(() => jest.restoreAllMocks());

const AS_READER = 'session /works/7?view_adult=true';
const FIRST = 'guest /works/7/chapters/71?view_adult=true';
const WHOLE = 'guest /works/7?view_adult=true&view_full_work=true';

describe.each(['android', 'ios'])('on %s', platform => {
  beforeEach(() => { mockPhone.platform = platform; });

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

    // AO3 leads on to the first chapter then, without "view_adult": for adults its notice comes in between.
    test('that the author has taken away is not that of another one', async () => {
      const GONE = '/works/7/chapters/79?view_adult=true';
      for (const [adult, asked] of [[false, [`guest ${GONE}`]], [true, [`guest ${GONE}`, `session ${GONE}`]]]) {
        await start({ work: { ...WORK, adult } });
        expect(await download(79)).toBeUndefined();
        expect(ao3.sinceThen().asked).toEqual(asked);
      }
    });
  });
});

describe("the reader's login", () => {
  const settled = () => new Promise(resolve => setImmediate(resolve));
  beforeEach(() => { mockPhone.platform = 'android'; });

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
