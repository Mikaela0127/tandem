// What the pages of AO3 leave in the device's log: nothing of what was asked for, which tells what the reader looks for
// and reads, and nothing of the page, which has the reader's name and the tokens of its forms. The page here is made up.
import { fetchFilteredWorks } from '../../main/web/browse/fetchWorks';
import { fetchTagWorks } from '../../main/web/browse/fetchTagsWorks';
import { getUserInfo } from '../../main/web/user/getUserInfo';
import { fetchChapter } from '../../main/web/worksScreen/fetchChapter';
import getUrl from '../../main/web/requestManager';
import { checkTagCanonical } from '../../main/web/other/tagUtils';
import { forLog } from '../../main/web/hideFromLog';
import { deviceLog, refusedPage, SESSION } from '../helpers/deviceLog';

jest.mock('react-native', () => ({
  Dimensions: { get: () => ({ width: 411, height: 914 }) },
  PixelRatio: { getFontScale: () => 1 },
  Platform: { OS: 'android' },
}));
jest.mock('@react-native-async-storage/async-storage', () => ({}));
jest.mock('../../main/downloads/Downloader', () => ({}));
jest.mock('../../main/web/requestManager', () => ({ __esModule: true, default: jest.fn() }));

const PAGE = `<html><body>
  <ul id="greeting"><li><a href="/users/night_ferry">Hi, night_ferry!</a></li></ul>
  <form action="/users/logout"><input type="hidden" name="authenticity_token" value="made-up-token"/></form>
  <div id="main"><img class="icon" src="/icon.png"/><ol class="work index group">
    <li id="work_7" class="work blurb group" role="article">
      <h4 class="heading"><a href="/works/7">Letters</a> by <a rel="author" href="/users/someone">someone</a></h4>
      <h5 class="fandoms heading"><a class="tag" href="/tags/Tea/works">Fandom of Tea</a></h5>
    </li></ol>
    <div id="chapters"><div class="userstuff"><p>Words of the chapter.</p></div></div>
  </div></body></html>`;

async function logOf(load) {
  const phone = deviceLog();
  const { log, error } = console;
  Object.assign(console, { log: phone.console.log, error: phone.console.error });
  try {
    return [await load(), phone.lines.join('\n')];
  } finally {
    Object.assign(console, { log, error });
  }
}

test.each([
  ['the works that a search finds', () => fetchFilteredWorks({ 'work_search[query]': 'tea' })],
  ["a tag's works", () => fetchTagWorks('Tea')],
  ['a chapter', () => fetchChapter('7', '71')],
  ['the profile of an author', () => getUserInfo('someone')],
])('%s: nothing of the page is in the log', async (_name, load) => {
  getUrl.mockResolvedValue(PAGE);
  const [loaded, lines] = await logOf(load);
  expect(loaded).toBeTruthy();
  for (const part of ['night_ferry', 'made-up-token', 'Fandom of Tea', 'Words of the chapter']) expect(lines).not.toContain(part);
});

test.each([
  ['the works that a search finds', () => fetchFilteredWorks({ 'work_search[query]': 'lighthouse' }), 'lighthouse'],
  ["a tag's works", () => fetchTagWorks('Lighthouse'), 'Lighthouse'],
  ['whether AO3 has a tag', () => checkTagCanonical('Lighthouse'), 'Lighthouse'],
])('%s: the log does not tell what was asked for, with an answer or without one', async (_name, load, asked) => {
  getUrl.mockResolvedValue(PAGE);
  const [, lines] = await logOf(load);
  getUrl.mockImplementation(async url => { throw refusedPage(503, url); });
  const [, refused] = await logOf(() => load().catch(() => null));
  expect(getUrl.mock.lastCall[0]).toContain(asked);
  expect(refused).toContain('status code 503');
  for (const part of [asked, 'archiveofourown', SESSION]) expect(lines + refused).not.toContain(part);
});

test('of an error the log has what happened, but no address, path or id', () => {
  expect(forLog(refusedPage(404, 'https://archiveofourown.org/works/1234567'))).toBe('HTTPError: Request failed with status code 404: GET …');
  const missing = Object.assign(new Error("ENOENT: no such file or directory, open '/data/html/1234567/7654321.html'"), { code: 'ENOENT' });
  expect(forLog(missing)).toBe('Error: ENOENT: ENOENT: no such file or directory, open …');
  expect(forLog(new Error('No chapter text for work 1234567'))).toBe('Error: No chapter text for work …');
  // What the database rejects with is no Error, and some code throws a text or nothing.
  expect(forLog({ code: 5, message: 'database is locked' })).toBe('5: database is locked');
  expect([forLog('already logged in.'), forLog(undefined)]).toEqual(['already logged in.', 'undefined']);
});
