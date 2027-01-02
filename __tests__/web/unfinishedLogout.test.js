// A logout is done when this device holds nothing of the login any more, whatever ends the app in
// between. The keychain, the cookies and the settings here are stand-ins that outlive the app; the
// secrets are made up, and nothing goes to AO3.
const mockDevice = { keychain: new Map(), cookies: new Set(), stored: new Map() };
let mockMac = false;
// What the keychain does when it is asked: 'open', 'refuses' or 'waits' (macOS asks the reader).
let mockLock = 'open';
let mockAsked = 0;
// How long it takes, in milliseconds.
let mockTime = 0;
let mockJar = 'open';
let mockStorage = 'open';
// What becomes of AO3's answer to a login that it takes.
let mockAnswer = 'comes';

jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('i18next', () => ({ t: key => key }));
jest.mock('../../main/utils/tablet', () => ({ get IS_MAC() { return mockMac; } }));
jest.mock('../../main/utils/beforeQuit', () => ({ finishBeforeQuit: task => task() }));
jest.mock('../../main/web/ao3Pace', () => ({ RateLimitedError: class extends Error {} }));
jest.mock('../../main/web/pauseNotice', () => ({ noticeUnlessShown: jest.fn() }));
jest.mock('../../main/web/userAgent', () => ({ AO3_USER_AGENT: 'test' }));
// Who is signed in is shown no form.
jest.mock('../../main/web/account/fetchAuthenticityToken', () => ({
  fetchLoginAuthenticityToken: async () => {
    if (mockDevice.cookies.size) throw 'already logged in.';
    return 'form token';
  },
}));
// AO3 takes any password but "wrong", and the system keeps the cookie of its answer.
jest.mock('../../main/web/pacedFetch', () => ({
  pacedFetch: jest.fn(async (url, { body }) => {
    if (body.get('user[password]') === 'wrong') return { url, headers: { get: () => null } };
    mockDevice.cookies.add('new session');
    if (mockAnswer === 'is lost') throw new TypeError('Network request failed');
    const session = mockAnswer === 'shows no session' ? null : 'x_otwarchive_session=new; path=/';
    const ok = mockAnswer !== 'is an error';
    return { ok, url: 'https://archiveofourown.org/users/reader', headers: { get: () => ok && session } };
  }),
}));
jest.mock('../../main/storage/keychain', () => {
  const asked = answer => async (...args) => {
    mockAsked += 1;
    if (mockTime) await new Promise(done => setTimeout(done, mockTime));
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
    // One without a value takes a cookie away that this phone does not have.
    setFromResponse: async (_url, line) => {
      const value = /=([^;]*)/.exec(line)[1];
      if (value) mockDevice.cookies.add(`${value} session`);
    },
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
    removeItem: async key => {
      if (mockStorage === 'refuses') throw new Error('storage');
      mockDevice.stored.delete(key);
    },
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
  const { default: login, handleLogin, keepLogin } = require('../../main/web/account/login');
  finishInterruptedLogout();
  if (wait) await turn();
  return {
    logout,
    signIn: async password => keepLogin((await login('reader', password)).token),
    signInAgain: () => handleLogin('reader', 'right'),
    openScreen: finishInterruptedLogout,
  };
};
const never = () => new Promise(() => {});
const answers = async () => 'signed-out';

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  for (const store of Object.values(mockDevice)) store.clear();
  mockLock = 'open';
  mockTime = 0;
  mockJar = 'open';
  mockStorage = 'open';
  mockAnswer = 'comes';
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

// Android starts the app for the check of the library, and may open its screen much later in the same run.
describe('the screen of the app that opens later in the same run', () => {
  test.each([['a phone', false], ['a Mac', true]])('tries again what the start could not do, but macOS does not ask twice: %s', async (_name, mac) => {
    mockMac = mac;
    signedIn();
    const { logout } = await start();
    logout({ sendLogout: never });
    await turn();
    mockLock = 'refuses';
    const { openScreen } = await start();
    mockLock = 'open';
    openScreen();
    await turn();
    expect(left()).toEqual(mac ? LOGIN : []);
  });

  test('does the rest of a logout that was refused before', async () => {
    signedIn();
    const { logout, openScreen } = await start();
    mockLock = 'refuses';
    await logout({ sendLogout: answers }).catch(() => {});
    mockLock = 'open';
    openScreen();
    await turn();
    expect(left()).toEqual([]);
  });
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

  test('that AO3 refuses keeps nothing of what a late answer brings back', async () => {
    signedIn();
    const { logout, signIn } = await start();
    await logout({ sendLogout: answers });
    await expect(signIn('wrong')).rejects.toThrow('Wrong username or password');
    mockDevice.cookies.add('old session');
    await pass(45);
    expect(left()).toEqual([]);
  });

  // From the notice that the old one has ended, while the form is filled in, too.
  test('is kept when another one fails meanwhile', async () => {
    signedIn();
    const { logout, signIn, signInAgain } = await start();
    mockLock = 'refuses';
    await logout({ sendLogout: answers }).catch(() => {});
    mockLock = 'open';
    const kept = signInAgain();
    await expect(signIn('wrong')).rejects.toBeTruthy();
    await kept;
    await pass(60);
    expect([...mockDevice.cookies]).toEqual(['new session']);
  });

  test.each([['a phone', false], ['a Mac', true]])('waits for the start that is still taking the old one out: %s', async (_name, mac) => {
    signedIn();
    const { logout } = await start();
    logout({ sendLogout: never });
    await turn();
    mockMac = mac;
    mockTime = 200;
    const { signIn } = await start({ wait: false });
    const login = signIn('right');
    await pass(60);
    await login;
    expect(left()).toEqual(['creds_token', 'new session']);
  });

  test('waits for a logout under way', async () => {
    signedIn();
    const { logout, signIn } = await start();
    const out = logout({ sendLogout: () => new Promise(done => setTimeout(done, 3000, 'signed-out')) });
    await pass(1);
    const login = signIn('right');
    await pass(60);
    await Promise.all([out, login]);
    expect(left()).toEqual(['creds_token', 'new session']);
  });

  test('is kept when it comes from the notice that the old one has ended', async () => {
    signedIn();
    const { logout, signInAgain } = await start();
    await logout({ sendLogout: answers });
    await signInAgain();
    await pass(60);
    await start();
    expect(mockDevice.keychain.get('creds_token').password).toBe('new');
  });

  test('counts as failed when the mark of the logout stays: the next start would take it out', async () => {
    signedIn();
    const { logout, signIn } = await start();
    await logout({ sendLogout: answers });
    mockStorage = 'refuses';
    await expect(signIn('right')).rejects.toThrow('storage');
    expect(left()).toEqual([]);
    mockStorage = 'open';
    await signIn('right');
    expect(left()).toEqual(['creds_token', 'new session']);
  });

  // Android can take the app's screen away and open it again while the scripts go on.
  test.each([['done', 'open'], ['refused', 'refuses']])('is not taken out when the screen of the app opens a second time meanwhile: %s', async (_name, lock) => {
    signedIn();
    const { logout, signIn, openScreen } = await start();
    mockLock = lock;
    await logout({ sendLogout: answers }).catch(() => {});
    mockLock = 'open';
    for (const service of LOGIN) mockDevice.keychain.delete(service);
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

// The notice that the old one has ended can be answered while the page Account still offers to log out.
test('a login that is under way when the reader logs out is not kept', async () => {
  signedIn();
  const { logout, signInAgain } = await start();
  mockDevice.cookies.clear();
  const { pacedFetch } = require('../../main/web/pacedFetch');
  const answer = pacedFetch.getMockImplementation();
  pacedFetch.mockImplementationOnce(async (...request) => {
    await new Promise(done => setTimeout(done, 5000));
    return answer(...request);
  });
  const login = signInAgain().catch(() => 'failed');
  await pass(1);
  await logout({ sendLogout: answers });
  await pass(5);
  expect(await login).toBe('failed');
  expect(left()).toEqual([]);
});

// AO3 shows its form to nobody who is signed in: with its cookie left here every further try would fail.
describe('a login that AO3 takes, but that fails here', () => {
  test.each([['is lost'], ['is an error'], ['shows no session']])('because its answer %s, leaves nobody signed in', async answer => {
    const { signIn, signInAgain } = await start();
    mockAnswer = answer;
    await expect(signInAgain()).rejects.toBeTruthy();
    expect(left()).toEqual([]);
    mockAnswer = 'comes';
    await signIn('right');
    expect(left()).toEqual(['creds_token', 'new session']);
  });

  // An earlier version left the cookie alone. A token is there when the page still shows its form after a
  // login from the notice.
  test.each([[[]], [['creds_token']]])('does so also when AO3 has the reader signed in already: %j', async stored => {
    const { signIn } = await start();
    mockDevice.cookies.add('new session');
    for (const service of stored) mockDevice.keychain.set(service, { password: 'new' });
    await expect(signIn('right')).rejects.toBeTruthy();
    expect(left()).toEqual([]);
    await signIn('right');
    expect(left()).toEqual(['creds_token', 'new session']);
  });

});

// Cloudflare's, for one, without which AO3 may not answer.
test('the other cookies stay when AO3 says no to a login, and when it says yes', async () => {
  const { signIn } = await start();
  const { pacedFetch } = require('../../main/web/pacedFetch');
  const answer = pacedFetch.getMockImplementation();
  pacedFetch.mockImplementation(async (...request) => {
    mockDevice.cookies.add('clearance');
    return answer(...request);
  });
  await expect(signIn('wrong')).rejects.toThrow('Wrong username or password');
  expect(left()).toEqual(['clearance']);
  mockDevice.cookies.clear();
  await signIn('right');
  expect(left()).toEqual(['creds_token', 'clearance', 'new session']);
});

test('on a Mac the cookies go at once, though the reader leaves the question of macOS open', async () => {
  signedIn();
  const { logout } = await start();
  logout({ sendLogout: never });
  await turn();
  mockMac = true;
  mockLock = 'waits';
  await start();
  expect([...mockDevice.cookies]).toEqual([]);
});

test('what waits for the start goes on when the keychain refuses', async () => {
  signedIn();
  const { logout } = await start();
  logout({ sendLogout: never });
  await turn();
  mockLock = 'refuses';
  const { openScreen } = await start({ wait: false });
  await expect(openScreen()).resolves.toBeUndefined();
});
