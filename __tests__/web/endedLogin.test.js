/* global Response */
// AO3 has ended the login, and the phone does not know it yet. Once the page Account is opened the login ends here as
// well: until then nobody can leave kudos as a guest. And a login that AO3 still takes never ends by it. The phone has
// a keychain and cookies that outlive the app; AO3 is a stand-in after its public source (application_controller.rb,
// session_store.rb, layouts/_header.html.erb); the secrets are made up, and nothing goes out.
const mockPhone = { platform: 'android', keychain: new Map(), jar: new Map(), stored: new Map(), broken: [] };
let mockAo3;

jest.mock('react-native', () => ({ Platform: { get OS() { return mockPhone.platform; } } }));
jest.mock('react-native-toast-message', () => ({ show: jest.fn(), hide: jest.fn() }));
jest.mock('i18next', () => ({ t: require('../helpers/english').t }));
jest.mock('../../main/app', () => ({ navigationRef: {} }));
jest.mock('../../main/utils/tablet', () => ({ IS_MAC: false }));
jest.mock('../../main/utils/beforeQuit', () => ({ finishBeforeQuit: task => task() }));
jest.mock('../../main/web/userAgent', () => ({ AO3_USER_AGENT: 'test' }));
jest.mock('../../main/web/WebviewFetcher', () => ({}));
jest.mock('ky', () => ({
  __esModule: true,
  default: { get: (url, init) => ({ text: async () => (await mockAo3.answer(url, init)).text() }) },
}));
jest.mock('../../main/storage/keychain', () => {
  const does = (what, answer) => async (...args) => {
    if (mockPhone.broken.includes(what)) throw new Error('refused');
    return answer(...args);
  };
  return {
    ACCESS_CONTROL: {},
    getGenericPassword: does('reading', async ({ service }) => {
      await mockPhone.beforeReading?.(service);
      return mockPhone.keychain.get(service) ?? false;
    }),
    hasGenericPassword: does('reading', ({ service }) => mockPhone.keychain.has(service)),
    setGenericPassword: does('writing', async (username, password, { service }) => {
      await mockPhone.beforeWriting?.(service);
      mockPhone.keychain.set(service, { username, password });
    }),
    resetGenericPassword: does('deleting', async ({ service }) => {
      await mockPhone.before?.(service);
      mockPhone.keychain.delete(service);
    }),
  };
});
jest.mock('@react-native-cookies/cookies', () => ({
  __esModule: true,
  default: {
    get: async () => {
      if (mockPhone.broken.includes('cookies')) throw new Error('cookies');
      const cookies = Object.fromEntries(Array.from(mockPhone.jar, ([name, value]) => [name, { name, value }]));
      mockPhone.cookiesRead?.();
      return cookies;
    },
    set: async (_url, { name, value }) => void mockPhone.jar.set(name, value),
    setFromResponse: async (_url, line) => {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(line);
      mockPhone.jar.set(name, value);
    },
    clearAll: async () => {
      await mockPhone.before?.('cookies');
      mockPhone.jar.clear();
    },
    flush: async () => {},
  },
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async key => mockPhone.stored.get(key) ?? null,
    setItem: async (key, value) => void mockPhone.stored.set(key, value),
    removeItem: async key => void mockPhone.stored.delete(key),
  },
}));

const SESSION = '_otwarchive_session';
const REMEMBER = 'remember_user_token';
const MARK = 'user_credentials';

const layout = (reader, main) => `<!DOCTYPE html><html><body class="${reader ? 'logged-in' : 'logged-out'}" ><header id="header">${
  reader ? '<a rel="nofollow" data-method="delete" href="/users/logout?return_to=%2F">Log Out</a>' : '<a id="login-dropdown" href="/users/login?return_to=%2F">Log In</a>'
}</header><div id="main" class="region" role="main"><div class="flash"></div>${main}</div></body></html>`;
const workPage = (reader, notice = '') =>
  layout(reader, `<div id="workskin">A text.</div><div id="feedback"><form id="new_kudo"><input value="made up"/></form><div id="kudos_message"></div>${notice}</div>`);

/** AO3 with the sessions that it takes, and the cache in front of it. */
function ao3With({ sessions = ['live'], remembered = ['remember'] }) {
  let count = 0;
  const ao3 = {
    sessions: new Set(sessions),
    remembered: new Set(remembered),
    kudos: [],
    asked: [],
    // address => what comes in the place of its answer.
    instead: () => undefined,
    answer: async (url, init = {}) => {
      const { pathname } = new URL(url);
      ao3.asked.push(`${init.method ?? 'GET'} ${pathname}`);
      const cookies = sent(init);
      const other = await ao3.instead(pathname);
      if (other instanceof Error) throw other;
      const response = other ?? page(pathname, cookies, init.credentials === 'omit' ? new Map() : mockPhone.jar);
      Object.defineProperty(response, 'url', { value: url });
      return response;
    },
    forget: () => {
      ao3.sessions.clear();
      ao3.remembered.clear();
    },
  };

  // What goes out with a request: on Android the stored cookies in the place of the request's own (okhttp's
  // BridgeInterceptor), on iOS both in one line, with a comma between (RCTNetworking.mm, addValue).
  function sent({ headers = {}, credentials }) {
    const stored = credentials === 'omit' ? '' : Array.from(mockPhone.jar, ([name, value]) => `${name}=${value}`).join('; ');
    const both = mockPhone.platform === 'ios' ? [stored, headers.Cookie].filter(Boolean).join(',') : stored || headers.Cookie || '';
    const cookies = {};
    for (const one of both.split(/; */).filter(Boolean)) {
      const [name, value] = one.split(/=(.*)/s);
      cookies[name] ??= value;
    }
    return cookies;
  }

  // `jar`: where the phone keeps what AO3 sets. Nowhere for a request without credentials.
  function page(pathname, cookies, jar) {
    // The cache goes by this cookie alone. Of its pages it keeps those for guests.
    if (pathname === '/' && !cookies[MARK]) return new Response(layout(false, 'Welcome'));
    const known = ao3.sessions.has(cookies[SESSION]);
    const reader = known || ao3.remembered.has(cookies[REMEMBER]);
    // logout_if_not_user_credentials
    if (reader && !cookies[MARK]) {
      for (const name of [SESSION, REMEMBER]) jar.delete(name);
      return new Response(layout(false, 'Forced Logout'));
    }
    count += 1;
    jar.set(SESSION, reader ? `live ${count}` : `guest ${count}`);
    if (reader) ao3.sessions.add(`live ${count}`);
    else jar.delete(MARK);
    if (pathname === '/kudos') {
      ao3.kudos.push(reader ? 'reader' : 'guest');
      return new Response(workPage(reader, '<div class="flash kudos_notice">Thank you for leaving kudos!</div>'));
    }
    return new Response(pathname === '/' ? layout(reader, 'Welcome') : workPage(reader));
  }

  return ao3;
}

const PASSWORD = { username: 'reader', password: 'made up' };
const hoursAgo = hours => new Date(Date.now() - hours * 3600e3).toISOString();
const WORK = 'https://archiveofourown.org/works/7?view_adult=true';
const KEPT = ['creds_passwd', 'username_only'];
const held = () => [...mockPhone.keychain.keys()].sort();

/** The phone with a login from some time ago, and what AO3 takes. */
function phone({ jar = { [REMEMBER]: 'remember', [MARK]: '1', [SESSION]: 'live' }, token = 'live', since = 24, ...ao3 } = {}) {
  mockPhone.jar = new Map(Object.entries(jar));
  mockPhone.stored.clear();
  mockPhone.keychain = new Map([
    ['creds_token', { username: 'ao3_token', password: token }],
    ['creds_timestamp', { username: 'last_login', password: hoursAgo(since) }],
    ...KEPT.map(service => [service, PASSWORD]),
  ]);
  mockAo3 = ao3With(ao3);
  return start();
}

/** The app, started anew. */
function start() {
  jest.resetModules();
  const { validateCookie, endLoginWithoutToken, handleLogin, keepLogin } = require('../../main/web/account/login');
  const { getCredsToken } = require('../../main/storage/Credentials');
  const { default: sendKudo, isLoggedIn } = require('../../main/web/other/kudoRequest');
  const { default: getUrl } = require('../../main/web/requestManager');
  const { logout } = require('../../main/web/account/logout');
  return {
    // As LoginScreen does. Null while no token is stored, as it asks AO3 for nothing then.
    openAccount: async () => {
      const token = await getCredsToken();
      if (!token) await endLoginWithoutToken();
      return token ? validateCookie(token) : null;
    },
    validateCookie, endLoginWithoutToken, handleLogin, keepLogin, sendKudo, isLoggedIn, getUrl, logout,
  };
}

const PORTAL = '<html><body><h1>Welcome to the hotel</h1><form action="/users/login" method="post"></form></body></html>';
const turn = () => new Promise(resolve => setImmediate(resolve));
/** Goes on until something is there, but not for ever. */
const until = async isThere => {
  for (let i = 0; i < 50 && !isThere(); i += 1) await turn();
  expect(isThere()).toBeTruthy();
};

beforeEach(() => {
  for (const how of ['log', 'warn', 'error']) jest.spyOn(console, how).mockImplementation(() => {});
  global.fetch = (url, init) => mockAo3.answer(url, init);
  mockPhone.broken = [];
  mockPhone.before = undefined;
  for (const moment of ['cookiesRead', 'beforeReading', 'beforeWriting']) mockPhone[moment] = undefined;
});
afterEach(() => jest.restoreAllMocks());

describe.each(['android', 'ios'])('on %s', platform => {
  beforeEach(() => { mockPhone.platform = platform; });

  test('the page Account ends the login that AO3 has ended, and then kudos can be left as a guest', async () => {
    const app = phone();
    mockAo3.forget();
    await app.getUrl(WORK);
    await expect(app.sendKudo('7')).rejects.toThrow('Please log in to AO3 first.');
    expect(mockAo3.kudos).toEqual([]);

    expect(await app.openAccount()).toBe(false);
    // The name and the password stay, as after two weeks.
    expect(held()).toEqual(KEPT);
    expect(await app.isLoggedIn()).toBe(false);
    expect(await app.sendKudo('7')).toBe('sent');
    expect(mockAo3.kudos).toEqual(['guest']);
  });

  test('a login that AO3 takes stays, and kudos go out with the name', async () => {
    const app = phone();
    for (let i = 0; i < 3; i += 1) expect(await app.openAccount()).toBe(true);
    expect(held()).toHaveLength(4);
    expect(await app.sendKudo('7')).toBe('sent');
    expect(mockAo3.kudos).toEqual(['reader']);
  });

  // The token is that of the day of the login, and AO3 takes it for two weeks. The cookies are renewed by every page.
  test.each([
    ['the session last', { [REMEMBER]: 'over', [MARK]: '1', [SESSION]: 'live' }],
    ['the session first', { [SESSION]: 'live', [REMEMBER]: 'over', [MARK]: '1' }],
    ['the session alone', { [SESSION]: 'live' }],
    ['"remember me" alone, after two weeks without the app', { [MARK]: '1', [REMEMBER]: 'remember' }],
    ['the cookie of a bot check alone', { cf_clearance: 'passed' }, 'live'],
    ['none at all, as in an app that was installed again', {}, 'live'],
    ['those of a guest, after the phone has lost the others', { [SESSION]: 'guest 1' }, 'live'],
  ])('a login that the cookies or the token still hold stays: %s', async (_name, jar, token = 'from long ago') => {
    const app = phone({ jar, token });
    expect(await app.openAccount()).toBe(true);
    expect(held()).toHaveLength(4);
    await app.getUrl(WORK);
    expect(await app.openAccount()).toBe(true);
  });

  test.each([
    ['a server error, with a page for a guest', () => new Response(layout(false, 'Error 502'), { status: 502 })],
    ['a bot check', () => new Response('<script>window._cf_chl_opt = {}</script>', { status: 403 })],
    ['the login page of a Wi-Fi network', () => new Response(PORTAL)],
    ["AO3's page for when it is down", () => new Response('<body><div id="main" class="system errors error-502 region"></div></body>')],
    ['no connection', () => new TypeError('Network request failed')],
  ])('%s ends nothing', async (_name, answer) => {
    const app = phone();
    mockAo3.forget();
    mockAo3.instead = answer;
    const jar = new Map(mockPhone.jar);
    await app.openAccount().catch(() => {});
    expect(held()).toHaveLength(4);
    expect(mockPhone.jar).toEqual(jar);
    // The next time AO3 itself answers.
    mockAo3.instead = () => undefined;
    expect(await app.openAccount()).toBe(false);
    expect(held()).toEqual(KEPT);
  });

  // The cookies alone hold the login here. The token must not take their place because of such a page.
  test.each([['as long as the network answers', 2], ['once', 1]])(
    'the login page of a Wi-Fi network, %s, ends no login whose token has run out',
    async (_name, times) => {
      const app = phone({ jar: { [REMEMBER]: 'over', [MARK]: '1', [SESSION]: 'live' }, token: 'from long ago' });
      const jar = new Map(mockPhone.jar);
      let left = times;
      mockAo3.instead = () => {
        left -= 1;
        return left < 0 ? undefined : new Response(PORTAL);
      };
      const answer = await app.openAccount();
      expect(mockPhone.jar).toEqual(jar);
      expect(held()).toHaveLength(4);
      expect(answer).toBeNull();
      mockAo3.instead = () => undefined;
      expect(await app.openAccount()).toBe(true);
    },
  );

  test('cookies that cannot be read end nothing, and nothing is asked', async () => {
    const app = phone();
    mockAo3.forget();
    mockPhone.broken = ['cookies'];
    await expect(app.openAccount()).rejects.toThrow('cookies');
    expect(held()).toHaveLength(4);
    expect(mockAo3.asked).toEqual([]);
  });
});

// The notice that a login has ended can be tapped while the page Account waits for AO3.
describe('a login from the notice', () => {
  beforeEach(() => { mockPhone.platform = 'android'; });

  const signsIn = pathname => {
    if (pathname !== '/users/login') return undefined;
    mockAo3.sessions.add('new');
    for (const [name, value] of [[SESSION, 'new'], [MARK, '1']]) mockPhone.jar.set(name, value);
    const response = new Response('<form id="new_user"><input value="form token"/></form>', { headers: { 'set-cookie': `${SESSION}=new; path=/` } });
    Object.defineProperty(response, 'redirected', { value: true });
    return response;
  };

  test('that was made while the answer was on its way stays', async () => {
    const app = phone();
    mockAo3.forget();
    let goOn;
    mockAo3.instead = pathname => {
      if (pathname !== '/') return signsIn(pathname);
      const late = new Response(layout(false, 'Welcome'));
      return new Promise(resolve => { goOn = () => resolve(late); });
    };
    const account = app.openAccount();
    await turn();
    // Its steps, without the form: what counts is that one has begun.
    const login = app.handleLogin('reader', 'made up').catch(() => {});
    goOn();
    expect(await account).toBeNull();
    await login;
    expect(held()).toEqual(expect.arrayContaining(['creds_timestamp']));
  });

  test('that is under way is not disturbed: AO3 is not asked', async () => {
    const app = phone();
    let goOn;
    mockAo3.instead = () => new Promise(resolve => { goOn = resolve; });
    const login = app.handleLogin('reader', 'made up').catch(() => {});
    await turn();
    const asked = [...mockAo3.asked];
    expect(await app.openAccount()).toBeNull();
    expect(mockAo3.asked).toEqual(asked);
    goOn(new TypeError('Network request failed'));
    await login;
  });

  test('that begins while the old one is taken out waits for that', async () => {
    const app = phone();
    mockAo3.forget();
    let goOn;
    mockPhone.before = what => {
      if (what !== 'creds_token' || goOn) return undefined;
      return new Promise(resolve => { goOn = resolve; });
    };
    const account = app.openAccount();
    for (let i = 0; i < 5; i += 1) await turn();
    expect(goOn).toBeDefined();
    const login = app.handleLogin('reader', 'made up').catch(() => {});
    for (let i = 0; i < 5; i += 1) await turn();
    expect(mockAo3.asked.filter(one => one.endsWith('/users/login'))).toEqual([]);
    goOn();
    expect(await account).toBe(false);
    await login;
    expect(mockAo3.asked.filter(one => one.endsWith('/users/login'))).not.toEqual([]);
  });
});

// A library update can get its answer at any moment of the check, as a guest: the phone has lost its cookies.
describe.each(['android', 'ios'])('on %s, the cookies of a guest that come between the steps', platform => {
  beforeEach(() => { mockPhone.platform = platform; });

  test.each([['before the token is asked about', 1], ['while AO3 looks at it', 2]])('%s end no login', async (_name, request) => {
    const app = phone({ jar: {} });
    const guest = () => {
      mockPhone.jar.set(SESSION, 'guest of the update');
      mockPhone.jar.delete(MARK);
    };
    let reads = 0;
    mockPhone.cookiesRead = () => {
      reads += 1;
      // The cookies are read right before each request. The guest's come after that.
      if (reads === request) guest();
    };
    await app.openAccount();
    expect(held()).toHaveLength(4);
    mockPhone.cookiesRead = undefined;
    expect(await app.openAccount()).toBe(true);
    expect(await app.sendKudo('7')).toBe('sent');
    expect(mockAo3.kudos).toEqual(['reader']);
  });
});

// Without the sign of a check that was passed, Cloudflare would stop the request.
test('the token goes out with the other cookies, and not with the session of a guest', async () => {
  const app = phone({ jar: { cf_clearance: 'passed', [SESSION]: 'guest 1', [MARK]: '1' } });
  const sentWith = [];
  const ask = global.fetch;
  global.fetch = (url, init) => {
    sentWith.push(init.headers.Cookie);
    return ask(url, init);
  };
  expect(await app.openAccount()).toBe(true);
  expect(sentWith).toEqual([undefined, `cf_clearance=passed; ${MARK}=1; ${SESSION}=live`]);
});

test('a logout while AO3 looks at the token leaves no cookie of the login', async () => {
  mockPhone.platform = 'android';
  const app = phone({ jar: {} });
  let goOn;
  mockAo3.instead = () => {
    if (mockAo3.asked.length < 2) return undefined;
    mockAo3.instead = () => undefined;
    return new Promise(resolve => { goOn = () => resolve(undefined); });
  };
  const check = app.openAccount();
  await until(() => goOn);
  await app.logout({ sendLogout: async () => 'failed', sweep: () => {} });
  goOn();
  expect(await check).toBeNull();
  expect([held(), mockPhone.jar.size]).toEqual([[], 0]);
});

// The first answer is late, the reader opens the page again and logs out there.
test('a logout while an earlier check waits for its answer is the last word', async () => {
  mockPhone.platform = 'android';
  // The phone has lost its cookies, so the token would be next.
  const app = phone({ jar: {} });
  let goOn;
  mockAo3.instead = () => {
    mockAo3.instead = () => undefined;
    return new Promise(resolve => { goOn = () => resolve(undefined); });
  };
  const early = app.openAccount();
  await until(() => goOn);
  expect(await app.openAccount()).toBe(true);
  // AO3 cannot be reached for it, so that it still takes the token.
  await app.logout({ sendLogout: async () => { throw new TypeError('Network request failed'); }, sweep: () => {} });
  expect([held(), mockPhone.jar.size]).toEqual([[], 0]);
  const asked = mockAo3.asked.length;
  goOn();
  expect(await early).toBeNull();
  expect(mockAo3.asked).toHaveLength(asked);
  // The early request went out as a guest.
  expect([...mockPhone.jar]).toEqual([[SESSION, expect.stringMatching(/^guest /)]]);
  expect(await app.sendKudo('7')).toBe('sent');
  expect(mockAo3.kudos).toEqual(['guest']);
});

// AO3 shows its form to nobody who is signed in, so the app takes the login out. Then nobody counts as logged in either.
test('a login that is taken out because a second one fails lets guests leave kudos', async () => {
  const app = phone();
  mockAo3.instead = pathname =>
    (pathname === '/users/login' ? new Response('You are already logged in to an account. Please log out and try again.') : undefined);
  await expect(app.handleLogin('reader', 'made up')).rejects.toBeTruthy();
  expect(mockPhone.jar.size).toBe(0);
  expect(held()).toEqual(KEPT);
  expect(await app.sendKudo('7')).toBe('sent');
  expect(mockAo3.kudos).toEqual(['guest']);
});

test('two pages for the account at once end it once and for all', async () => {
  const app = phone();
  mockAo3.forget();
  expect(await Promise.all([app.openAccount(), app.openAccount()])).toEqual([false, false]);
  expect(held()).toEqual(KEPT);
  expect(await app.sendKudo('7')).toBe('sent');
});

test('a token that the keychain keeps to itself, as on a Mac whose reader has said no, ends nothing', async () => {
  const app = phone();
  mockAo3.forget();
  expect(await app.validateCookie(null)).toBe(false);
  expect(held()).toHaveLength(4);
});

test('where the keychain does not give the login up, it has not ended', async () => {
  const app = phone();
  mockAo3.forget();
  mockPhone.broken = ['deleting'];
  await expect(app.openAccount()).rejects.toThrow('refused');
  mockPhone.broken = [];
  expect(await app.openAccount()).toBe(false);
  expect(held()).toEqual(KEPT);
});

// The keychain can refuse a single step, and an older version left a phone so after a second login that failed.
describe('a login time without a token', () => {
  const withoutToken = () => {
    const app = phone({ jar: { [SESSION]: 'live', [MARK]: '1' } });
    mockPhone.keychain.delete('creds_token');
    return app;
  };

  test('that stays because the keychain refuses to delete it goes with the next opening of the page Account', async () => {
    const app = phone();
    mockAo3.forget();
    let refused = 0;
    mockPhone.before = what => {
      if (what !== 'creds_timestamp' || refused) return;
      refused += 1;
      throw new Error('refused');
    };
    await expect(app.openAccount()).rejects.toThrow('refused');
    expect(held()).toEqual(['creds_passwd', 'creds_timestamp', 'username_only']);
    await app.openAccount();
    expect(held()).toEqual(KEPT);
    expect(await app.sendKudo('7')).toBe('sent');
    expect(mockAo3.kudos).toEqual(['guest']);
  });

  test('goes with the cookies: the page shows the form then, and AO3 shows its own to nobody who is signed in', async () => {
    const app = withoutToken();
    await app.openAccount();
    expect([held(), mockPhone.jar.size]).toEqual([KEPT, 0]);
  });

  test('stays when the token cannot be read: it may be there', async () => {
    const app = phone();
    mockPhone.beforeReading = what => {
      if (what === 'creds_token') throw new Error('refused');
    };
    await expect(app.endLoginWithoutToken()).rejects.toThrow('refused');
    expect([held().length, mockPhone.jar.size]).toEqual([4, 3]);
  });

  // From the notice, while the page opens. The login is there once its token is.
  test.each(['creds_token', 'creds_timestamp'])('is no sign of an ended login while a new one is stored: at %s', async step => {
    const app = withoutToken();
    let goOn;
    mockPhone.beforeWriting = what => {
      if (what !== step || goOn) return undefined;
      return new Promise(resolve => { goOn = resolve; });
    };
    const login = (async () => {
      await app.keepLogin('new');
      await require('../../main/storage/Credentials').setLastLogin();
    })();
    await until(() => goOn);
    const opened = app.endLoginWithoutToken();
    for (let i = 0; i < 5; i += 1) await turn();
    goOn();
    await Promise.all([login, opened]);
    expect(held()).toHaveLength(4);
    expect(mockPhone.jar.get(SESSION)).toBe('new');
  });

  test('is no sign either when the login began after the page had looked for the token', async () => {
    const app = withoutToken();
    let goOn;
    mockPhone.beforeReading = what => {
      if (what !== 'creds_timestamp' || goOn) return undefined;
      return new Promise(resolve => { goOn = resolve; });
    };
    const opened = app.endLoginWithoutToken();
    await until(() => goOn);
    mockAo3.instead = () => new TypeError('Network request failed');
    const login = app.handleLogin('reader', 'made up').catch(() => {});
    goOn();
    await opened;
    expect(held()).toContain('creds_timestamp');
    await login;
  });
});

// The app can end between any two steps.
test.each(['creds_timestamp', 'cookies', 'creds_token'])('an app that ends before %s is taken out lets guests leave kudos after its next start', async last => {
  let app = phone();
  mockAo3.forget();
  let isThere;
  const there = new Promise(resolve => { isThere = resolve; });
  mockPhone.before = what => {
    if (what !== last) return undefined;
    isThere();
    return new Promise(() => {});
  };
  app.openAccount();
  await there;
  mockPhone.before = undefined;
  app = start();
  if (last === 'creds_timestamp') expect(await app.openAccount()).toBe(false);
  expect(await app.isLoggedIn()).toBe(false);
  expect(await app.sendKudo('7')).toBe('sent');
  expect(mockAo3.kudos).toEqual(['guest']);
});
