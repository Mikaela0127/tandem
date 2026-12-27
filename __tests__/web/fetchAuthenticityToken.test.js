// The tokens of AO3's forms: of the login form, which every login asks for first, and of the kudos.
jest.mock('ky', () => ({ __esModule: true, default: { get: jest.fn() } }));
jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
jest.mock('../../main/web/requestManager', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('../../main/web/pauseNotice', () => ({ noticeUnlessShown: jest.fn(), showPauseNotice: jest.fn() }));

import ky from 'ky';
import { fetchKudoAuthenticityToken, fetchLoginAuthenticityToken } from '../../main/web/account/fetchAuthenticityToken';
import getUrl from '../../main/web/requestManager';
import { deviceLog, refusedPage, SESSION } from '../helpers/deviceLog';

test("a refused login page leaves its status and address in the device's log, not the session sent with it", async () => {
  const { console: device, lines } = deviceLog();
  const spy = jest.spyOn(console, 'error').mockImplementation(device.error);
  const error = refusedPage(503, 'https://archiveofourown.org/users/login');
  ky.get.mockReturnValueOnce({ text: async () => { throw error; } });
  await expect(fetchLoginAuthenticityToken()).rejects.toBe(error);
  spy.mockRestore();
  expect(lines).toEqual([expect.stringContaining('status code 503: GET https://archiveofourown.org/users/login')]);
  expect(lines[0]).not.toContain(SESSION);
  expect(error.response.status).toBe(503);
});

// Without it AO3 answers with its question about adult works, which has no form, until another page was asked for.
test('asks for the page of a work with its form for kudos also where the work is for adults', async () => {
  getUrl.mockResolvedValueOnce('<html><body><form id="new_kudo"><input value="made-up-token"/></form></body></html>');
  expect(await fetchKudoAuthenticityToken('7')).toBe('made-up-token');
  expect(getUrl.mock.calls).toEqual([['https://archiveofourown.org/works/7?view_adult=true']]);
});
