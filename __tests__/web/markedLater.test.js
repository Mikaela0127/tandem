// "Mark for later": the form comes from the page of the work.
jest.mock('react-native', () => ({ Platform: { OS: 'android', constants: { Release: '16' } } }));
jest.mock('../../main/storage/Credentials', () => ({ getUsername: jest.fn() }));
jest.mock('../../main/web/requestManager', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('../../main/web/pacedFetch', () => ({ pacedFetch: jest.fn() }));

import { markForLater } from '../../main/web/other/markedLater';
import { pacedFetch } from '../../main/web/pacedFetch';

const PAGE =
  '<form action="/works/7/mark_for_later" method="post"><input type="hidden" name="authenticity_token" value="TOKEN" /></form>';

test('asks for the work itself, not for the notice before one for adults', async () => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  pacedFetch.mockResolvedValueOnce({ text: async () => PAGE }).mockResolvedValueOnce({ ok: true, status: 200 });
  await markForLater({ id: 7 });
  const [[page], [form, sent]] = pacedFetch.mock.calls;
  expect(page).toBe('https://archiveofourown.org/works/7?view_adult=true');
  expect(form).toBe('https://archiveofourown.org/works/7/mark_for_later');
  expect(sent.headers.Referer).toBe('https://archiveofourown.org/works/7');
});
