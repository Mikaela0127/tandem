// The tokens of AO3's forms: of the login form, which every login asks for first, and of the kudos.
jest.mock('ky', () => ({ __esModule: true, default: { get: jest.fn() } }));
jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
jest.mock('../../main/web/requestManager', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('../../main/web/pauseNotice', () => ({ noticeUnlessShown: jest.fn(), showPauseNotice: jest.fn() }));
jest.mock('i18next', () => ({ t: require('../helpers/english').t }));

import ky from 'ky';
import { fetchKudoAuthenticityToken, fetchLoginAuthenticityToken } from '../../main/web/account/fetchAuthenticityToken';
import { Ao3Refusal } from '../../main/web/other/ao3Answer';
import getUrl from '../../main/web/requestManager';
import { deviceLog, refusedPage, SESSION } from '../helpers/deviceLog';
import { refused } from '../helpers/fakeAo3';

test("a refused login page leaves its status in the device's log, not the session sent with it", async () => {
  const { console: device, lines } = deviceLog();
  const spy = jest.spyOn(console, 'error').mockImplementation(device.error);
  const error = refusedPage(503, 'https://archiveofourown.org/users/login');
  ky.get.mockReturnValueOnce({ text: async () => { throw error; } });
  await expect(fetchLoginAuthenticityToken()).rejects.toBe(error);
  spy.mockRestore();
  expect(lines).toEqual([expect.stringContaining('status code 503')]);
  expect(lines[0]).not.toContain(SESSION);
  expect(error.response.status).toBe(503);
});

// Without it AO3 answers with its question about adult works, which has no form, until another page was asked for.
test('asks for the page of a work with its form for kudos also where the work is for adults', async () => {
  getUrl.mockResolvedValueOnce('<html><body><form id="new_kudo"><input value="made-up-token"/></form></body></html>');
  expect(await fetchKudoAuthenticityToken('7')).toBe('made-up-token');
  expect(getUrl.mock.calls).toEqual([['https://archiveofourown.org/works/7?view_adult=true']]);
});

// The kudos of a guest count for the network, so AO3 would take them a second time in another one.
test('for an account it takes no token from a page for a guest, whatever the author has written', async () => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  const page = (link, text = '') => `<html><body>${link}<div id="main" class="region" role="main">
    <div id="workskin">${text}</div><form id="new_kudo"><input value="made-up-token"/></form></div></body></html>`;
  const LOG_OUT = '<a href="/users/logout">Log Out</a>';
  const LOG_IN = '<a href="/users/login">Log In</a>';
  const ask = html => {
    getUrl.mockResolvedValueOnce(html);
    return fetchKudoAuthenticityToken('7', { asMember: true });
  };
  expect(await ask(page(LOG_OUT))).toBe('made-up-token');
  for (const theirs of [page(LOG_IN), page(LOG_IN, LOG_OUT)]) {
    await expect(ask(theirs)).rejects.toMatchObject({ name: 'Ao3Refusal', message: 'Please log in to AO3 first.' });
  }
  expect(log).not.toHaveBeenCalled();
  // It can be that of a Wi-Fi network.
  await expect(ask(page(''))).rejects.toMatchObject({ name: 'Error', message: expect.stringContaining('not one for a reader who is logged in') });
  log.mockRestore();
});

describe('without the form for kudos', () => {
  const LOGGED_IN = '<a href="/users/logout">Log Out</a>';
  const LOGGED_OUT = '<a href="/users/login">Log In</a>';
  const page = (main, link = LOGGED_IN) => `<body>${link}<div id="main" class="region" role="main">${main}</div></body>`;
  // AO3 leaves it out for the author of a work, and for a reader whom the author has blocked (comments/_commentable).
  // What stands where the comments would is about these, and may be about something else. A work can be about AO3's own
  // pages, and look like them.
  const workPage = notice => page(`<div class="flash"></div><div id="workskin"><p>In id="feedback":</p><p class="notice">You are blocked.</p></div>
    <div id="feedback" class="feedback"><ul class="actions"><li><a href="#main">Top</a></li></ul><div id="kudos_message"></div>
    <h3 class="landmark heading"><a id="comments">Comments</a></h3>${notice && `<p class="notice">\n      ${notice}\n    </p>`}</div>`);
  const outcome = async answer => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    getUrl.mockImplementationOnce(answer);
    const error = await fetchKudoAuthenticityToken('7').catch(e => e);
    const lines = log.mock.calls.length;
    log.mockRestore();
    return { refused: error instanceof Ao3Refusal, says: error.message, lines };
  };

  test.each([
    ["the reader's own work", workPage(''), 'AO3 does not let you leave kudos on this work.'],
    ['that work without comments', workPage('Sorry, this work doesn&#39;t allow comments.'), 'AO3 does not let you leave kudos on this work.'],
    ['a work of somebody who has blocked the reader', workPage('Sorry, you have been blocked by one or more of this work&#39;s creators.'),
      "Sorry, you have been blocked by one or more of this work's creators."],
    ['a work for members, while nobody is logged in', page('<div class="flash"></div><h3 class="heading">Sorry!</h3><div id="loginform"></div>', LOGGED_OUT),
      'Please log in to AO3 first.'],
    ['a work that is hidden', page('<div class="flash error">Sorry, you don&#39;t have permission to access the page you were trying to reach.</div>\n<div class="flash"></div>'),
      "Sorry, you don't have permission to access the page you were trying to reach."],
  ])('says why: %s', async (_name, html, says) => {
    // It is no fault of the app, so nothing goes into the log.
    expect(await outcome(async () => html)).toEqual({ refused: true, says, lines: 0 });
  });

  // Guests may leave kudos, so to log in is no advice for everybody who is not.
  test.each([
    ['a work that is not revealed yet', LOGGED_IN],
    ['a work that is not revealed yet, to a guest', LOGGED_OUT],
  ])('gives no reason where the page has none: %s', async (_name, link) => {
    const html = page('<div class="flash"></div><p class="notice">This work is part of an ongoing challenge and will be revealed soon!</p>', link);
    expect(await outcome(async () => html)).toEqual({ refused: false, says: 'Kudo form not found on the page', lines: 1 });
  });

  test('a work that is gone is called so, but not by a page that is not from AO3', async () => {
    const gone = html => outcome(async () => { throw refused(404, html); });
    expect(await gone(page('<h2 class="heading">Error 404</h2>'))).toEqual({ refused: true, says: 'Work not found', lines: 0 });
    const unknown = { refused: false, says: 'Request failed with status code 404', lines: 1 };
    expect(await gone('<h1>Welcome to the hotel</h1>')).toEqual(unknown);
    // The WebView tells no more than the status.
    const seen = Object.assign(new Error('404 Not Found'), { status: 404, response: { status: 404 } });
    expect(await outcome(async () => { throw seen; })).toEqual({ ...unknown, says: '404 Not Found' });
  });
});
