// The "signed in more than two weeks ago" check. AO3's session cookie expires two
// weeks after AO3 last renewed it (otwarchive session_store.rb, expire_after
// DEFAULT_SESSION_LENGTH_IN_WEEKS), and AO3 renews it on every signed-in page. So
// the stored time is the last login or the last signed-in AO3 page seen since
// (createSessionSeen), whichever is later; two weeks after it the session has
// most likely run out. Credentials.js stores the time as an ISO string; older
// builds may have stored milliseconds since 1970.

import { forLog } from '../hideFromLog';

export const LOGIN_LIFETIME_MS = 14 * 24 * 60 * 60 * 1000;
// Requests come in runs (a list and the works opened from it, or an update of the
// library): the check reads the keychain at most this often, so the reader is told once.
export const CHECK_INTERVAL_MS = 60 * 60 * 1000;

// Milliseconds since 1970 from a stored last-login value, or null when there is
// none or it cannot be read.
export function loginTimeMs(stored) {
  if (stored === null || stored === undefined) return null;
  const text = String(stored).trim();
  if (text === '') return null;
  const ms = /^\d+$/.test(text) ? Number(text) : Date.parse(text);
  return Number.isFinite(ms) ? ms : null;
}

// Only a reader who logged in can be logged out: no stored time means never.
export function isLoginStale(stored, now) {
  const at = loginTimeMs(stored);
  return at !== null && now - at > LOGIN_LIFETIME_MS;
}

// Returns check(html), run on each page that AO3 was asked for with the session: the
// reader's own and, of the background requests, those that go out with it. Only a
// page AO3 served signed out can show that the session has ended: on any other
// page (signed in, a Cloudflare check) nothing is read. On a signed-out page it
// reads the stored time (getLastLogin) at most once per intervalMs and calls
// onStale() when it is too old; other calls in that interval return false at once.
export function createStaleLoginCheck({
  getLastLogin,
  onStale,
  now = Date.now,
  intervalMs = CHECK_INTERVAL_MS,
}) {
  let lastCheck = -Infinity;
  return async function check(html) {
    if (!looksSignedOut(html)) return false;
    const t = now();
    // A clock set back (t < lastCheck) does not silence the check.
    if (t >= lastCheck && t - lastCheck < intervalMs) return false;
    lastCheck = t;
    if (!isLoginStale(await getLastLogin(), now())) return false;
    await onStale();
    return true;
  };
}

// A page AO3 served to a signed-in reader links to the logout path from its
// header; a signed-out page links to (or posts to) the login page instead.
export const looksSignedIn = html =>
  typeof html === 'string' && /href="\/users\/logout\b/.test(html);
export const looksSignedOut = html =>
  typeof html === 'string' &&
  !looksSignedIn(html) &&
  /(href|action)="\/users\/login\b/.test(html);

// AO3 says itself that nobody is logged in. This class is on the body of every page that it makes for a guest
// (layouts/application.html.erb, layouts/session.html.erb), above all that an author can write. Its error pages, which are
// the same for everyone, have none, and a network's own login page has not either, though it can have such a link.
export const saysLoggedOut = html =>
  looksSignedOut(html) && /<body\b[^>]*\sclass="logged-out"/.test(html);

// Returns note(html): when AO3 served a signed-in page, the stored time moves up
// to now (AO3 has just renewed the session). At most once per intervalMs, and
// only while a login is stored: a page seen after logging out renews nothing.
// Bumped when the session is cleared on this phone, so a renewal that read the
// stored time just before does not write it back afterwards.
let sessionGeneration = 0;
export function endSessionGeneration() {
  sessionGeneration += 1;
}
export const sessionStamp = () => sessionGeneration;

export function createSessionSeen({
  getLastLogin,
  setLastLogin,
  now = Date.now,
  intervalMs = CHECK_INTERVAL_MS,
}) {
  let lastNote = -Infinity;
  return function note(html) {
    if (!looksSignedIn(html)) return false;
    const t = now();
    if (t >= lastNote && t - lastNote < intervalMs) return false;
    lastNote = t;
    (async () => {
      const generation = sessionGeneration;
      const stored = await getLastLogin();
      if (stored && generation === sessionGeneration) await setLastLogin();
    })().catch(error => console.error(forLog(error)));
    return true;
  };
}
