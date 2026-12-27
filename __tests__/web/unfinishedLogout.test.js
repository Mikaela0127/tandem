// A logout is done when this device holds nothing of the login any more, whatever ends the app in
// between. The keychain, the cookies and the settings here are stand-ins that outlive the app; the
// secrets are made up, and nothing goes to AO3.
const mockDevice = { keychain: new Map(), cookies: new Set(), stored: new Map() };
let mockMac = false;
// What the keychain does when it is asked: 'open', 'refuses' or 'waits' (macOS asks the reader).
let mockLock = 'open';
let mockAsked = 0;
let mockJar = 'open';

jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('i18next', () => ({ t: key => key }));
jest.mock('../../main/utils/tablet', () => ({ get IS_MAC() { return mockMac; } }));
jest.mock('../../main/utils/beforeQuit', () => ({ finishBeforeQuit: task => task() }));
jest.mock('../../main/web/ao3Pace', () => ({ RateLimitedError: class extends Error {} }));
jest.mock('../../main/web/pauseNotice', () => ({ noticeUnlessShown: jest.fn() }));
jest.mock('../../main/web/userAgent', () => ({ AO3_USER_AGENT: 'test' }));
jest.mock('../../main/web/account/fetchAuthenticityToken', () => ({ fetchLoginAuthenticityToken: async () => 'form token' }));
// AO3 takes any password but "wrong", and the system keeps the cookie of its answer.
jest.mock('../../main/web/pacedFetch', () => ({
  pacedFetch: jest.fn(async (url, { body }) => {
    if (body.get('user[password]') === 'wrong') return { url, headers: { get: () => null } };
    mockDevice.cookies.add('new session');
    return { ok: true, url: 'https://archiveofourown.org/users/reader', headers: { get: () => 'x_otwarchive_session=new; path=/' } };
  }),
}));
jest.mock('../../main/storage/keychain', () => {
  const asked = answer => async (...args) => {
    mockAsked += 1;
    if (mockLock === 'waits') await new Promise(() => {});
    if (mockLock === 'refuses') throw new Error('refused');
    return answer(...args);
  };
  return {
    ACCESS_CONTROL: {},
    getGenericPassword: asked(({ service }) => mockDevice.keychain.get(service) ?? false),
    setGenericPassword: asked((username, password, { service }) => void mockDevice.keychain.set(service, { username, password })),
    resetGenericPassword: asked(({ service }) => mockDevice.keychain.delete(service)),
  };
});
jest.mock('@react-native-cookies/cookies', () => ({
  __esModule: true,
  default: {
    set: async (_url, { value }) => void mockDevice.cookies.add(`${value} session`),
    clearAll: async () => {
      if (mockJar === 'refuses') throw new Error('cookies');
      mockDevice.cookies.clear();
    },
    flush: async () => {},
  },
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async key => mockDevice.stored.get(key) ?? null,
    setItem: async (key, value) => void mockDevice.stored.set(key, value),
    removeItem: async key => void mockDevice.stored.delete(key),
  },
}));

const LOGIN = ['creds_token', 'creds_passwd', 'username_only', 'creds_timestamp'];
const signedIn = () => {
  for (const service of LOGIN) mockDevice.keychain.set(service, { username: 'reader', password: 'old' });
  mockDevice.cookies.add('old session');
};
const left = () => [...mockDevice.keychain.keys(), ...mockDevice.cookies];
const turn = () => jest.advanceTimersByTimeAsync(0);
const pass = seconds => jest.advanceTimersByTimeAsync(seconds * 1000);

// Another life of the app: what a module kept in memory is gone, and so are its timers.
const start = async ({ wait = true } = {}) => {
  jest.clearAllTimers();
  jest.resetModules();
  mockAsked = 0;
  const { finishInterruptedLogout, logout } = require('../../main/web/account/logout');
  const { default: login, keepLogin } = require('../../main/web/account/login');
  finishInterruptedLogout();
  if (wait) await turn();
  return { logout, signIn: async password => keepLogin(await login('reader', password)), openScreen: finishInterruptedLogout };
};
const never = () => new Promise(() => {});
const answers = async () => 'signed-out';

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  for (const store of Object.values(mockDevice)) store.clear();
  mockLock = 'open';
  mockJar = 'open';
  mockMac = false;
});
afterEach(() => {
  console.error.mockRestore();
  console.warn.mockRestore();
  jest.useRealTimers();
});

describe('an app that ends in the middle of a logout does the rest at its next start', () => {
  test.each([
    ['while AO3 is told', 'open', never],
    ['between the cookies and the token', 'waits', answers],
  ])('%s', async (_name, lock, sendLogout) => {
    signedIn();
    const { logout } = await start();
    mockLock = lock;
    logout({ sendLogout });
    await pass(1);
    expect(mockDevice.keychain.size).toBe(4);

    mockLock = 'open';
    await start();
    expect(left()).toEqual([]);
    await pass(45);
    // Once is enough.
    signedIn();
    await start();
    expect(left()).toHaveLength(5);
  });

  test('and what an answer that was still on its way brings back goes 45 seconds later', async () => {
    signedIn();
    const { logout } = await start();
    await logout({ sendLogout: answers });
    for (const seconds of [44, 45]) {
      await start();
      mockDevice.cookies.add('old session');
      await pass(seconds);
      expect(left()).toEqual(seconds < 45 ? ['old session'] : []);
    }
    // Then nothing is left to do.
    mockDevice.cookies.add('a cookie');
    await start();
    expect(left()).toEqual(['a cookie']);
  });

  test('also when the cookies could not be cleared then', async () => {
    signedIn();
    const { logout } = await start();
    await logout({ sendLogout: answers });
    mockDevice.cookies.add('old session');
    mockJar = 'refuses';
    await pass(45);
    mockJar = 'open';
    await start();
    expect(left()).toEqual([]);
  });
});

test.each([
  ['a Mac', true],
  ['a phone', false],
])('on %s whose keychain refuses, every start tries again until it takes the login out', async (_name, mac) => {
  mockMac = mac;
  signedIn();
  const { logout } = await start();
  mockLock = 'refuses';
  await expect(logout({ sendLogout: answers })).rejects.toThrow('refused');
  await pass(60);
  expect(left()).toEqual(LOGIN);
  await start();
  await pass(60);
  expect(left()).toEqual(LOGIN);
  // macOS asks the reader each time: once at a start, not for every part of the login.
  if (mac) expect(mockAsked).toBe(1);

  mockLock = 'open';
  await start();
  expect(left()).toEqual([]);
  await pass(60);
  await start();
  expect(mockAsked).toBe(0);
});

describe('a login after the logout', () => {
  test.each([
    ['one that is done', 'open'],
    ['one that the keychain refused', 'refuses'],
  ])('is kept, after %s', async (_name, lock) => {
    signedIn();
    const { logout, signIn } = await start();
    mockLock = lock;
    await logout({ sendLogout: answers }).catch(() => {});
    mockLock = 'open';
    await signIn('right');
    await pass(60);
    expect(mockDevice.keychain.get('creds_token').password).toBe('new');
    expect([...mockDevice.cookies]).toEqual(['new session']);
    await start();
    await pass(60);
    expect(mockDevice.keychain.get('creds_token').password).toBe('new');
    expect([...mockDevice.cookies]).toEqual(['new session']);
  });

  test('that AO3 refuses changes nothing: the next start does what is left', async () => {
    signedIn();
    const { logout, signIn } = await start();
    mockLock = 'refuses';
    await logout({ sendLogout: answers }).catch(() => {});
    await expect(signIn('wrong')).rejects.toThrow('Wrong username or password');
    mockLock = 'open';
    await start();
    expect(left()).toEqual([]);
  });

  test('waits for the start that is still taking the old one out', async () => {
    signedIn();
    const { logout } = await start();
    logout({ sendLogout: never });
    await turn();
    const { signIn } = await start({ wait: false });
    await signIn('right');
    await pass(60);
    expect(left()).toEqual(['creds_token', 'new session']);
  });

  // Android can take the app's screen away and open it again while the scripts go on.
  test('is not taken out when the screen of the app opens a second time meanwhile', async () => {
    signedIn();
    const { logout, signIn, openScreen } = await start();
    await logout({ sendLogout: answers });
    const login = signIn('right');
    for (let i = 0; i < 20; i += 1) {
      openScreen();
      await Promise.resolve();
    }
    await login;
    await pass(60);
    expect(left()).toEqual(['creds_token', 'new session']);
  });
});
