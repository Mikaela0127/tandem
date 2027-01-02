/* global Response */
// The session cookie on Android, whose store keeps one with a domain beside one without, and sends the older first
// (Chromium's cookie_base.cc, cookie_monster.cc). AO3 sets its own without, renews it with every page, and reads the
// first (session_store.rb, Rack). Up to version 0.1.9 the app stored that of the login with a domain: two weeks later
// AO3 then read a session that had run out. iOS keeps one. The secrets are made up, and nothing goes out.
const mockPhone = { platform: 'android', keychain: new Map(), stored: new Map(), jar: [], written: [] };

jest.mock('react-native', () => ({ Platform: { get OS() { return mockPhone.platform; } } }));
jest.mock('react-native-toast-message', () => ({ show: jest.fn(), hide: jest.fn() }));
jest.mock('i18next', () => ({ t: key => key }));
jest.mock('../../main/app', () => ({ navigationRef: {} }));
jest.mock('../../main/utils/tablet', () => ({ IS_MAC: false }));
jest.mock('../../main/utils/beforeQuit', () => ({ finishBeforeQuit: task => task() }));
jest.mock('../../main/web/userAgent', () => ({ AO3_USER_AGENT: 'test' }));
jest.mock('../../main/web/WebviewFetcher', () => ({}));
jest.mock('ky', () => ({}));
jest.mock('../../main/storage/keychain', () => ({
  ACCESS_CONTROL: {},
  getGenericPassword: async ({ service }) => mockPhone.keychain.get(service) ?? false,
  setGenericPassword: async (username, password, { service }) => void mockPhone.keychain.set(service, { username, password }),
  resetGenericPassword: async ({ service }) => void mockPhone.keychain.delete(service),
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async key => mockPhone.stored.get(key) ?? null,
    setItem: async (key, value) => void mockPhone.stored.set(key, value),
    removeItem: async key => void mockPhone.stored.delete(key),
  },
}));
// A cookie as the line of an answer. One that has run out takes its like away.
const mockStore = line => {
  const [pair, ...rest] = line.split(/; */);
  const [name, value] = pair.split(/=(.*)/s);
  const attributes = Object.fromEntries(rest.map(one => one.split(/=(.*)/s)).map(([key, content]) => [key.toLowerCase(), content]));
  const domain = mockPhone.platform === 'ios' ? undefined : attributes.domain;
  mockPhone.jar = mockPhone.jar.filter(one => one.name !== name || one.domain !== domain);
  if (!(Date.parse(attributes.expires) < Date.now())) mockPhone.jar.push({ name, value, domain });
};
jest.mock('@react-native-cookies/cookies', () => ({
  __esModule: true,
  default: {
    get: async () => Object.fromEntries(mockPhone.jar.map(({ name, value }) => [name, { name, value }])),
    set: async (_url, { name, value, domain }) => mockStore(`${name}=${value}; domain=${domain}`),
    setFromResponse: async (_url, line) => {
      if (mockPhone.refuses) throw new Error('cookies');
      mockPhone.written.push(line);
      mockStore(line);
    },
    clearAll: async () => void (mockPhone.jar = []),
    flush: async () => {},
  },
}));

const SESSION = '_otwarchive_session';
const DAY_0 = 'of the day of the login';
const names = () => mockPhone.jar.map(({ name }) => name).sort();
const sessions = () => mockPhone.jar.filter(({ name }) => name === SESSION).map(({ value }) => value);

/** AO3's front page. */
let ao3;
async function answer(_url, { credentials, headers }) {
  const sent = credentials === 'omit' ? headers.Cookie : mockPhone.jar.map(({ name, value }) => `${name}=${value}`).join('; ');
  const session = new RegExp(`${SESSION}=([^;]*)`).exec(sent)?.[1];
  const reader = ao3.sessions.has(session);
  if (credentials !== 'omit') {
    ao3.count += 1;
    const renewed = `${reader ? 'renewed' : 'guest'} ${ao3.count}`;
    if (reader) ao3.sessions.add(renewed);
    else mockStore('user_credentials=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT');
    mockStore(`${SESSION}=${renewed}; path=/; HttpOnly`);
  }
  return new Response(reader
    ? '<body class="logged-in" ><a href="/users/logout">Log Out</a></body>'
    : '<body class="logged-out" ><a href="/users/login">Log In</a></body>');
}

/** The app, started anew. */
async function start() {
  jest.resetModules();
  const { finishInterruptedLogout } = require('../../main/web/account/logout');
  const { keepLogin, validateCookie } = require('../../main/web/account/login');
  mockPhone.written = [];
  await finishInterruptedLogout();
  return { keepLogin, openAccount: () => validateCookie(DAY_0) };
}

beforeEach(() => {
  for (const how of ['log', 'error']) jest.spyOn(console, how).mockImplementation(() => {});
  Object.assign(mockPhone, { platform: 'android', jar: [], refuses: false });
  mockPhone.keychain.clear();
  mockPhone.stored.clear();
  ao3 = { sessions: new Set([DAY_0]), count: 0 };
  global.fetch = answer;
});
afterEach(() => jest.restoreAllMocks());

/** As AO3 itself stores the session of a login. */
const signedIn = () => {
  mockStore(`${SESSION}=${DAY_0}; path=/; HttpOnly`);
  mockStore('user_credentials=1; path=/');
};

test.each(['android', 'ios'])('on %s a login that is in use lasts longer than its first session', async platform => {
  mockPhone.platform = platform;
  const app = await start();
  signedIn();
  await app.keepLogin(DAY_0);
  expect(await app.openAccount()).toBe(true);
  ao3.sessions.delete(DAY_0);
  expect(await app.openAccount()).toBe(true);
  expect(mockPhone.keychain.has('creds_token')).toBe(true);
  expect(sessions()).toEqual(['renewed 2']);
});

describe('a phone on which an older version stored the session of the login with a domain', () => {
  beforeEach(() => {
    signedIn();
    mockStore(`${SESSION}=${DAY_0}; domain=archiveofourown.org; path=/; secure; httponly`);
    mockStore(`${SESSION}=renewed before; path=/; HttpOnly`);
    ao3.sessions.add('renewed before');
    mockPhone.keychain.set('creds_token', { username: 'ao3_token', password: DAY_0 });
  });

  test('sends only the one that AO3 renews after the next start', async () => {
    expect(sessions()).toEqual([DAY_0, 'renewed before']);
    const app = await start();
    expect(sessions()).toEqual(['renewed before']);
    expect(names()).toEqual([SESSION, 'user_credentials']);
    ao3.sessions.delete(DAY_0);
    expect(await app.openAccount()).toBe(true);
    // No harm in doing it again.
    await start();
    expect(sessions()).toEqual(['renewed 1']);
  });

  test('starts also when the cookies cannot be changed', async () => {
    mockPhone.refuses = true;
    await start();
    expect(sessions()).toHaveLength(2);
  });

  test('has none left after the rest of a logout', async () => {
    mockPhone.stored.set(require('../../main/translation/deviceOnlyKeys').UNFINISHED_LOGOUT_KEY, '1');
    // The cookies are cleared once more after a while.
    jest.useFakeTimers();
    await start();
    jest.useRealTimers();
    expect(mockPhone.jar).toEqual([]);
  });
});

test('on iOS, which keeps one, the start of the app changes no cookie', async () => {
  mockPhone.platform = 'ios';
  signedIn();
  await start();
  expect(mockPhone.written).toEqual([]);
  expect(sessions()).toEqual([DAY_0]);
});
