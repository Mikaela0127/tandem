// Logging out: AO3 is told first, while this phone still holds the session, and
// then the session, the saved password and every cookie are removed here.
//
// AO3 (otwarchive, Devise) signs out on DELETE /users/logout with a CSRF token;
// GET /users/logout only shows a confirm page, or redirects to the front page when
// nobody is signed in. A browser sends the DELETE as a form POST with
// _method=delete, which is what is sent here. Signing out on AO3 also ends
// "remember me" on the reader's other devices, as AO3's own Log Out link does.
import { pacedFetch } from '../pacedFetch';
import { AO3_USER_AGENT } from '../userAgent';
import { endSessionGeneration, looksSignedOut } from './staleLogin';
import {
  clearAllCookies,
  deleteCredsPasswd,
  deleteCredsToken,
  deleteLastLogin,
  getCredsToken,
} from '../../storage/Credentials';

const DomParser = require('react-native-html-parser').DOMParser;

export const LOGOUT_URL = 'https://archiveofourown.org/users/logout';
export const LOGOUT_TIMEOUT_MS = 20 * 1000;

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
// every cookie from this phone. Each step runs even if one before it failed; the
// first failure is thrown at the end. deleteCredsToken clears the cookies too;
// they are cleared again in case its keychain part fails first.
export async function clearLocalSession({
  steps = [
    deleteCredsToken,
    clearAllCookies,
    deleteCredsPasswd,
    deleteLastLogin,
  ],
} = {}) {
  endSessionGeneration();
  let firstError = null;
  for (const step of steps) {
    try {
      await step();
    } catch (error) {
      firstError = firstError || error;
    }
  }
  if (firstError) throw firstError;
}

// Clears the cookies once more after COOKIE_SWEEP_MS, unless a session token is
// stored again by then. One sweep at a time; logging in cancels it (login()
// calls cancelCookieSweep), so it cannot clear the cookies of a login under way.
let sweepTimer = null;
let clearSweepTimer = clearTimeout;

export function cancelCookieSweep() {
  if (sweepTimer !== null) clearSweepTimer(sweepTimer);
  sweepTimer = null;
}

export function scheduleCookieSweep({
  delayMs = COOKIE_SWEEP_MS,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  hasSession = async () => Boolean(await getCredsToken()),
  clearCookies = clearAllCookies,
} = {}) {
  cancelCookieSweep();
  clearSweepTimer = clearTimer;
  sweepTimer = setTimer(() => {
    sweepTimer = null;
    (async () => {
      if (!(await hasSession())) await clearCookies();
    })().catch(error => console.error('Cookie sweep failed:', error));
  }, delayMs);
}

// Logs out: AO3 first, then this phone, whatever AO3 answered. Returns what AO3
// answered ('signed-out', 'not-signed-in' or 'failed'); throws only when the local
// clean-up failed.
export async function logout({
  sendLogout = sendAo3Logout,
  clearLocal = clearLocalSession,
  sweep = scheduleCookieSweep,
} = {}) {
  let remote;
  try {
    remote = await sendLogout();
  } catch (error) {
    console.warn('AO3 logout was not sent:', error?.name || error);
    remote = 'failed';
  }
  try {
    await clearLocal();
  } finally {
    sweep();
  }
  return remote;
}
