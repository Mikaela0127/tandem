// Logging out: AO3 is told first, while this phone still holds the session, and
// then the session, the saved password and every cookie are removed here.
//
// AO3 (otwarchive, Devise) signs out on DELETE /users/logout with a CSRF token;
// GET /users/logout only shows a confirm page, or redirects to the front page when
// nobody is signed in. A browser sends the DELETE as a form POST with
// _method=delete, which is what is sent here. Signing out on AO3 also ends
// "remember me" on the reader's other devices, as AO3's own Log Out link does.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { UNFINISHED_LOGOUT_KEY } from '../../translation/deviceOnlyKeys';
import { finishBeforeQuit } from '../../utils/beforeQuit';
import { IS_MAC } from '../../utils/tablet';
import { pacedFetch } from '../pacedFetch';
import { AO3_USER_AGENT } from '../userAgent';
import { endSessionGeneration, looksSignedOut } from './staleLogin';
import {
  clearAllCookies,
  deleteCredsPasswd,
  deleteCredsToken,
  deleteLastLogin,
  dropDoubleSession,
  getCredsToken,
  runAll,
} from '../../storage/Credentials';
import { forLog } from '../hideFromLog';

const DomParser = require('react-native-html-parser').DOMParser;

export const LOGOUT_URL = 'https://archiveofourown.org/users/logout';
// For each of the two requests. A Mac app that was closed meanwhile has 35 seconds for all of it.
export const LOGOUT_TIMEOUT_MS = (IS_MAC ? 15 : 20) * 1000;

// A request already on its way when the reader logs out (a library update, say)
// can bring back a Set-Cookie for the old session after the cookies were cleared.
// The cookies are cleared once more after it has had time to answer, unless the
// reader has logged in again by then.
export const COOKIE_SWEEP_MS = 45 * 1000;

const byTag = (node, tag) => Array.from(node.getElementsByTagName(tag) || []);

// The CSRF token to sign out with: the one in the confirm page's logout form, or
// else the page's csrf-token meta tag (Rails accepts that one for any form).
export function findLogoutToken(html) {
  const doc = new DomParser({ errorHandler: () => {} }).parseFromString(
    html,
    'text/html',
  );
  for (const form of byTag(doc, 'form')) {
    if (!/\/users\/logout\b/.test(form.getAttribute('action') || '')) continue;
    const input = byTag(form, 'input').find(
      i => i.getAttribute('name') === 'authenticity_token',
    );
    if (input?.getAttribute('value')) return input.getAttribute('value');
  }
  const meta = byTag(doc, 'meta').find(
    m => m.getAttribute('name') === 'csrf-token',
  );
  return meta?.getAttribute('content') || null;
}

async function withTimeout(fetchImpl, url, init, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      ...init,
      signal: controller.signal,
    });
    return { response, html: await response.text() };
  } finally {
    clearTimeout(timer);
  }
}

// Asks AO3 to end the session. Two requests at most, both paced as reader actions.
// Returns 'signed-out', 'not-signed-in' (AO3 had no session for this phone), or
// 'failed' (the session may still be open there: an error status, or a page that
// shows neither state, such as a Cloudflare check). Network errors and pauses AO3
// asked for are thrown.
export async function sendAo3Logout({
  fetchImpl = pacedFetch,
  timeoutMs = LOGOUT_TIMEOUT_MS,
} = {}) {
  const headers = {
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'User-Agent': AO3_USER_AGENT,
  };
  const confirm = await withTimeout(
    fetchImpl,
    LOGOUT_URL,
    { credentials: 'include', headers },
    timeoutMs,
  );
  if (!confirm.response.ok) return 'failed';
  // Redirected away from the confirm page to a signed-out page: nobody is signed in.
  if (confirm.response.url && !confirm.response.url.startsWith(LOGOUT_URL)) {
    return looksSignedOut(confirm.html) ? 'not-signed-in' : 'failed';
  }

  const token = findLogoutToken(confirm.html);
  if (!token) return 'failed';

  const body = new FormData();
  body.append('_method', 'delete');
  body.append('authenticity_token', token);
  const done = await withTimeout(
    fetchImpl,
    LOGOUT_URL,
    {
      method: 'POST',
      body,
      credentials: 'include',
      headers: { ...headers, Referer: LOGOUT_URL },
    },
    timeoutMs,
  );
  return done.response.ok && looksSignedOut(done.html)
    ? 'signed-out'
    : 'failed';
}

// Removes the session, the saved password and username, the last-login time and
// every cookie from this phone. Each step runs even if one before it failed (in
// deleteCredsToken, the cookies are cleared even if the keychain fails); the
// first failure is thrown at the end.
export async function clearLocalSession({
  steps = [deleteCredsToken, deleteCredsPasswd, deleteLastLogin],
} = {}) {
  endSessionGeneration();
  await runAll(steps);
}

// From the first step of a logout until nothing of the login can come back, a mark says that it is not
// finished: the app may end before that, or the keychain refuse. The next start then does the rest. A login
// that is stored since must not be taken for the old one: the mark goes with it (see keepLogin).
const markLogout = () => AsyncStorage.setItem(UNFINISHED_LOGOUT_KEY, '1').catch(() => {});
export const forgetLogout = () => {
  stopSweep();
  sweepAgain = nothingDue;
  return AsyncStorage.removeItem(UNFINISHED_LOGOUT_KEY);
};

// Clears the cookies once more after COOKIE_SWEEP_MS, unless a session token is
// stored again by then. One sweep at a time; logging in cancels it (login()
// calls cancelCookieSweep), so it cannot clear the cookies of a login under way.
let sweepTimer = null;
let clearSweepTimer = clearTimeout;
// Bumped by every cancel, so a sweep already running when a login starts stops
// before it clears anything.
let sweepGeneration = 0;
const nothingDue = () => {};
let sweepAgain = nothingDue;

/** After a login that has failed: the sweep that it cancelled is due again. */
export const resumeCookieSweep = () => sweepAgain();

function stopSweep() {
  sweepGeneration += 1;
  if (sweepTimer !== null) clearSweepTimer(sweepTimer);
  sweepTimer = null;
}

// The logout under way, or the rest of one. One at a time, and a login waits for it.
let clearing = Promise.resolve();
function inTurn(task) {
  const done = clearing.then(task);
  clearing = done.catch(() => {});
  return done;
}

// Ends the session on this phone after AO3 has shown it ended: the session token,
// cookies and last-login time go; a saved password and the username stay. A login that
// begins meanwhile waits for it. The time goes first: the app counts as logged in by it, and
// with the token left the page Account asks AO3 again, should the app end in between.
export function endLocalSession() {
  return inTurn(() => clearLocalSession({ steps: [deleteLastLogin, deleteCredsToken] }));
}

/** Once no logout is under way: what is stored then is what is left. */
export const logoutDone = () => clearing;

/** Before a login. Without the sweep the mark stays until the login is stored. */
export async function cancelCookieSweep() {
  loginTried = true;
  stopSweep();
  await clearing;
  stopSweep();
}

/** `finished`: the rest of the logout has worked. If not, a token that is stored may be the old one. */
export function scheduleCookieSweep({
  finished = true,
  delayMs = COOKIE_SWEEP_MS,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  hasSession = async () => Boolean(await getCredsToken()),
  clearCookies = clearAllCookies,
} = {}) {
  stopSweep();
  sweepAgain = () => scheduleCookieSweep({ finished, delayMs, setTimer, clearTimer, hasSession, clearCookies });
  clearSweepTimer = clearTimer;
  sweepTimer = setTimer(() => {
    sweepTimer = null;
    const generation = sweepGeneration;
    (async () => {
      const signedIn = finished && (await hasSession());
      if (generation !== sweepGeneration) return;
      if (!signedIn) await clearCookies();
      if (finished && generation === sweepGeneration) await forgetLogout();
    })().catch(error => console.error('Cookie sweep failed:', forLog(error)));
  }, delayMs);
}

async function clearHere({ clearLocal = clearLocalSession, sweep = scheduleCookieSweep } = {}) {
  let finished = false;
  try {
    await clearLocal();
    finished = true;
  } finally {
    // The next opening of the app's screen tries again. On a Mac the keychain would ask the reader again.
    if (!finished && !IS_MAC) atStart = null;
    sweep({ finished });
  }
}

let atStart = null;
let loginTried = false;

/**
 * At the start of the app: the rest of a logout that the last run did not finish. Android can open the
 * app's screen again while the same run goes on. A login may be under way by then: nothing is taken out
 * once the reader has tried to log in.
 */
export const finishInterruptedLogout = () =>
  loginTried ? clearing : (atStart ??= inTurn(async () => {
    if (!(await AsyncStorage.getItem(UNFINISHED_LOGOUT_KEY))) {
      // Here, as the library update can start without the app's screen.
      await dropDoubleSession();
      return;
    }
    await clearHere({
      clearLocal: async () => {
        // macOS would ask the reader at every step. After a no to this one the rest waits for the next start.
        if (IS_MAC) {
          await clearAllCookies();
          await getCredsToken({ orThrow: true });
        }
        await clearLocalSession();
      },
    });
  }).catch(error => console.error('The logout is not finished yet:', forLog(error))));

// Logs out: AO3 first, then this phone, whatever AO3 answered. Returns what AO3
// answered ('signed-out', 'not-signed-in' or 'failed'); throws only when the local
// clean-up failed.
export const logout = options => {
  logouts += 1;
  return finishBeforeQuit(() => inTurn(() => logOut(options)));
};

let logouts = 0;
/** Tells a login whether the reader has logged out since it began: that is their last word then. */
export const logoutStamp = () => logouts;

async function logOut({ sendLogout = sendAo3Logout, ...here } = {}) {
  await markLogout();
  let remote;
  try {
    remote = await sendLogout();
  } catch (error) {
    console.warn('AO3 logout was not sent:', forLog(error));
    remote = 'failed';
  }
  await clearHere(here);
  return remote;
}
