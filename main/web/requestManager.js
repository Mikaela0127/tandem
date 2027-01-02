import ky from 'ky';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fetchViaWebView } from './WebviewFetcher';
import { ao3Pacer, followUp } from './ao3Pace';
import { isCFChallenge, refusalKind } from './cloudflare';
import { forLog, hideFromLog } from './hideFromLog';
import { isForMembers, noteReadersOf, staysHidden } from './memberWorks';
import { showPauseNotice } from './pauseNotice';
import { AO3_USER_AGENT } from './userAgent';
import { Platform } from 'react-native';
import {
  getCredsPasswd,
  getLastLogin,
  getUsername,
  hasSavedPassword,
  setLastLogin,
} from '../storage/Credentials';
import Toast from 'react-native-toast-message';
import i18n from 'i18next';
import { navigationRef } from '../app';
import { handleLogin, isLoginInProgress, loginStamp } from './account/login';
import { endLocalSession } from './account/logout';
import { createSessionSeen, createStaleLoginCheck, isLoginStale } from './account/staleLogin';

const AO3_HOST = 'archiveofourown.org';
const CF_STORAGE_KEY = 'cf_domains';
const CF_MODE_DURATION = 24 * 60 * 60 * 1000; // 24 hours
// After a status that may have been a short outage rather than a block.
const CF_MODE_UNCLEAR = 60 * 60 * 1000;

async function getCFMap() {
  const raw = await AsyncStorage.getItem(CF_STORAGE_KEY);
  return raw ? JSON.parse(raw) : {};
}

async function isCFMode(domain) {
  const map = await getCFMap();
  if (!map[domain]) return false;
  if (Date.now() > map[domain]) {
    delete map[domain];
    await AsyncStorage.setItem(CF_STORAGE_KEY, JSON.stringify(map));
    return false;
  }
  return true;
}

// Whether what turned the mode on was a check. After a status that may have been an outage it is never on for longer
// than CF_MODE_UNCLEAR; the last hour of the other one counts as such, too.
async function isCheckCertain(domain) {
  return (await getCFMap())[domain] - Date.now() > CF_MODE_UNCLEAR;
}

async function enableCFMode(domain, duration = CF_MODE_DURATION) {
  const map = await getCFMap();
  map[domain] = Date.now() + duration;
  await AsyncStorage.setItem(CF_STORAGE_KEY, JSON.stringify(map));
}

// A background request (noWebview) that Cloudflare stopped. It cannot show the
// WebView that would get past the challenge, so it fails; CF mode is on, so the
// next request the reader makes goes through the WebView.
export class CloudflareBlockedError extends Error {
  constructor(url) {
    super('Cloudflare is checking requests to AO3; open a page to continue');
    this.name = 'CloudflareBlockedError';
    this.url = url;
  }
}

// ky's default retry statuses without 429: ky would wait out Retry-After and ask
// again; ao3Pace handles AO3's 429 instead. For the others ky waits at most
// 30 seconds (its default has no upper limit), and asks again once (its default is
// twice), for a request the reader is waiting on.
const KY_RETRY = {
  limit: 1,
  statusCodes: [408, 413, 500, 502, 503, 504],
  maxRetryAfter: 30 * 1000,
};
const NO_RETRY = { limit: 0 };

const goToAccount = () => navigationRef.navigate('Account', {});

// AO3 served a page signed out that was asked for with the session, and no signed-in
// page has been seen for two weeks: the session has ended, so it ends on this phone
// too (session token, cookies, last-login time). A saved password and the username
// are kept: a reader with a saved password can sign in again from the notice, anyone
// else from Account.
let reloginInFlight = false;

async function onLoginStale() {
  const t = i18n.t;
  // The check runs beside other requests: a login made or under way is kept.
  if (isLoginInProgress()) return;
  const stored = await getLastLogin();
  if (isLoginInProgress() || !isLoginStale(stored, Date.now())) return;
  await endLocalSession();
  const canSignInAgain = await hasSavedPassword();
  Toast.show({
    type: 'error',
    text1: t('login_stale_title'),
    text2: t(canSignInAgain ? 'login_stale_body_relogin' : 'login_stale_body'),
    onPress: async () => {
      Toast.hide();
      if (!canSignInAgain) {
        goToAccount();
        return;
      }
      if (reloginInFlight) return;
      reloginInFlight = true;
      try {
        const creds = await getCredsPasswd();
        if (!creds?.password) {
          goToAccount();
          return;
        }
        // getCredsPasswd returns { username, password }: pass the password alone.
        await handleLogin(creds.username || (await getUsername()), creds.password);
      } catch (e) {
        // The saved password is kept: the network fails as often as a password
        // changes, and logging in from Account replaces it.
        Toast.show({
          type: 'error',
          text1: t('login_stale_relogin_failed'),
          text2: typeof e === 'string' ? e : e?.message,
          onPress: goToAccount,
        });
      } finally {
        reloginInFlight = false;
      }
    },
  });
}

export const checkStaleLogin = createStaleLoginCheck({ getLastLogin, onStale: onLoginStale });
const noteSessionSeen = createSessionSeen({ getLastLogin, setLastLogin });

// `bulk`: a background request (downloads, library updates, whole-work jobs),
// paced by ao3Pace. Requests that cannot show a WebView are background ones.
// `signal`: a bulk request still waiting for its turn when it fires is dropped
// (RequestCancelledError) and never reaches AO3.
// `guest`: for a bulk request for a page of a work, which then goes out without the
// reader's session where it can (guestFirst): `{ url, isEnough }`, the address for a
// guest and whether the page (its HTML) will do.
export default async function getUrl(url, noWebview = false, { bulk = noWebview, signal, guest } = {}) {
  const { hostname } = new URL(url);
  const stampBefore = loginStamp();

  const askAsReader = () => fetchPage(url, hostname, noWebview, bulk);
  const task = bulk && guest ? () => guestFirst(url, guest, askAsReader) : askAsReader;
  const { html, from } = await ao3Pacer.run(task, { bulk, url, onBlocked: showPauseNotice, signal });
  // What the page shows about the session: a signed-in page renews the stored
  // time; a signed-out one may end the session here. A page for a guest always looks
  // signed out and says nothing about it.
  if (hostname === AO3_HOST && from !== 'guest') {
    noteSessionSeen(html);
    // Not for a request sent before or during a login: it carried the old cookie.
    const sameLogin = stampBefore !== null && stampBefore === loginStamp();
    if (from === 'session' && sameLogin) checkStaleLogin(html).catch(error => console.error(forLog(error)));
  }
  return html;
}

// Cloudflare can stop a guest and let the reader through, who has the cookie of a check
// that was passed. For a while no page is then asked for as a guest.
let guestsStoppedUntil = 0;
// Since a guest last got a page: how often the reader got one where Cloudflare's answer to
// the guest was unclear. Once can be a short outage.
let timesUnclear = 0;

// Whether there is a session to leave out: the time of the last login is stored for as
// long as a login lasts. While one is under way, or when the keychain cannot be read, the
// answer is no, and a request goes out with the cookies that there are.
export const isLoggedIn = async () => loginStamp() !== null && Boolean(await getLastLogin());

// AO3 counts every page of a work that it gives to a logged-in reader as a visit in the
// reader's history, with its time (otwarchive, Reading.update_or_create). What the app
// asks for by itself is no visit, so it goes out without the session. Only where a guest
// does not get the page, or not all of it, a second request goes out with it, unless the
// reader is known to get no more.
async function guestFirst(url, guest, askAsReader) {
  if (!(await isLoggedIn())) return askAsReader();
  const workId = /\/works\/(\d+)/.exec(url)?.[1];
  const withSession = async () => {
    const page = await askAsReader();
    await noteReadersOf(workId, page.html);
    return page;
  };
  // An outage says nothing about guests. If they are stopped after all, that costs one request.
  const isStopped = Date.now() < guestsStoppedUntil || (await isCheckCertain(AO3_HOST).catch(() => true));
  if (isStopped || (await isForMembers(workId))) return withSession();

  const { html, refusal } = await fetchAsGuest(guest.url);
  if (!refusal) {
    timesUnclear = 0;
    await noteReadersOf(workId, html);
    const isAnswer = guest.isEnough(html) || (await staysHidden(workId, html));
    return isAnswer ? { html, from: 'guest' } : followUp(withSession);
  }
  return followUp(async () => {
    const page = await withSession();
    if (refusal === 'unclear') timesUnclear += 1;
    if (refusal !== 'unclear' || timesUnclear > 1) guestsStoppedUntil = Date.now() + CF_MODE_UNCLEAR;
    return page;
  });
}

// The page that AO3 gives a guest, { html }, or { refusal } when Cloudflare stopped the
// request: what refusalKind calls it. Without credentials no stored cookie is sent and none
// is stored, on both systems: a guest's would take the place of the reader's session. On iOS
// that holds up to a redirect: from there on React Native sends the stored cookies all the
// same (RCTHTTPRequestHandler.mm). On Android the header goes along: where AO3 leads on, from
// a chapter that is gone, the address loses its "view_adult", and the notice for adults would
// come in place of the work.
async function fetchAsGuest(url) {
  try {
    const html = await ky
      .get(url, {
        retry: NO_RETRY,
        credentials: 'omit',
        headers: { 'User-Agent': AO3_USER_AGENT, Cookie: 'view_adult=true' },
      })
      .text();
    return isCFChallenge(html) ? { refusal: 'cloudflare' } : { html };
  } catch (err) {
    hideFromLog(err);
    const refusal = await refusalKind(err?.response);
    if (refusal) return { refusal };
    throw err;
  }
}

// The page and where it is from: the 'session', or the 'webview' with cookies of its own.
async function fetchPage(url, hostname, noWebview, bulk = false) {
  // A bulk request runs in the background queue: it never waits on a WebView.
  if (bulk || !(Platform.OS === 'ios' || Platform.OS === 'android')) {
    noWebview = true;
  }

  if (!noWebview && await isCFMode(hostname)) {
    console.log('using webview to fetch the page');
    return { html: await fetchViaWebView(url), from: 'webview' };
  }

  // A timeout is not a sign of Cloudflare (AO3 or the network was slow) and fails like
  // any error. So does AO3's own 403 or 503: see refusalKind.
  let html;
  try {
    // A bulk request gets no ky retries: each would go out inside the same pacer
    // slot, and a library update over a struggling AO3 would send three requests
    // per work. The pacer's own attempts are spaced like any other bulk request.
    html = await ky
      .get(url, {
        retry: bulk ? NO_RETRY : KY_RETRY,
        // Send the session cookie as the reader actions (pacedFetch) do.
        credentials: 'include',
        headers: { 'User-Agent': AO3_USER_AGENT },
      })
      .text();
  } catch (err) {
    hideFromLog(err);
    const kind = await refusalKind(err?.response);
    if (kind === null || (kind === 'unclear' && noWebview)) throw err;
    if (kind === 'unclear') {
      // CF mode only once the WebView got the page that ky could not: when AO3 is
      // down it fails too, and the next requests need not go through it.
      const page = { html: await fetchViaWebView(url, { cfWarning: true }), from: 'webview' };
      await enableCFMode(hostname, CF_MODE_UNCLEAR);
      return page;
    }
    html = null;
  }

  if (html !== null && !isCFChallenge(html)) {
    console.log('fetched the page via ky.');
    return { html, from: 'session' };
  }

  await enableCFMode(hostname);
  // The WebView load runs in this same pacer slot. A background request never
  // opens it: a hidden WebView would hold the queue, and a challenge needs the reader.
  if (noWebview) throw new CloudflareBlockedError(url);
  return { html: await fetchViaWebView(url, { cfWarning: true }), from: 'webview' };
}
