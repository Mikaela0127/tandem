/* global Response */
// getUrl's Cloudflare fallback and the two-week re-login notice.
jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));
jest.mock('ky', () => ({ __esModule: true, default: { get: jest.fn() } }));
jest.mock('@react-native-async-storage/async-storage', () => {
  const store = new Map();
  return {
    __esModule: true,
    default: {
      getItem: jest.fn(async k => (store.has(k) ? store.get(k) : null)),
      setItem: jest.fn(async (k, v) => store.set(k, v)),
      clear: () => store.clear(),
    },
  };
});
jest.mock('../../main/web/WebviewFetcher', () => ({ fetchViaWebView: jest.fn() }));
jest.mock('../../main/storage/Credentials', () => ({
  getCredsPasswd: jest.fn(),
  getLastLogin: jest.fn(),
  getUsername: jest.fn(),
  hasSavedPassword: jest.fn(),
  setLastLogin: jest.fn(async () => {}),
}));
jest.mock('react-native-toast-message', () => ({ show: jest.fn(), hide: jest.fn() }));
jest.mock('i18next', () => ({ t: key => key }));
jest.mock('../../main/app', () => ({ navigationRef: { navigate: jest.fn() } }));
jest.mock('../../main/web/account/login', () => ({
  handleLogin: jest.fn(),
  isLoginInProgress: jest.fn(() => false),
  loginStamp: jest.fn(() => 0),
}));
jest.mock('../../main/web/account/logout', () => ({ endLocalSession: jest.fn(async () => {}) }));

import ky from 'ky';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fetchViaWebView } from '../../main/web/WebviewFetcher';
import * as Credentials from '../../main/storage/Credentials';
import getUrl, { CloudflareBlockedError } from '../../main/web/requestManager';
import { LOGIN_LIFETIME_MS } from '../../main/web/account/staleLogin';
import { deviceLog, refusedPage, SESSION } from '../helpers/deviceLog';

const URL_ = 'https://archiveofourown.org/works/1';
const kyAnswers = html => ky.get.mockReturnValue({ text: () => Promise.resolve(html) });
const kyFails = err => ky.get.mockReturnValue({ text: () => Promise.reject(err) });
const httpError = (status, html = '') =>
  Object.assign(new Error(`HTTP ${status}`), { name: 'HTTPError', response: new Response(html, { status }) });
const CHECK = '<script>window._cf_chl_opt={}</script>';
const cfMode = async () => JSON.parse((await AsyncStorage.getItem('cf_domains')) || '{}')['archiveofourown.org'];
// noWebview without bulk: the same fallback rules, without the bulk queue's 2 s gap.
const background = url => getUrl(url, true, { bulk: false });

beforeEach(() => {
  jest.clearAllMocks();
  AsyncStorage.clear();
  Credentials.getLastLogin.mockResolvedValue(null);
  fetchViaWebView.mockResolvedValue('<html>from webview</html>');
});

describe('Cloudflare fallback', () => {
  test('a plain page comes from ky; no WebView, no CF mode', async () => {
    kyAnswers('<html>work</html>');
    await expect(getUrl(URL_)).resolves.toBe('<html>work</html>');
    expect(fetchViaWebView).not.toHaveBeenCalled();
    expect(await cfMode()).toBeUndefined();
  });

  test('a challenge page: the reader gets the WebView, and CF mode is on', async () => {
    kyAnswers('<script>window._cf_chl_opt={}</script>');
    await expect(getUrl(URL_)).resolves.toBe('<html>from webview</html>');
    expect(fetchViaWebView).toHaveBeenCalledWith(URL_, { cfWarning: true });
    expect(await cfMode()).toBeGreaterThan(Date.now());
  });

  test('a challenge page in a background request: no WebView, a CloudflareBlockedError, CF mode on', async () => {
    kyAnswers('<script>window._cf_chl_opt={}</script>');
    await expect(background(URL_)).rejects.toBeInstanceOf(CloudflareBlockedError);
    expect(fetchViaWebView).not.toHaveBeenCalled();
    expect(await cfMode()).toBeGreaterThan(Date.now());
  });

  test.each([403, 503])('a check sent as a %i: the WebView for the reader, none in the background', async status => {
    kyFails(httpError(status, CHECK));
    await expect(background(URL_)).rejects.toBeInstanceOf(CloudflareBlockedError);
    expect(fetchViaWebView).not.toHaveBeenCalled();
    expect(await cfMode()).toBeGreaterThan(Date.now());
    AsyncStorage.clear();
    kyFails(httpError(status, CHECK));
    await expect(getUrl(URL_)).resolves.toBe('<html>from webview</html>');
    expect(fetchViaWebView).toHaveBeenCalledWith(URL_, { cfWarning: true });
    expect(await cfMode()).toBeGreaterThan(Date.now());
  });

  test.each([403, 503])("AO3's own %i fails as it is: no WebView, no CF mode", async status => {
    // A new one for each request: a response's page can be read once.
    for (const ask of [getUrl, background]) {
      const error = httpError(status, '<h1>AO3 is overloaded</h1>');
      kyFails(error);
      await expect(ask(URL_)).rejects.toBe(error);
      expect(error.response.bodyUsed).toBe(true);
    }
    expect(fetchViaWebView).not.toHaveBeenCalled();
    expect(await cfMode()).toBeUndefined();
  });

  test.each([418, 520, 522, 525])('%i, a block or a server that is down: the WebView tells', async status => {
    const error = httpError(status);
    kyFails(error);
    await expect(background(URL_)).rejects.toBe(error);
    expect(fetchViaWebView).not.toHaveBeenCalled();
    const down = Object.assign(new Error(`${status}`), { status });
    fetchViaWebView.mockRejectedValueOnce(down);
    await expect(getUrl(URL_)).rejects.toBe(down);
    expect(await cfMode()).toBeUndefined();
    await expect(getUrl(URL_)).resolves.toBe('<html>from webview</html>');
    expect(await cfMode()).toBeGreaterThan(Date.now());
    // It may have been a short outage: an hour, not a day.
    expect(await cfMode()).toBeLessThanOrEqual(Date.now() + 60 * 60 * 1000);
  });

  test('a timeout is not a challenge: it fails, with no WebView and no CF mode', async () => {
    const timeout = Object.assign(new Error('Request timed out'), { name: 'TimeoutError' });
    kyFails(timeout);
    await expect(getUrl(URL_)).rejects.toBe(timeout);
    await expect(background(URL_)).rejects.toBe(timeout);
    expect(fetchViaWebView).not.toHaveBeenCalled();
    expect(await cfMode()).toBeUndefined();
  });

  test('a WebView failure after a challenge is not retried through another WebView', async () => {
    kyAnswers('<script>window._cf_chl_opt={}</script>');
    const webviewError = Object.assign(new Error('520'), { status: 520, response: { status: 520 } });
    fetchViaWebView.mockRejectedValueOnce(webviewError);
    await expect(getUrl(URL_)).rejects.toBe(webviewError);
    expect(fetchViaWebView).toHaveBeenCalledTimes(1);
  });

  test('other errors (404) pass through', async () => {
    const notFound = httpError(404);
    kyFails(notFound);
    await expect(background(URL_)).rejects.toBe(notFound);
    expect(await cfMode()).toBeUndefined();
  });

  test('a bulk request never opens the WebView, even when the caller allows it', async () => {
    kyAnswers('<script>window._cf_chl_opt={}</script>');
    await expect(getUrl(URL_, false, { bulk: true })).rejects.toBeInstanceOf(CloudflareBlockedError);
    expect(fetchViaWebView).not.toHaveBeenCalled();
  });

  test('in CF mode the reader goes straight to the WebView; a background request still asks ky', async () => {
    await AsyncStorage.setItem('cf_domains', JSON.stringify({ 'archiveofourown.org': Date.now() + 60000 }));
    await expect(getUrl(URL_)).resolves.toBe('<html>from webview</html>');
    expect(ky.get).not.toHaveBeenCalled();
    kyAnswers('<html>work</html>');
    await expect(background(URL_)).resolves.toBe('<html>work</html>');
    expect(fetchViaWebView).toHaveBeenCalledTimes(1);
  });
});

test.each([404, 503, 520])(
  "a page refused with %i leaves its status and address in the device's log, not the login session sent with it",
  async status => {
    const { console: device, lines } = deviceLog();
    const error = refusedPage(status, URL_);
    kyFails(error);
    await expect(background(URL_)).rejects.toBe(error);
    // As fetchWork, the downloads and the screens do.
    device.error('Error fetching work 1:', error);
    expect(lines).toEqual([expect.stringContaining(`status code ${status}: GET ${URL_}`)]);
    expect(lines[0]).not.toContain(SESSION);
    // What the app reads of it.
    expect(error.response.status).toBe(status);
    expect(error.response.headers.get('Retry-After')).toBe('60');
  },
);

describe('two-week re-login notice', () => {
  // checkStaleLogin reads the keychain at most once an hour, so each test loads a
  // fresh copy of the module (with its own copies of the mocks).
  const fresh = () => {
    let mod, m;
    jest.isolateModules(() => {
      mod = require('../../main/web/requestManager');
      m = mocks();
    });
    return { check: mod.checkStaleLogin, getUrl: mod.default, m };
  };
  const OUT = '<a href="/users/login">Log In</a>';
  const staleIso = () => new Date(Date.now() - LOGIN_LIFETIME_MS - 60000).toISOString();
  // isolateModules gives the fresh module its own copies of the mocks.
  const mocks = () => ({
    Toast: require('react-native-toast-message'),
    Credentials: require('../../main/storage/Credentials'),
    login: require('../../main/web/account/login'),
    logout: require('../../main/web/account/logout'),
    app: require('../../main/app'),
  });

  test('a stale login with a saved password: tapping signs in again with the password string', async () => {
    const { check, m } = fresh();
    m.Credentials.getLastLogin.mockResolvedValue(staleIso());
    m.Credentials.hasSavedPassword.mockResolvedValue(true);
    m.Credentials.getCredsPasswd.mockResolvedValue({ username: 'reader', password: 'pw', service: 'creds_passwd' });
    m.login.handleLogin.mockResolvedValue(undefined);

    await expect(check(OUT)).resolves.toBe(true);
    expect(m.Toast.show).toHaveBeenCalledTimes(1);
    expect(m.Toast.show.mock.calls[0][0].text2).toBe('login_stale_body_relogin');
    // The session ends here (the password stays: endLocalSession keeps it).
    expect(m.logout.endLocalSession).toHaveBeenCalledTimes(1);

    await m.Toast.show.mock.calls[0][0].onPress();
    expect(m.login.handleLogin).toHaveBeenCalledWith('reader', 'pw');
    expect(m.logout.endLocalSession).toHaveBeenCalledTimes(1);
  });

  test('a failed re-login says so and keeps the saved password', async () => {
    const { check, m } = fresh();
    m.Credentials.getLastLogin.mockResolvedValue(staleIso());
    m.Credentials.hasSavedPassword.mockResolvedValue(true);
    m.Credentials.getCredsPasswd.mockResolvedValue({ username: 'reader', password: 'pw' });
    m.login.handleLogin.mockRejectedValue('Login failed');

    await check(OUT);
    await m.Toast.show.mock.calls[0][0].onPress();
    expect(m.Toast.show).toHaveBeenCalledTimes(2);
    expect(m.Toast.show.mock.calls[1][0].text2).toBe('Login failed');
    expect(m.logout.endLocalSession).toHaveBeenCalledTimes(1);
  });

  test('a second tap while signing in sends nothing more', async () => {
    const { check, m } = fresh();
    m.Credentials.getLastLogin.mockResolvedValue(staleIso());
    m.Credentials.hasSavedPassword.mockResolvedValue(true);
    m.Credentials.getCredsPasswd.mockResolvedValue({ username: 'reader', password: 'pw' });
    let finish;
    m.login.handleLogin.mockReturnValue(new Promise(r => (finish = r)));

    await check(OUT);
    const { onPress } = m.Toast.show.mock.calls[0][0];
    const first = onPress();
    await onPress();
    finish();
    await first;
    expect(m.login.handleLogin).toHaveBeenCalledTimes(1);
  });

  test('a login made while the check ran is kept', async () => {
    const { check, m } = fresh();
    m.Credentials.getLastLogin
      .mockResolvedValueOnce(staleIso())
      .mockResolvedValueOnce(new Date().toISOString());
    m.Credentials.hasSavedPassword.mockResolvedValue(false);

    await check(OUT);
    expect(m.logout.endLocalSession).not.toHaveBeenCalled();
    expect(m.Toast.show).not.toHaveBeenCalled();
  });

  test('a stale login without a saved password is logged out here; tapping opens Account', async () => {
    const { check, m } = fresh();
    m.Credentials.getLastLogin.mockResolvedValue(staleIso());
    m.Credentials.hasSavedPassword.mockResolvedValue(false);

    await check(OUT);
    expect(m.logout.endLocalSession).toHaveBeenCalledTimes(1);
    await m.Toast.show.mock.calls[0][0].onPress();
    expect(m.Credentials.getCredsPasswd).not.toHaveBeenCalled();
    expect(m.login.handleLogin).not.toHaveBeenCalled();
    expect(m.app.navigationRef.navigate).toHaveBeenCalledWith('Account', {});
  });

  test('a login under way is left alone', async () => {
    const { check, m } = fresh();
    m.Credentials.getLastLogin.mockResolvedValue(staleIso());
    m.login.isLoginInProgress.mockReturnValue(true);
    await check(OUT);
    expect(m.logout.endLocalSession).not.toHaveBeenCalled();
    expect(m.Toast.show).not.toHaveBeenCalled();
  });

  test('an old stored time with a signed-in page (a reader upgrading): renewed, nothing cleared', async () => {
    const { getUrl: get, m } = fresh();
    m.Credentials.getLastLogin.mockResolvedValue(staleIso());
    require('ky').default.get.mockReturnValue({ text: () => Promise.resolve('<a href="/users/logout">Log Out</a>') });
    await get(URL_, true, { bulk: false });
    await new Promise(r => setImmediate(r));
    expect(m.logout.endLocalSession).not.toHaveBeenCalled();
    expect(m.Toast.show).not.toHaveBeenCalled();
    expect(m.Credentials.setLastLogin).toHaveBeenCalledTimes(1);
  });

  test('a login starting while the stored time is read is left alone', async () => {
    const { check, m } = fresh();
    m.Credentials.getLastLogin.mockResolvedValue(staleIso());
    m.login.isLoginInProgress.mockReturnValueOnce(false).mockReturnValue(true);
    await check(OUT);
    expect(m.logout.endLocalSession).not.toHaveBeenCalled();
  });

  test('a page whose request began before or during a login is not checked', async () => {
    const { getUrl: get, m } = fresh();
    m.Credentials.getLastLogin.mockResolvedValue(staleIso());
    const ky_ = require('ky').default;
    ky_.get.mockReturnValue({ text: () => Promise.resolve(OUT) });
    m.login.loginStamp.mockReturnValueOnce(0).mockReturnValueOnce(1); // a login started meanwhile
    await get(URL_, true, { bulk: false });
    m.login.loginStamp.mockReturnValueOnce(null).mockReturnValueOnce(1); // sent during a login
    await get(URL_, true, { bulk: false });
    await new Promise(r => setImmediate(r));
    expect(m.Credentials.getLastLogin).not.toHaveBeenCalled();
    expect(m.logout.endLocalSession).not.toHaveBeenCalled();
  });

  test('ky sends the session cookie', async () => {
    kyAnswers('<html>work</html>');
    await getUrl(URL_);
    expect(ky.get.mock.calls[0][1].credentials).toBe('include');
  });

  test('a recent login shows nothing', async () => {
    const { check, m } = fresh();
    m.Credentials.getLastLogin.mockResolvedValue(new Date().toISOString());
    await expect(check(OUT)).resolves.toBe(false);
    expect(m.Credentials.getLastLogin).toHaveBeenCalledTimes(1);
    expect(m.Toast.show).not.toHaveBeenCalled();
  });

  test('a signed-in AO3 page renews the stored time; a signed-out one does not', async () => {
    const { getUrl: get, m } = fresh();
    m.Credentials.getLastLogin.mockResolvedValue(new Date().toISOString());
    const ky_ = require('ky').default;
    ky_.get.mockReturnValue({ text: () => Promise.resolve('<a href="/users/login">Log In</a>') });
    await get(URL_);
    await new Promise(r => setImmediate(r));
    expect(m.Credentials.setLastLogin).not.toHaveBeenCalled();
    ky_.get.mockReturnValue({ text: () => Promise.resolve('<a href="/users/logout">Log Out</a>') });
    await get(URL_);
    await new Promise(r => setImmediate(r));
    expect(m.Credentials.setLastLogin).toHaveBeenCalledTimes(1);
  });

  test.each([["the reader's own", false], ['a background one', true]])(
    'a page asked for with the session runs the check: %s',
    async (_, noWebview) => {
      const { getUrl: get, m } = fresh();
      m.Credentials.getLastLogin.mockResolvedValue(staleIso());
      m.login.isLoginInProgress.mockReturnValue(false);
      require('ky').default.get.mockReturnValue({ text: () => Promise.resolve(OUT) });
      await get(URL_, noWebview, { bulk: false });
      await new Promise(r => setImmediate(r));
      expect(m.logout.endLocalSession).toHaveBeenCalledTimes(1);
    },
  );

  test('one from the WebView, whose cookies can be others, does not', async () => {
    const { getUrl: get, m } = fresh();
    m.Credentials.getLastLogin.mockResolvedValue(staleIso());
    m.login.isLoginInProgress.mockReturnValue(false);
    require('ky').default.get.mockReturnValue({ text: () => Promise.resolve(CHECK) });
    require('../../main/web/WebviewFetcher').fetchViaWebView.mockResolvedValue(OUT);
    await expect(get(URL_)).resolves.toBe(OUT);
    await new Promise(r => setImmediate(r));
    expect(m.logout.endLocalSession).not.toHaveBeenCalled();
  });
});
