import { fetchLoginAuthenticityToken } from './fetchAuthenticityToken';
import Toast from 'react-native-toast-message';
import {
  deleteCredsPasswd,
  deleteCredsToken,
  hasStoredPassword,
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
import { cancelCookieSweep, forgetLogout, logoutStamp, resumeCookieSweep } from './logout';
import { looksSignedIn, looksSignedOut } from './staleLogin';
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
  await setCredsToken(sessionToken);
  try {
    await forgetLogout();
  } catch (error) {
    await deleteCredsToken().catch(() => {});
    throw error;
  }
  // AO3 may show this account a work that it has hidden from the last one.
  await forgetUnrevealed();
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
    if (stranded) await deleteCredsToken().catch(() => {});
    if (!session) resumeCookieSweep();
    loginsInProgress -= 1;
  }
}

/**
 * Whether AO3 still takes this phone's session, read from its front page: a signed-in page
 * has the link to log out, a signed-out one the link to log in. Null when the page shows
 * neither (a Cloudflare check, an error page), so nothing is known. Without a token the page
 * is asked for with the stored cookies alone.
 */
export async function validateCookie(sessionToken) {
  const response = await pacedFetch('https://archiveofourown.org/', {
    method: 'GET',
    credentials: 'include',
    headers: {
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.5',
      'Accept-Encoding': 'gzip, deflate',
      'User-Agent': AO3_USER_AGENT,
      // Without user_credentials AO3 answers with a cached signed-out page, or ends the session.
      ...(sessionToken && { 'Cookie': `user_credentials=1; _otwarchive_session=${sessionToken}` }),
    },
  });
  // AO3's error pages are the same for everyone.
  if (response.status >= 400) return null;
  const html = await response.text();
  if (looksSignedIn(html)) return true;
  return looksSignedOut(html) ? false : null;
}
