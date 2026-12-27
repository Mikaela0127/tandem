// What the pages of AO3 leave in the device's log: the address that was asked for, but nothing of the
// page itself, which has the reader's name and the tokens of its forms. The page here is made up.
import { fetchFilteredWorks } from '../../main/web/browse/fetchWorks';
import { fetchTagWorks } from '../../main/web/browse/fetchTagsWorks';
import { getUserInfo } from '../../main/web/user/getUserInfo';
import { fetchChapter } from '../../main/web/worksScreen/fetchChapter';
import getUrl from '../../main/web/requestManager';
import { deviceLog } from '../helpers/deviceLog';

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

test.each([
  ['the works that a search finds', () => fetchFilteredWorks({ 'work_search[query]': 'tea' })],
  ["a tag's works", () => fetchTagWorks('Tea')],
  ['a chapter', () => fetchChapter('7', '71')],
  ['the profile of an author', () => getUserInfo('someone')],
])('%s: nothing of the page is in the log', async (_name, load) => {
  getUrl.mockResolvedValue(PAGE);
  const phone = deviceLog();
  const { log, error } = console;
  Object.assign(console, { log: phone.console.log, error: phone.console.error });
  let loaded;
  try {
    loaded = await load();
  } finally {
    Object.assign(console, { log, error });
  }
  expect(loaded).toBeTruthy();
  const lines = phone.lines.join('\n');
  for (const part of ['night_ferry', 'made-up-token', 'Fandom of Tea', 'Words of the chapter']) expect(lines).not.toContain(part);
});
