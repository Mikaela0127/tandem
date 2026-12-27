// AO3 takes a login with an e-mail address, but its pages go by the name of the reader. The names
// here are made up, and nothing goes to AO3.
import login, { handleLogin } from '../../main/web/account/login';
import { getUsername, hasStoredPassword, setUsernameOnly } from '../../main/storage/Credentials';
import { fetchBookmarks } from '../../main/web/other/bookmarks';
import { fetchMarkedLater } from '../../main/web/other/markedLater';
import { pacedFetch } from '../../main/web/pacedFetch';
import getUrl from '../../main/web/requestManager';

jest.mock('../../main/web/pacedFetch', () => ({ pacedFetch: jest.fn() }));
jest.mock('../../main/web/ao3Pace', () => ({ RateLimitedError: class extends Error {} }));
jest.mock('../../main/web/pauseNotice', () => ({}));
jest.mock('../../main/web/requestManager', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('../../main/web/userAgent', () => ({}));
jest.mock('../../main/web/account/fetchAuthenticityToken', () => ({ fetchLoginAuthenticityToken: async () => 'form token' }));
jest.mock('../../main/web/account/logout', () => ({
  cancelCookieSweep: async () => {},
  forgetLogout: async () => {},
  logoutStamp: () => 0,
  resumeCookieSweep: () => {},
}));
jest.mock('../../main/storage/Credentials', () => ({
  deleteCredsPasswd: async () => {},
  getUsername: jest.fn(),
  hasStoredPassword: jest.fn(),
  runAll: async steps => { for (const step of steps) await step(); },
  setCredsToken: async () => {},
  setLastLogin: async () => {},
  setUsernameOnly: jest.fn(async () => {}),
}));
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('i18next', () => ({ t: require('../helpers/english').t }));

// Where AO3 leads after the login.
const leadsTo = url =>
  pacedFetch.mockResolvedValue({ ok: true, url: `https://archiveofourown.org${url}`, headers: { get: () => '_otwarchive_session=new; path=/' } });

test.each([
  ['reader@example.org', '/users/Night_Ferry', 'Night_Ferry'],
  // It says nothing of the name.
  ['reader@example.org', '/', 'reader@example.org'],
  ['night_ferry', '/users/Night_Ferry', 'night_ferry'],
])('logged in as %s, and led to %s: the name is %s', async (typed, url, name) => {
  leadsTo(url);
  expect(await login(typed, 'made up')).toEqual({ token: 'new', name });
});

test.each([true, false])('the login from the notice keeps the name (an older one is there: %s)', async stored => {
  hasStoredPassword.mockResolvedValue(stored);
  leadsTo('/users/Night_Ferry');
  await handleLogin('reader@example.org', 'made up');
  expect(setUsernameOnly).toHaveBeenLastCalledWith('Night_Ferry');
});

// Kept so by an earlier version.
test.each([['bookmarks', fetchBookmarks], ['marked for later', fetchMarkedLater]])(
  'with an address for the name, AO3 is not asked for the list (%s): it says what to do',
  async (_name, fetchList) => {
    getUsername.mockResolvedValue('reader@example.org');
    await expect(fetchList(1)).rejects.toThrow('needs your AO3 username');
    expect(getUrl).not.toHaveBeenCalled();
  },
);

test('the bookmarks of another reader need no name of one\'s own', async () => {
  getUsername.mockResolvedValue('reader@example.org');
  getUrl.mockResolvedValue('<html><body><div id="main"></div></body></html>');
  expect(await fetchBookmarks(1, 'someone')).toEqual({ works: [], hasMore: false });
});
