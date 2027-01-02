import * as Keychain from './keychain';
import CookieManager from '@react-native-cookies/cookies';
import { Platform } from 'react-native';
import i18n from 'i18next';

const TIMESTAMP_SERVICE = 'creds_timestamp';

export async function setLastLogin() {
  try {
    await Keychain.setGenericPassword('last_login', new Date().toISOString(), {
      service: TIMESTAMP_SERVICE,
    });
  } catch (error) {
    console.error('Failed to update last login timestamp:', error);
  }
}

export async function getLastLogin() {
  try {
    const creds = await Keychain.getGenericPassword({ service: TIMESTAMP_SERVICE });
    return creds ? creds.password : null;
  } catch (error) {
    console.error('Failed to retrieve last login timestamp:', error);
    return null;
  }
}

export async function deleteLastLogin() {
  try {
    await Keychain.resetGenericPassword({ service: TIMESTAMP_SERVICE });
    console.log('Last login timestamp deleted.');
  } catch (error) {
    console.error('Failed to delete last login timestamp:', error);
    throw error;
  }
}

export async function getCredsPasswd() {
  try {
    const creds = await Keychain.getGenericPassword({
      service: 'creds_passwd',
      authenticationPrompt: {
        title: i18n.t('credentials_read_title'),
        subtitle: i18n.t('credentials_read_subtitle'),
        description: i18n.t('credentials_read_description'),
      },
    });

    if (creds) {
      console.log('Credentials successfully loaded');
      return creds; // { username, password, ... }: callers take .password
    } else {
      console.log('No credentials stored for password service');
      return null;
    }
  } catch (error) {
    console.error('Failed to retrieve password credentials:', error);
    return null; // Return null on error
  }
}


export async function setCredsPasswd(usrname, passwd) {
  try {
    await Keychain.setGenericPassword(usrname, 'placeholder', {
      service: 'username_only',
    });

    await Keychain.setGenericPassword(usrname, passwd, {
      service: 'creds_passwd',
      accessControl: Keychain.ACCESS_CONTROL.BIOMETRY_ANY_OR_DEVICE_PASSCODE,
      authenticationPrompt: {
        title: i18n.t('credentials_save_title'),
        subtitle: i18n.t('credentials_save_subtitle'),
        description: i18n.t('credentials_save_description'),
      }
    });
    console.log('Password successfully stored');
  } catch (error) {
    console.error('Failed to store password:', error);
    throw error;
  }
}

// Null without a login. When the store cannot be read, too, but not for those who ask with `orThrow`:
// on a Mac the reader can keep the keychain closed while a login goes on in the cookies.
export async function getCredsToken({ orThrow = false } = {}) {
  try {
    const creds = await Keychain.getGenericPassword({ service: 'creds_token' });

    if (creds) {
      console.log('Token successfully loaded');
      return creds.password; // Return the token value (which is stored as password)
    } else {
      console.log('No token stored');
      return null; // Return null if no token is stored
    }
  } catch (error) {
    console.error('Failed to retrieve token credentials:', error);
    if (orThrow) throw error;
    return null; // Return null on error
  }
}

const AO3 = 'https://archiveofourown.org';
const SESSION = '_otwarchive_session';

// A cookie as AO3 sets it itself, without a domain: only so AO3 can renew it and take it away. Android keeps one with a
// domain beside it.
const putCookie = line => CookieManager.setFromResponse(AO3, `${line}; path=/; secure`);

// On Android versions up to 0.1.9 stored the session with a domain. It is the older one of the two, so it goes out first,
// and AO3 reads the first: not the one that every page renews, but that of the day of the login, which runs out after two
// weeks. iOS has only one.
export async function dropDoubleSession() {
  if (Platform.OS !== 'android') return;
  try {
    await putCookie(`${SESSION}=; domain=archiveofourown.org; expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly`);
  } catch (error) {
    console.error('Failed to drop the old session cookie:', error);
  }
}

export async function setCredsToken(token) {
  try {
    await putCookie(`${SESSION}=${token}; HttpOnly`);

    // Storing the token with a generic username 'ao3_token'
    await Keychain.setGenericPassword('ao3_token', token, { service: 'creds_token' });
    console.log('Token successfully stored');
  } catch (error) {
    console.error('Failed to store token:', error);
    // The reader is told that the login failed: then nobody is signed in.
    await clearAllCookies().catch(e => console.error('Failed to clear the cookies:', e));
    throw error; // Re-throw to allow calling function to handle
  }
}

// The phone's cookies as one header, with `token` for the session. For a request without credentials: to one with them
// Android does not add it where there are cookies, and iOS writes it into the last of them, which spoils that one.
export async function cookiesWith(token) {
  const others = Object.values(await CookieManager.get(AO3)).filter(({ name }) => name !== SESSION && name !== 'user_credentials');
  return [...others.map(({ name, value }) => `${name}=${value}`), 'user_credentials=1', `${SESSION}=${token}`].join('; ');
}

// Before AO3 is asked whether it still takes the login: without `user_credentials` it answers from its cache for guests,
// or ends the session. `token`, if there is one, takes the place of the session among the cookies.
export async function readyCookies(token) {
  if (token) await putCookie(`${SESSION}=${token}; HttpOnly`);
  if (!(await CookieManager.get(AO3)).user_credentials) {
    await putCookie(`user_credentials=1; expires=${new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toUTCString()}`);
  }
}

export async function deleteCredsPasswd() {
  try {
    await Keychain.resetGenericPassword({ service: 'creds_passwd' });
    await Keychain.resetGenericPassword({ service: 'username_only' });
    console.log('Password credentials deleted.');
  } catch (error) {
    console.error('Failed to delete password credentials:', error);
    throw error;
  }
}

// Runs every step, even after one fails; throws the first failure at the end.
export async function runAll(steps) {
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

// Empties every cookie store that can hold the AO3 session. fetch and ky use the
// native store; on iOS the WebView keeps its own (WebKit) store, which
// sharedCookiesEnabled fills from the native one, so both are cleared. On Android
// the two are one store, and flush() writes the removal to disk at once (the
// library's flush() does nothing on iOS).
export async function clearAllCookies({ cookies = CookieManager, os = Platform.OS } = {}) {
  await runAll([
    () => cookies.clearAll(),
    ...(os === 'ios' ? [() => cookies.clearAll(true)] : []),
    () => cookies.flush(),
  ]);
}

// Every cookie and the stored session token, each also when the other fails. The cookies go
// first: macOS may ask before it gives up the token, and the app may end before the answer.
export async function deleteCredsToken() {
  try {
    await runAll([() => clearAllCookies(), () => Keychain.resetGenericPassword({ service: 'creds_token' })]);
    console.log('Token credentials deleted.');
  } catch (error) {
    console.error('Failed to delete token credentials:', error);
    throw error;
  }
}

export async function getUsername() {
  try {
    const creds = await Keychain.getGenericPassword({
      service: 'username_only',
    });

    if (creds) {
      console.log('Username retrieved');
      return creds.username;
    } else {
      console.log('No username stored');
      return null;
    }
  } catch (error) {
    console.error('Failed to retrieve username:', error);
    return null;
  }
}

export async function setUsernameOnly(username) {
  try {
    await Keychain.setGenericPassword(username, 'placeholder', {
      service: 'username_only',
    });
    console.log('Username stored');
  } catch (error) {
    console.error('Failed to store username:', error);
    throw error;
  }
}

export async function hasStoredPassword() {
  try {
    const creds = await Keychain.getGenericPassword({ service: 'username_only' });
    return creds !== false && creds !== null;
  } catch (error) {
    console.error('Failed to check for stored password:', error);
    return false;
  }
}

// Whether a password is kept for re-login, checked without reading it (so with no
// biometric prompt). hasStoredPassword() above only checks for a username.
export async function hasSavedPassword() {
  try {
    return await Keychain.hasGenericPassword({ service: 'creds_passwd' });
  } catch (error) {
    console.error('Failed to check for a saved password:', error);
    return false;
  }
}
