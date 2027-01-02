import { fetchLoginAuthenticityToken } from './fetchAuthenticityToken';
import Toast from 'react-native-toast-message';
import {
  cookiesWith,
  deleteCredsPasswd,
  deleteCredsToken,
  getCredsToken,
  getLastLogin,
  hasStoredPassword,
  readyCookies,
  runAll,
  setCredsToken,
  setLastLogin,
  setUsernameOnly,
} from '../../storage/Credentials';
import i18n from 'i18next';
import { AO3_USER_AGENT } from '../userAgent';
import { pacedFetch } from '../pacedFetch';
import { RateLimitedError } from '../ao3Pace';
import { noticeUnlessShown } from '../pauseNotice';
import { cancelCookieSweep, endLocalSession, forgetLogout, logoutStamp, resumeCookieSweep } from './logout';
import { looksSignedIn, saysLoggedOut } from './staleLogin';
import { forLog } from '../hideFromLog';
import { forgetUnrevealed } from '../memberWorks';

export const handleLogin = async (username, password) => {
  const t = i18n.t;

  if (!username || !password) {
    throw t('screen_account_enter_both');
  }

  try {
    const session = await login(username, password);

    if (session) {
      await keepLogin(session.token);

      // Signed in, whatever comes of the name. A saved password stays.
      const steps = (await hasStoredPassword()) ? [] : [deleteCredsPasswd];
      await runAll([...steps, () => setUsernameOnly(session.name)]).catch(() => {});

      await setLastLogin();
      Toast.show({
        type: 'success',
        text1: t('general_success'),
        text2: t('screen_account_login_success'),
      });
    } else {
      throw t('screen_account_login_failed_invalid_creds_or_server_error');
    }
  } catch (error) {
    console.error('Login error:', forLog(error));
    if (error instanceof RateLimitedError) noticeUnlessShown(error);
    throw t('screen_account_login_failed_generic');
  }
};


// Logins under way, and logins started so far. The two-week check leaves the
// session alone while one runs, and ignores a page whose request began before or
// during a login (loginStamp() changed, or was null, meanwhile).
let loginsInProgress = 0;
let loginsStarted = 0;
export const isLoginInProgress = () => loginsInProgress > 0;
export const loginStamp = () => (loginsInProgress > 0 ? null : loginsStarted);

/**
 * Keeps a login that AO3 has accepted. A logout that is not finished ends with it: the next start would
 * take this login for the old one. If that cannot be prevented, the login has failed, and nobody is signed in.
 */
export async function keepLogin(sessionToken) {
  loginsInProgress += 1;
  try {
    await setCredsToken(sessionToken);
    try {
      await forgetLogout();
    } catch (error) {
      await deleteCredsToken().catch(() => {});
      throw error;
    }
    // AO3 may show this account a work that it has hidden from the last one.
    await forgetUnrevealed();
  } finally {
    loginsInProgress -= 1;
  }
}

// AO3 takes an e-mail address, too, but its pages go by the name: it leads to that of the reader then.
const nameOf = (typed, url) => (typed.includes('@') && url.match(/\/users\/([^/?#]+)/)?.[1]) || typed;

/** The session's token and the name of the reader. Null when AO3's answer shows no session. */
export default async function login(username, password) {
  loginsStarted += 1;
  loginsInProgress += 1;
  const stamp = logoutStamp();
  let session = null;
  // Whether AO3 may have the reader signed in, though this login does not come through here.
  let stranded = false;
  try {
    // A cookie sweep left from a recent logout must not clear this login's cookies.
    await cancelCookieSweep();
    // Prepare the form data
    const formData = new FormData();
    formData.append('authenticity_token', await fetchLoginAuthenticityToken());
    formData.append('user[login]', username);
    formData.append('user[password]', password);
    formData.append('user[remember_me]', '1');
    formData.append('commit', 'Log in');

    // Send the login request
    stranded = true;
    const response = await pacedFetch('https://archiveofourown.org/users/login', {
      method: 'POST',
      body: formData,
      credentials: 'include', // Important for cookies
      headers: {
        Accept:
          'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.5',
        'Accept-Encoding': 'gzip, deflate',
        Referer: 'https://archiveofourown.org/users/login',
        'User-Agent': AO3_USER_AGENT,
      }, // Cloudflare in front of AO3 is strict on this form post: see userAgent.js.
    });

    if (response.url === 'https://archiveofourown.org/users/login') {
      stranded = false;
      throw new Error('Wrong username or password');
    }
    if (stamp !== logoutStamp()) throw new Error('Logged out meanwhile');

    // Extract the session cookie from the response headers
    const setCookieHeader = response.headers.get('set-cookie');
    if (setCookieHeader) {
      // Look for the otwarchive session cookie
      const cookies = setCookieHeader.split(',');
      for (let cookie of cookies) {
        const trimmedCookie = cookie.trim();
        if (
          trimmedCookie.includes('otwarchive') &&
          trimmedCookie.includes('session=')
        ) {
          // Extract the session value
          const sessionMatch = trimmedCookie.match(/session=([^;]+)/);
          if (sessionMatch) {
            stranded = false;
            session = { token: sessionMatch[1], name: nameOf(username, response.url) };
            return session;
          }
        }
      }
    }

    if (response.ok) {
      if (
        response.redirected ||
        response.url !== 'https://archiveofourown.org/users/login'
      ) {
        console.log(
          'Login appears successful but session cookie not found in headers',
        );
        return null;
      }
    }

    throw new Error(`Login failed: ${response.status} ${response.statusText}`);
  } catch (error) {
    if (error === 'already logged in.') stranded = true;
    console.error('Login error:', forLog(error));
    throw error;
  } finally {
    // AO3 shows its form to nobody who is signed in: with its cookies left, every further try would fail.
    if (stranded) await endLocalSession().catch(() => {});
    if (!session) resumeCookieSweep();
    loginsInProgress -= 1;
  }
}

// AO3's front page for the cookies of this phone, or for `cookies` alone: none of the phone's goes out then, and none
// that AO3 sets is kept.
async function frontPage(cookies) {
  const response = await pacedFetch('https://archiveofourown.org/', {
    method: 'GET',
    credentials: cookies ? 'omit' : 'include',
    headers: {
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.5',
      'Accept-Encoding': 'gzip, deflate',
      'User-Agent': AO3_USER_AGENT,
      ...(cookies && { Cookie: cookies }),
    },
  });
  // AO3's error pages are the same for everyone.
  return response.status >= 400 ? null : response.text();
}

/**
 * Whether AO3 still takes this phone's session, read from its front page: a signed-in page
 * has the link to log out, and on a signed-out one AO3 says so itself. Null when the page shows
 * neither (a Cloudflare check, an error page, that of a Wi-Fi network), or when the reader has begun
 * a login or logged out meanwhile, so nothing is known. The cookies are renewed by every page, so they are tried first;
 * but the phone can have lost them, and then AO3 has given it those of a guest. The stored token is asked about by
 * itself: among the cookies a guest's could take its place before the request goes out. Only when AO3 takes it, it
 * becomes the phone's session again. Where AO3 says itself that nobody is logged in with it either, the login ends on
 * this phone as well. Without a token (a Mac's keychain can be closed) nothing ends.
 */
export async function validateCookie(sessionToken) {
  const loginBefore = loginStamp();
  const logoutBefore = logoutStamp();
  // A page that was asked for with the cookies from before a login says nothing about that one, and a login under
  // way needs its own. After a logout the token must not come back.
  const isOutdated = () => loginBefore === null || loginBefore !== loginStamp() || logoutBefore !== logoutStamp();
  if (isOutdated()) return null;
  for (const token of sessionToken ? [null, sessionToken] : [null]) {
    if (!token) await readyCookies(null);
    const html = await frontPage(token && (await cookiesWith(token)));
    if (isOutdated()) return null;
    if (looksSignedIn(html)) {
      if (token) await readyCookies(token);
      return true;
    }
    // Only AO3 itself counts: the page of a network can link to the login as well.
    if (!saysLoggedOut(html)) return null;
    if (token) await endLocalSession();
  }
  return false;
}

/**
 * For a phone that has no token: ends what is left of its login. The app counts as logged in by the time of the login
 * alone, so guests could leave no kudos. The keychain can refuse to delete that time when a login ends, and after a
 * second login that failed older versions of the app left it there.
 */
export async function endLoginWithoutToken() {
  const before = loginStamp();
  if (!(await getLastLogin()) || (await getCredsToken({ orThrow: true }))) return;
  // The token of a login that is being stored may not be there yet.
  if (before !== null && before === loginStamp()) await endLocalSession();
}
