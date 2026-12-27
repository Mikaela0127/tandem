// Whether the login on this phone still stands is read from the page AO3 answers with.
import { validateCookie } from '../../main/web/account/login';
import { pacedFetch } from '../../main/web/pacedFetch';

jest.mock('../../main/web/pacedFetch', () => ({ pacedFetch: jest.fn() }));
jest.mock('../../main/web/ao3Pace', () => ({ RateLimitedError: class extends Error {} }));
jest.mock('../../main/web/pauseNotice', () => ({ noticeUnlessShown: jest.fn() }));
jest.mock('../../main/web/userAgent', () => ({ AO3_USER_AGENT: 'test' }));
jest.mock('../../main/web/account/fetchAuthenticityToken', () => ({}));
jest.mock('../../main/web/account/logout', () => ({ cancelCookieSweep: jest.fn(), forgetLogout: jest.fn() }));
jest.mock('../../main/storage/Credentials', () => ({}));
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('i18next', () => ({ t: key => key }));

const page = (html, status = 200) => pacedFetch.mockResolvedValueOnce({ status, text: async () => html });

test('a page with the link to log out: signed in', async () => {
  page('<a href="/users/reader">Hi</a> <a rel="nofollow" data-method="delete" href="/users/logout">Log Out</a>');
  expect(await validateCookie('token')).toBe(true);
  expect(pacedFetch.mock.calls[0][1].headers.Cookie).toBe('user_credentials=1; _otwarchive_session=token');
});

test('without a token to send, the cookies that the system adds are asked about', async () => {
  pacedFetch.mockClear();
  page('<a rel="nofollow" data-method="delete" href="/users/logout">Log Out</a>');
  expect(await validateCookie(null)).toBe(true);
  expect(pacedFetch.mock.calls[0][1].headers).not.toHaveProperty('Cookie');
});

test('a page with the login form: signed out', async () => {
  page('<form id="new_user_session_small" action="/users/login" method="post"></form>');
  expect(await validateCookie('token')).toBe(false);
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
