// Whether the login on this phone still stands is read from the page AO3 answers with.
import { validateCookie } from '../../main/web/account/login';
import { endLocalSession } from '../../main/web/account/logout';
import { pacedFetch } from '../../main/web/pacedFetch';
import { readyCookies } from '../../main/storage/Credentials';

jest.mock('../../main/web/pacedFetch', () => ({ pacedFetch: jest.fn() }));
jest.mock('../../main/web/ao3Pace', () => ({ RateLimitedError: class extends Error {} }));
jest.mock('../../main/web/pauseNotice', () => ({ noticeUnlessShown: jest.fn() }));
jest.mock('../../main/web/userAgent', () => ({ AO3_USER_AGENT: 'test' }));
jest.mock('../../main/web/account/fetchAuthenticityToken', () => ({}));
jest.mock('../../main/web/account/logout', () => ({ cancelCookieSweep: jest.fn(), endLocalSession: jest.fn(async () => {}), forgetLogout: jest.fn(), logoutStamp: () => 0 }));
jest.mock('../../main/storage/Credentials', () => ({ cookiesWith: async token => `session ${token}`, readyCookies: jest.fn(async () => {}) }));
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('i18next', () => ({ t: key => key }));

beforeEach(() => jest.clearAllMocks());

const page = (html, status = 200) => pacedFetch.mockResolvedValueOnce({ status, text: async () => html });

test('a page with the link to log out: signed in', async () => {
  page('<a href="/users/reader">Hi</a> <a rel="nofollow" data-method="delete" href="/users/logout">Log Out</a>');
  expect(await validateCookie('token')).toBe(true);
  // The cookies hold the session, renewed since the day of the token.
  expect(readyCookies.mock.calls).toEqual([[null]]);
  expect(pacedFetch.mock.calls[0][1]).toMatchObject({ credentials: 'include' });
});

test('without a token to send, the cookies that the system adds are asked about', async () => {
  page('<a rel="nofollow" data-method="delete" href="/users/logout">Log Out</a>');
  expect(await validateCookie(null)).toBe(true);
  expect(pacedFetch.mock.calls[0][1].headers).not.toHaveProperty('Cookie');
});

// With a token AO3 is asked a second time: the cookies can be those of a guest.
test('a page on which AO3 says that nobody is logged in: signed out', async () => {
  const form = '<form id="new_user_session_small" action="/users/login" method="post"></form>';
  const guest = `<body class="logged-out" >${form}</body>`;
  page(guest);
  page(guest);
  expect(await validateCookie('token')).toBe(false);
  // The token goes out by itself, and is not among the phone's cookies: AO3 has not taken it.
  expect(pacedFetch.mock.calls[1][1]).toMatchObject({ credentials: 'omit', headers: { Cookie: 'session token' } });
  expect(readyCookies).toHaveBeenCalledTimes(1);
  expect(endLocalSession).toHaveBeenCalledTimes(1);
  // The form alone can be that of anybody, whichever answer it is.
  for (const answers of [[form], [guest, form]]) {
    answers.forEach(answer => page(answer));
    expect(await validateCookie('token')).toBeNull();
  }
  expect(endLocalSession).toHaveBeenCalledTimes(1);
});

test('a page that shows neither tells nothing', async () => {
  page('<script>window._cf_chl_opt = {}</script>', 403);
  expect(await validateCookie('token')).toBeNull();
});

test('an error page tells nothing, though it links to the login', async () => {
  page('<a href="/users/login">Log In</a>', 502);
  expect(await validateCookie('token')).toBeNull();
});

test('no answer is an error, not a logout', async () => {
  pacedFetch.mockRejectedValueOnce(new Error('offline'));
  await expect(validateCookie('token')).rejects.toThrow('offline');
});
