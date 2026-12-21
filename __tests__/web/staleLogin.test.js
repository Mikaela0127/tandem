// The two-week re-login check: the stored ISO time is read as a date, and a run of
// background requests reads the keychain once.
import {
  CHECK_INTERVAL_MS,
  createSessionSeen,
  createStaleLoginCheck,
  endSessionGeneration,
  isLoginStale,
  LOGIN_LIFETIME_MS,
  loginTimeMs,
  looksSignedIn,
  looksSignedOut,
} from '../../main/web/account/staleLogin';

const NOW = Date.parse('2026-12-21T12:00:00.000Z');

describe('loginTimeMs', () => {
  test('reads the ISO string Credentials.setLastLogin stores', () => {
    expect(loginTimeMs('2026-12-01T08:30:00.000Z')).toBe(Date.parse('2026-12-01T08:30:00.000Z'));
    // Number() of that string is NaN, which is why the old check never fired.
    expect(Number('2026-12-01T08:30:00.000Z')).toBeNaN();
  });

  test('reads milliseconds stored as digits', () => {
    expect(loginTimeMs('1765000000000')).toBe(1765000000000);
  });

  test('nothing stored, or something unreadable, is null', () => {
    for (const v of [null, undefined, '', '  ', 'yesterday', 'NaN', '12abc']) {
      expect(loginTimeMs(v)).toBeNull();
    }
  });
});

describe('isLoginStale', () => {
  test('older than two weeks is stale; two weeks or less is not', () => {
    const at = ms => new Date(NOW - ms).toISOString();
    expect(isLoginStale(at(LOGIN_LIFETIME_MS + 1000), NOW)).toBe(true);
    expect(isLoginStale(at(LOGIN_LIFETIME_MS), NOW)).toBe(false);
    expect(isLoginStale(at(60 * 1000), NOW)).toBe(false);
  });

  test('never logged in, or an unreadable value, is not stale', () => {
    expect(isLoginStale(null, NOW)).toBe(false);
    expect(isLoginStale('garbage', NOW)).toBe(false);
  });
});

describe('createStaleLoginCheck', () => {
  const old = new Date(NOW - LOGIN_LIFETIME_MS - 1).toISOString();
  const OUT = '<a href="/users/login">Log In</a>';

  test('a stale login calls onStale once for a run of requests', async () => {
    let t = NOW;
    const getLastLogin = jest.fn(async () => old);
    const onStale = jest.fn(async () => {});
    const check = createStaleLoginCheck({ getLastLogin, onStale, now: () => t });

    await Promise.all([check(OUT), check(OUT), check(OUT)]);
    await check(OUT);
    expect(getLastLogin).toHaveBeenCalledTimes(1);
    expect(onStale).toHaveBeenCalledTimes(1);

    t += CHECK_INTERVAL_MS;
    await expect(check(OUT)).resolves.toBe(true);
    expect(onStale).toHaveBeenCalledTimes(2);
  });

  test('a recent login does nothing', async () => {
    const onStale = jest.fn();
    const check = createStaleLoginCheck({
      getLastLogin: async () => new Date(NOW - 1000).toISOString(),
      onStale,
      now: () => NOW,
    });
    await expect(check(OUT)).resolves.toBe(false);
    expect(onStale).not.toHaveBeenCalled();
  });

  test('only a signed-out page is checked: a signed-in page or a Cloudflare check reads nothing', async () => {
    const getLastLogin = jest.fn(async () => old);
    const onStale = jest.fn();
    const check = createStaleLoginCheck({ getLastLogin, onStale, now: () => NOW });
    await expect(check('<a href="/users/logout">Log Out</a>')).resolves.toBe(false);
    await expect(check('<script>window._cf_chl_opt={}</script>')).resolves.toBe(false);
    await expect(check(undefined)).resolves.toBe(false);
    expect(getLastLogin).not.toHaveBeenCalled();
    expect(onStale).not.toHaveBeenCalled();
  });

  test('a clock set back does not silence the check', async () => {
    let t = NOW;
    const getLastLogin = jest.fn(async () => null);
    const check = createStaleLoginCheck({ getLastLogin, onStale: jest.fn(), now: () => t });
    await check(OUT);
    t -= 24 * 60 * 60 * 1000;
    await check(OUT);
    expect(getLastLogin).toHaveBeenCalledTimes(2);
  });
});

describe('looksSignedIn / looksSignedOut', () => {
  const signedIn = '<a rel="nofollow" data-method="delete" href="/users/logout?return_to=%2Fworks%2F1">Log Out</a>';
  const signedOut = '<a id="login-dropdown" href="/users/login?return_to=%2F">Log In</a>';
  test('the header link tells them apart', () => {
    expect(looksSignedIn(signedIn)).toBe(true);
    expect(looksSignedOut(signedIn)).toBe(false);
    expect(looksSignedIn(signedOut)).toBe(false);
    expect(looksSignedOut(signedOut)).toBe(true);
    expect(looksSignedOut('<form action="/users/login" method="post"></form>')).toBe(true);
  });

  test('a page with neither (a Cloudflare check) is neither', () => {
    const check = '<script>window._cf_chl_opt={}</script>';
    expect(looksSignedIn(check)).toBe(false);
    expect(looksSignedOut(check)).toBe(false);
    expect(looksSignedIn(undefined)).toBe(false);
  });
});

describe('createSessionSeen', () => {
  const SIGNED_IN = '<a href="/users/logout">Log Out</a>';
  const flush = () => new Promise(r => setImmediate(r));

  test('a signed-in page renews the stored time, at most once an hour', async () => {
    let t = NOW;
    const setLastLogin = jest.fn(async () => {});
    const note = createSessionSeen({ getLastLogin: async () => 'x', setLastLogin, now: () => t });
    expect(note(SIGNED_IN)).toBe(true);
    expect(note(SIGNED_IN)).toBe(false);
    await flush();
    expect(setLastLogin).toHaveBeenCalledTimes(1);
    t += CHECK_INTERVAL_MS;
    note(SIGNED_IN);
    await flush();
    expect(setLastLogin).toHaveBeenCalledTimes(2);
  });

  test('a signed-out page renews nothing', async () => {
    const setLastLogin = jest.fn();
    const note = createSessionSeen({ getLastLogin: async () => 'x', setLastLogin, now: () => NOW });
    expect(note('<a href="/users/login">Log In</a>')).toBe(false);
    await flush();
    expect(setLastLogin).not.toHaveBeenCalled();
  });

  test('without a stored login (logged out) a signed-in page renews nothing', async () => {
    const setLastLogin = jest.fn();
    const note = createSessionSeen({ getLastLogin: async () => null, setLastLogin, now: () => NOW });
    note(SIGNED_IN);
    await flush();
    expect(setLastLogin).not.toHaveBeenCalled();
  });

  test('a session cleared while the stored time is read is not renewed', async () => {
    const setLastLogin = jest.fn();
    let release;
    const getLastLogin = () => new Promise(r => (release = () => r('x')));
    const note = createSessionSeen({ getLastLogin, setLastLogin, now: () => NOW });
    note(SIGNED_IN);
    endSessionGeneration();
    release();
    await flush();
    expect(setLastLogin).not.toHaveBeenCalled();
  });
});
