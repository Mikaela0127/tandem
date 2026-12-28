// What the app's own requests for a work do when a guest is refused it. As in guestRequests.test.js they meet AO3's rules
// (helpers/fakeAo3.js), and the library is a real SQLite file.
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
jest.mock('../../main/web/WebviewFetcher', () => ({}));
jest.mock('../../main/storage/Credentials', () => ({
  getLastLogin: async () => new Date().toISOString(),
  setLastLogin: async () => {},
}));
jest.mock('../../main/web/account/login', () => ({ isLoginInProgress: () => false, loginStamp: () => 0 }));
jest.mock('../../main/web/account/logout', () => ({}));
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

/** Someone is logged in, and the work is in the library as they have opened it. */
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
  };
  await app.fetchWork('7', app.works, app.chapters);
  ao3.sinceThen();
}
/** The library update looks at the work. */
const update = () => app.fetchWork('7', app.works, app.chapters, true, false, true, { rethrow: true });

beforeEach(() => {
  for (const how of ['log', 'warn', 'error']) jest.spyOn(console, how).mockImplementation(() => {});
  jest.spyOn(Date, 'now').mockReturnValue(Date.now());
});
afterEach(() => jest.restoreAllMocks());

// Cloudflare sends these for a server that it cannot reach for a moment, and for a visitor whom it takes for a bot.
describe('a status that can be an outage or a block', () => {
  const BOTH = [FIRST, AS_READER];
  beforeEach(start);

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
