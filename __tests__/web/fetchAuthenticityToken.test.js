// The token of AO3's login form, which every login asks for first.
jest.mock('ky', () => ({ __esModule: true, default: { get: jest.fn() } }));
jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
jest.mock('../../main/web/requestManager', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('../../main/web/pauseNotice', () => ({ noticeUnlessShown: jest.fn(), showPauseNotice: jest.fn() }));

import ky from 'ky';
import { fetchLoginAuthenticityToken } from '../../main/web/account/fetchAuthenticityToken';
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
