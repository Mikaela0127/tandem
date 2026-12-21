import ky, { TimeoutError } from 'ky';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fetchViaWebView } from './WebviewFetcher';
import { ao3Pacer } from './ao3Pace';
import { showPauseNotice } from './pauseNotice';
import { AO3_USER_AGENT } from './userAgent';
import { Platform } from 'react-native';
import {
  deleteCredsPasswd,
  deleteCredsToken,
  deleteLastLogin,
  getCredsPasswd,
  getLastLogin,
  getUsername,
  hasStoredPassword,
} from '../storage/Credentials';
import Toast from 'react-native-toast-message';
import { navigationRef } from '../app';
import { handleLogin } from './account/login';

const CF_STORAGE_KEY = 'cf_domains';
const CF_MODE_DURATION = 24 * 60 * 60 * 1000; // 24 hours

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

async function enableCFMode(domain) {
  const map = await getCFMap();
  map[domain] = Date.now() + CF_MODE_DURATION;
  await AsyncStorage.setItem(CF_STORAGE_KEY, JSON.stringify(map));
}

function isCFChallenge(html) {
  return html.includes('_cf_chl_opt');
}

const cloudflareErrorCodes = [
  403, //Unauthorized
  525, //Supposed to be an SSL error but CF uses it to block automated request sometimes
  418, //Don't ask me why, I did have an encounter with CF and this error code using tor exit nodes
  520, //CF specific, "Unknown error"
  522, //CF specific, "Connection Timed Out"
  503, //Used for CF challenges
]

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


// `bulk`: a background request (downloads, library updates, whole-work jobs),
// paced by ao3Pace. Requests that cannot show a WebView are background ones.
// `signal`: a bulk request still waiting for its turn when it fires is dropped
// (RequestCancelledError) and never reaches AO3.
export default async function getUrl(url, noWebview = false, { bulk = noWebview, signal } = {}) {
  const { hostname } = new URL(url);

  if (noWebview) {
    getLastLogin().then(async (time) => {
      try {
        // Only a reader who logged in can be logged out; null means never.
        if (time && Date.now() - Number(time) > 14 * 24 * 60 * 60 * 1000) {
          Toast.show(
            {
              type: 'error',
              text1: "You have been logged out !",
              text2: "It's been two week since you last logged in.",
              onPress: async () => {
                if (await hasStoredPassword()) {
                  try {
                    await handleLogin(await getUsername(), await getCredsPasswd());
                  } catch (e) {
                    Toast.show({
                      type: 'error',
                      text1: "Login failed.",
                      text2: e,
                      onPress: () => {
                        navigationRef.navigate("Account", {});
                      }
                    })

                    deleteLastLogin();
                    deleteCredsPasswd();
                    deleteCredsToken();
                  }
                } else {
                  navigationRef.navigate("Account", {});
                }
              }
            }
          )

          if (!await hasStoredPassword()) {
            deleteLastLogin();
            deleteCredsPasswd();
            deleteCredsToken();
          }
        }
      } catch (error) {
        console.error(error);
      }
    })
  }

  return ao3Pacer.run(() => fetchPage(url, hostname, noWebview, bulk), {
    bulk,
    url,
    onBlocked: showPauseNotice,
    signal,
  });
}

async function fetchPage(url, hostname, noWebview, bulk = false) {
  if (!(Platform.OS === 'ios' || Platform.OS === 'android')) {
    noWebview = true;
  }

  if (!noWebview && await isCFMode(hostname)) {
    console.log(`using webview to fetch ${url}`);
    return fetchViaWebView(url);
  }

  try {
    // A bulk request gets no ky retries: each would go out inside the same pacer
    // slot, and a library update over a struggling AO3 would send three requests
    // per work. The pacer's own attempts are spaced like any other bulk request.
    const html = await ky
      .get(url, { retry: bulk ? NO_RETRY : KY_RETRY, headers: { 'User-Agent': AO3_USER_AGENT } })
      .text();

    if (isCFChallenge(html)) {
      console.log(`isCfChalenged fiered with ${html}`);
      await enableCFMode(hostname);
      return fetchViaWebView(url, { cfWarning: true });
    }

    console.log(`fetched ${url} via ky.`);
    return html;
  } catch (err) {
    if (cloudflareErrorCodes.includes(err?.response?.status)) {
      await enableCFMode(hostname);
      return fetchViaWebView(url, { cfWarning: true });
    }
    if (err instanceof TimeoutError) {
      await enableCFMode(hostname);
      return fetchViaWebView(url, { cfWarning: true });
    }
    throw err;
  }
}