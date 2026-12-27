import ky from 'ky';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fetchViaWebView } from './WebviewFetcher';
import { ao3Pacer } from './ao3Pace';
import { isCFChallenge, refusalKind } from './cloudflare';
import { hideFromLog } from './hideFromLog';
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
export default async function getUrl(url, noWebview = false, { bulk = noWebview, signal } = {}) {
  const { hostname } = new URL(url);
  const stampBefore = loginStamp();

  const { html, from } = await ao3Pacer.run(() => fetchPage(url, hostname, noWebview, bulk), {
    bulk,
    url,
    onBlocked: showPauseNotice,
    signal,
  });
  // What the page shows about the session: a signed-in page renews the stored
  // time; a signed-out one may end the session here.
  if (hostname === AO3_HOST) {
    noteSessionSeen(html);
    // Not for a request sent before or during a login: it carried the old cookie.
    const sameLogin = stampBefore !== null && stampBefore === loginStamp();
    if (from === 'session' && sameLogin) checkStaleLogin(html).catch(error => console.error(error));
  }
  return html;
}

// The page and where it is from: the 'session', or the 'webview' with cookies of its own.
async function fetchPage(url, hostname, noWebview, bulk = false) {
  // A bulk request runs in the background queue: it never waits on a WebView.
  if (bulk || !(Platform.OS === 'ios' || Platform.OS === 'android')) {
    noWebview = true;
  }

  if (!noWebview && await isCFMode(hostname)) {
    console.log(`using webview to fetch ${url}`);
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
    console.log(`fetched ${url} via ky.`);
    return { html, from: 'session' };
  }

  await enableCFMode(hostname);
  // The WebView load runs in this same pacer slot. A background request never
  // opens it: a hidden WebView would hold the queue, and a challenge needs the reader.
  if (noWebview) throw new CloudflareBlockedError(url);
  return { html: await fetchViaWebView(url, { cfWarning: true }), from: 'webview' };
}
