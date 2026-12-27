// "Mark for later": the form comes from the page of the work.
jest.mock('react-native', () => ({ Platform: { OS: 'android', constants: { Release: '16' } } }));
jest.mock('../../main/storage/Credentials', () => ({ getUsername: jest.fn() }));
jest.mock('../../main/web/requestManager', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('../../main/web/pacedFetch', () => ({ pacedFetch: jest.fn() }));
jest.mock('i18next', () => ({ t: key => key }));

import { Ao3Refusal } from '../../main/web/other/ao3Answer';
import { markForLater } from '../../main/web/other/markedLater';
import { pacedFetch } from '../../main/web/pacedFetch';

const PAGE =
  '<form action="/works/7/mark_for_later" method="post"><input type="hidden" name="authenticity_token" value="TOKEN" /></form>';
// The page that AO3 goes on to, with what its layout says first on it.
const answer = (notices, link = '<a href="/users/logout">Log Out</a>') =>
  `<body>${link}<div id="main" class="works-show region" role="main">${notices}<div class="flash"></div><div id="workskin">A text.</div></div></body>`;
const ADDED = '<div class="flash notice">This work was added to your <a href="/users/someone/readings?show=to-read">Marked for Later list</a>.</div>';
const answered = html => {
  pacedFetch.mockReset();
  pacedFetch
    .mockResolvedValueOnce({ ok: true, status: 200, text: async () => PAGE })
    .mockResolvedValueOnce({ ok: true, status: 200, text: async () => html });
  return markForLater({ id: 7 });
};

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

test('asks for the work itself, not for the notice before one for adults', async () => {
  await answered(answer(ADDED));
  const [[page], [form, sent]] = pacedFetch.mock.calls;
  expect(page).toBe('https://archiveofourown.org/works/7?view_adult=true');
  expect(form).toBe('https://archiveofourown.org/works/7/mark_for_later');
  expect(sent.headers.Referer).toBe('https://archiveofourown.org/works/7');
});

test('is done where AO3 says so, and where it says nothing', async () => {
  expect(await answered(answer(ADDED))).toBe(true);
  expect(await answered(answer(''))).toBe(true);
  // Words of the author, in a box like AO3's own.
  expect(await answered(answer('').replace('A text.', '<div class="flash error">You have been suspended.</div>'))).toBe(true);
});

test("what AO3 has refused is not done, and AO3's words say why", async () => {
  const refused = html => answered(html).catch(error => error);
  const suspended = await refused(answer('<div class="flash error">Your account has been suspended. Please <a href="/abuse_reports/new">contact Policy &amp; Abuse</a>.</div>'));
  expect(suspended).toBeInstanceOf(Ao3Refusal);
  expect(suspended.message).toBe('Your account has been suspended. Please contact Policy & Abuse.');
  expect((await refused(answer('', '<a href="/users/login">Log In</a>'))).message).toBe('ao3_log_in_first');
  // It is no fault of the app.
  expect(console.error).not.toHaveBeenCalled();
});
