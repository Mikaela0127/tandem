// Logging out tells AO3 (DELETE /users/logout as a form POST with the CSRF token)
// and clears this phone whatever AO3 answered.
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('i18next', () => ({ t: key => key }));
jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
jest.mock('../../main/utils/beforeQuit', () => ({ finishBeforeQuit: jest.fn(task => task()) }));
jest.mock('react-native-keychain', () => ({
  resetGenericPassword: jest.fn(async () => true),
  getGenericPassword: jest.fn(async () => false),
}));
const mockStored = new Map();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async key => mockStored.get(key) ?? null),
    setItem: jest.fn(async (key, value) => void mockStored.set(key, value)),
    removeItem: jest.fn(async key => void mockStored.delete(key)),
  },
}));
jest.mock('@react-native-cookies/cookies', () => ({
  __esModule: true,
  default: { clearAll: jest.fn(async () => true), flush: jest.fn(async () => {}) },
}));

import {
  cancelCookieSweep,
  clearLocalSession,
  COOKIE_SWEEP_MS,
  endLocalSession,
  findLogoutToken,
  LOGOUT_URL,
  logout,
  resumeCookieSweep,
  scheduleCookieSweep,
  sendAo3Logout,
} from '../../main/web/account/logout';
import { clearAllCookies } from '../../main/storage/Credentials';
import { finishBeforeQuit } from '../../main/utils/beforeQuit';
import { AO3_USER_AGENT } from '../../main/web/userAgent';

const CONFIRM_PAGE = `<html><head><meta name="csrf-token" content="META_TOKEN" /></head><body>
<form class="search" action="/works/search" method="get"><input name="authenticity_token" value="WRONG" /></form>
<form class="button_to" method="post" action="/users/logout">
  <input type="hidden" name="_method" value="delete" autocomplete="off" />
  <button type="submit">Yes, log me out</button>
  <input type="hidden" name="authenticity_token" value="FORM_TOKEN" autocomplete="off" />
</form>
<a rel="nofollow" data-method="delete" href="/users/logout?return_to=%2F">Log Out</a></body></html>`;
const FRONT_PAGE_SIGNED_OUT = '<html><body><a id="login-dropdown" href="/users/login">Log In</a></body></html>';
const CLOUDFLARE_CHECK = '<html><head><script>window._cf_chl_opt={}</script></head><body>Just a moment...</body></html>';

const page = (html, { ok = true, status = 200, url = LOGOUT_URL } = {}) => ({
  ok,
  status,
  url,
  text: async () => html,
});

test.each([
  ['a Mac', true, 15],
  ['an iPhone', false, 20],
])('on %s each of the two requests has its own limit', (_name, isMacCatalyst, seconds) => {
  const { Platform } = require('react-native');
  Platform.isMacCatalyst = isMacCatalyst;
  jest.isolateModules(() => {
    expect(require('../../main/web/account/logout').LOGOUT_TIMEOUT_MS).toBe(seconds * 1000);
  });
  delete Platform.isMacCatalyst;
});

describe('findLogoutToken', () => {
  test("takes the logout form's token over the meta tag and other forms", () => {
    expect(findLogoutToken(CONFIRM_PAGE)).toBe('FORM_TOKEN');
  });

  test('falls back to the csrf-token meta tag', () => {
    expect(findLogoutToken('<meta content="M+/=" name="csrf-token">')).toBe('M+/=');
  });

  test('null when the page has neither', () => {
    expect(findLogoutToken(FRONT_PAGE_SIGNED_OUT)).toBeNull();
  });
});

describe('sendAo3Logout', () => {
  test('reads the confirm page, then posts _method=delete with its token', async () => {
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce(page(CONFIRM_PAGE))
      .mockResolvedValueOnce(page(FRONT_PAGE_SIGNED_OUT, { url: 'https://archiveofourown.org/' }));
    await expect(sendAo3Logout({ fetchImpl })).resolves.toBe('signed-out');

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const [getUrl, getInit] = fetchImpl.mock.calls[0];
    expect(getUrl).toBe(LOGOUT_URL);
    expect(getInit.method).toBeUndefined();
    expect(getInit.headers['User-Agent']).toBe(AO3_USER_AGENT);
    const [postUrl, postInit] = fetchImpl.mock.calls[1];
    expect(postUrl).toBe(LOGOUT_URL);
    expect(postInit.method).toBe('POST');
    expect(postInit.credentials).toBe('include');
    expect(postInit.body.get('_method')).toBe('delete');
    expect(postInit.body.get('authenticity_token')).toBe('FORM_TOKEN');
    expect(postInit.signal).toBeDefined();
  });

  test('AO3 redirecting away from the confirm page means nobody is signed in: nothing is posted', async () => {
    const fetchImpl = jest.fn().mockResolvedValueOnce(page(FRONT_PAGE_SIGNED_OUT, { url: 'https://archiveofourown.org/' }));
    await expect(sendAo3Logout({ fetchImpl })).resolves.toBe('not-signed-in');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  test('a redirect to a page that does not look signed out is a failure, not "nobody signed in"', async () => {
    const fetchImpl = jest.fn().mockResolvedValueOnce(page(CLOUDFLARE_CHECK, { url: 'https://archiveofourown.org/' }));
    await expect(sendAo3Logout({ fetchImpl })).resolves.toBe('failed');
  });

  test('a 200 page that shows neither state after the post (a Cloudflare check) is a failure', async () => {
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce(page(CONFIRM_PAGE))
      .mockResolvedValueOnce(page(CLOUDFLARE_CHECK, { url: 'https://archiveofourown.org/' }));
    await expect(sendAo3Logout({ fetchImpl })).resolves.toBe('failed');
  });

  test('a page still showing Log Out after the post is a failure', async () => {
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce(page(CONFIRM_PAGE))
      .mockResolvedValueOnce(page(CONFIRM_PAGE, { url: 'https://archiveofourown.org/' }));
    await expect(sendAo3Logout({ fetchImpl })).resolves.toBe('failed');
  });

  test('an error status, or no token, is a failure without a post', async () => {
    const err = jest.fn().mockResolvedValueOnce(page('', { ok: false, status: 503 }));
    await expect(sendAo3Logout({ fetchImpl: err })).resolves.toBe('failed');
    const noToken = jest.fn().mockResolvedValueOnce(page('<html></html>'));
    await expect(sendAo3Logout({ fetchImpl: noToken })).resolves.toBe('failed');
    expect(err).toHaveBeenCalledTimes(1);
    expect(noToken).toHaveBeenCalledTimes(1);
  });

  test('a request that does not answer is aborted', async () => {
    const fetchImpl = jest.fn(
      (url, init) =>
        new Promise((resolve, reject) => {
          init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
        }),
    );
    await expect(sendAo3Logout({ fetchImpl, timeoutMs: 10 })).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('logout', () => {
  test('clears this phone after AO3 answers', async () => {
    const order = [];
    const result = await logout({
      sendLogout: async () => {
        order.push('ao3');
        return 'signed-out';
      },
      clearLocal: async () => order.push('local'),
      sweep: () => order.push('sweep scheduled'),
    });
    expect(result).toBe('signed-out');
    expect(order).toEqual(['ao3', 'local', 'sweep scheduled']);
  });

  test('a Mac app that is closed meanwhile does not end before all of it is done', async () => {
    const order = [];
    finishBeforeQuit.mockImplementationOnce(async task => {
      order.push('held open');
      const result = await task();
      order.push('may end');
      return result;
    });
    const result = await logout({
      sendLogout: async () => {
        order.push('ao3');
        return 'signed-out';
      },
      clearLocal: async () => order.push('local'),
      sweep: () => {},
    });
    expect(result).toBe('signed-out');
    expect(order).toEqual(['held open', 'ao3', 'local', 'may end']);
  });

  test('clears this phone when AO3 cannot be reached, and says so', async () => {
    const clearLocal = jest.fn(async () => {});
    const result = await logout({
      sendLogout: async () => {
        throw new TypeError('Network request failed');
      },
      clearLocal,
      sweep: () => {},
    });
    expect(result).toBe('failed');
    expect(clearLocal).toHaveBeenCalledTimes(1);
  });

  test('a local clean-up failure is thrown, and the sweep is still scheduled', async () => {
    const sweep = jest.fn();
    await expect(
      logout({
        sendLogout: async () => 'signed-out',
        clearLocal: async () => Promise.reject(new Error('keychain')),
        sweep,
      }),
    ).rejects.toThrow('keychain');
    expect(sweep).toHaveBeenCalledTimes(1);
  });
});

describe('clearLocalSession', () => {
  test('runs every step even when one fails, then throws the first failure', async () => {
    const ran = [];
    const steps = [
      async () => ran.push('token'),
      async () => {
        ran.push('password');
        throw new Error('first');
      },
      async () => {
        ran.push('last login');
        throw new Error('second');
      },
    ];
    await expect(clearLocalSession({ steps })).rejects.toThrow('first');
    expect(ran).toEqual(['token', 'password', 'last login']);
  });
});

describe('scheduleCookieSweep', () => {
  const run = async hasSession => {
    let fire;
    const setTimer = jest.fn(fn => (fire = fn));
    const clearCookies = jest.fn(async () => {});
    scheduleCookieSweep({ setTimer, hasSession: async () => hasSession, clearCookies });
    expect(setTimer.mock.calls[0][1]).toBe(COOKIE_SWEEP_MS);
    fire();
    await new Promise(r => setImmediate(r));
    return clearCookies;
  };

  test('clears the cookies again later while nobody is logged in', async () => {
    expect(await run(false)).toHaveBeenCalledTimes(1);
  });

  test('leaves a new login alone', async () => {
    expect(await run(true)).not.toHaveBeenCalled();
  });

  test('a login starting while the sweep is already checking stops it', async () => {
    let fire;
    let answer;
    const clearCookies = jest.fn(async () => {});
    scheduleCookieSweep({
      setTimer: fn => (fire = fn),
      hasSession: () => new Promise(r => (answer = r)),
      clearCookies,
    });
    fire();
    cancelCookieSweep();
    answer(false);
    await new Promise(r => setImmediate(r));
    expect(clearCookies).not.toHaveBeenCalled();
  });

  test('one sweep at a time, and cancelCookieSweep (called when a login starts) stops it', () => {
    const timers = [];
    const setTimer = jest.fn(fn => timers.push(fn) - 1);
    const clearTimer = jest.fn();
    const opts = { setTimer, clearTimer, hasSession: async () => false, clearCookies: jest.fn() };
    scheduleCookieSweep(opts);
    scheduleCookieSweep(opts);
    expect(clearTimer).toHaveBeenCalledWith(0);
    cancelCookieSweep();
    expect(clearTimer).toHaveBeenLastCalledWith(1);
    cancelCookieSweep();
    expect(clearTimer).toHaveBeenCalledTimes(2);
  });
});

// The sweep waits 45 seconds, and the app may end before.
describe('an app that ends before the sweep', () => {
  const turn = () => new Promise(r => setImmediate(r));
  // A logout, with whatever is left to do at the end, and the next start of the app.
  const loggedOut = async (clearLocal = async () => {}) => {
    const timers = [];
    await logout({
      sendLogout: async () => 'signed-out',
      clearLocal,
      sweep: () => scheduleCookieSweep({ setTimer: fn => timers.push(fn), hasSession: async () => false, clearCookies: async () => {} }),
    }).catch(() => {});
    return timers[0];
  };
  const start = async ({ hasSession = async () => false, during = () => {} } = {}) => {
    const clearCookies = jest.fn(async () => {});
    const started = resumeCookieSweep({ setTimer: fn => fn(), hasSession, clearCookies });
    during();
    await started;
    await turn();
    return clearCookies;
  };
  beforeEach(() => {
    cancelCookieSweep();
    mockStored.clear();
  });

  test('sweeps when it starts again, once', async () => {
    await loggedOut();
    expect(await start()).toHaveBeenCalledTimes(1);
    expect(await start()).not.toHaveBeenCalled();
  });

  test('sweeps also when it ended in the middle of the clean-up', async () => {
    loggedOut(() => new Promise(() => {}));
    await turn();
    expect(await start()).toHaveBeenCalledTimes(1);
  });

  test('has nothing left to do after a sweep that ran', async () => {
    const sweep = await loggedOut();
    sweep();
    await turn();
    expect(await start()).not.toHaveBeenCalled();
  });

  test('tries again after a sweep that failed', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    await loggedOut();
    const failed = jest.fn(async () => Promise.reject(new Error('cookies')));
    await resumeCookieSweep({ setTimer: fn => fn(), hasSession: async () => false, clearCookies: failed });
    await turn();
    expect(failed).toHaveBeenCalledTimes(1);
    expect(await start()).toHaveBeenCalledTimes(1);
    console.error.mockRestore();
  });

  test('keeps a login, which also ends the matter', async () => {
    await loggedOut();
    expect(await start({ hasSession: async () => true })).not.toHaveBeenCalled();
    expect(await start()).not.toHaveBeenCalled();
  });

  test('leaves the cookies of a login that began since', async () => {
    await loggedOut();
    cancelCookieSweep(); // as login() does
    expect(await start()).not.toHaveBeenCalled();
    await loggedOut();
    expect(await start({ during: cancelCookieSweep })).not.toHaveBeenCalled();
  });

  test('without a logout nothing is swept', async () => {
    expect(await start()).not.toHaveBeenCalled();
  });
});

describe('endLocalSession', () => {
  test('keeps the saved password and username', async () => {
    const Keychain = require('react-native-keychain');
    Keychain.resetGenericPassword.mockClear();
    await endLocalSession();
    const services = Keychain.resetGenericPassword.mock.calls.map(([o]) => o.service);
    expect(services).toEqual(['creds_token', 'creds_timestamp']);
  });
});

describe('clearAllCookies', () => {
  const cookieStore = () => ({ clearAll: jest.fn(async () => true), flush: jest.fn(async () => {}) });

  test('iOS: the native store and the WebView (WebKit) store', async () => {
    const cookies = cookieStore();
    await clearAllCookies({ cookies, os: 'ios' });
    expect(cookies.clearAll.mock.calls).toEqual([[], [true]]);
  });

  test('a failing store does not stop the others', async () => {
    const cookies = cookieStore();
    cookies.clearAll.mockRejectedValueOnce(new Error('native store'));
    await expect(clearAllCookies({ cookies, os: 'ios' })).rejects.toThrow('native store');
    expect(cookies.clearAll.mock.calls).toEqual([[], [true]]);
    expect(cookies.flush).toHaveBeenCalledTimes(1);
  });

  test('Android: the one shared store, written to disk', async () => {
    const cookies = cookieStore();
    await clearAllCookies({ cookies, os: 'android' });
    expect(cookies.clearAll.mock.calls).toEqual([[]]);
    expect(cookies.flush).toHaveBeenCalledTimes(1);
  });
});
