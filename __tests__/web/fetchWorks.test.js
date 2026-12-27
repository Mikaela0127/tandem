// What a page of AO3's works says: how many a search found, and the numbers of each work.
import { fetchFilteredWorks, parseWorkElements } from '../../main/web/browse/fetchWorks';
import getUrl from '../../main/web/requestManager';

jest.mock('../../main/web/requestManager', () => ({ __esModule: true, default: jest.fn() }));

const blurb = stats =>
  '<li id="work_7" class="work blurb group" role="article"><h4 class="heading"><a href="/works/7">Tea</a></h4>' +
  '<h5 class="fandoms heading"><a href="/tags/Winter/works">Winter</a></h5>' +
  `<p class="datetime">22 Dec 2026</p><ul class="tags commas"></ul>${stats}</li>`;
const page = (heading, stats = '') =>
  `<html><body><h2 class="heading">Search Results</h2>${heading}<ol class="work index group">${blurb(stats)}</ol></body></html>`;

beforeEach(() => jest.spyOn(console, 'log').mockImplementation(() => {}));
afterEach(() => console.log.mockRestore());

test.each([
  // With the link to a help page, as AO3 has it.
  ['<h3 class="heading">\n  1,234 Found\n  <a class="help symbol question modal" href="/help/x.html"><span>?</span></a>\n</h3>', 1234],
  ['<h4 class="heading">You searched for: 12 Found</h4><h3 class="heading">1 Found</h3>', 1],
  ['<h3 class="heading">1,234,567 Found</h3>', 1234567],
  ['<h2 class="heading">Recent Works</h2>', null],
  ['<h3 class="heading">Lost and 5 Found</h3>', null],
  ['', null],
])('how many were found: %s', async (heading, total) => {
  getUrl.mockResolvedValueOnce(page(heading));
  expect((await fetchFilteredWorks({ 'work_search[query]': 'tea' })).total).toBe(total);
});

const numbers = async stats => {
  getUrl.mockResolvedValueOnce(page('', stats));
  const [{ kudos, bookmarks, hits }] = (await fetchFilteredWorks()).works;
  return { kudos, bookmarks, hits };
};

test('AO3 leaves out what is zero', async () => {
  const some =
    '<dl class="stats"><dd class="words">900</dd><dd class="chapters">1/1</dd>' +
    '<dd class="kudos"><a href="#">1,968</a></dd><dd class="hits">88,140</dd></dl>';
  expect(await numbers(some)).toEqual({ kudos: 1968, bookmarks: 0, hits: 88140 });
  expect(await numbers('<dl class="stats"><dd class="words">900</dd><dd class="chapters">1/?</dd><dd class="hits">0</dd></dl>')).toEqual({
    kudos: 0, bookmarks: 0, hits: 0,
  });
});

test('a work whose numbers AO3 does not show has none, and a bookmarked series only its own', async () => {
  expect(await numbers('')).toEqual({ kudos: '?', bookmarks: '?', hits: '?' });
  const series = '<dl class="stats"><dd>90,000</dd><dd>3</dd><dd class="bookmarks"><a href="#">310</a></dd></dl>';
  expect(await numbers(series)).toEqual({ kudos: '?', bookmarks: 310, hits: '?' });
});

// Its number is one of another list than the works of AO3.
test.each([
  ['work-12', '12'],
  ['user-3 work-12', '12'],
  ['series-12', null],
  ['external-work-12', null],
])('which work a bookmark is of: %s', (what, id) => {
  const { DOMParser } = require('react-native-html-parser');
  const html = blurb('').replace('id="work_7" class="work blurb group"', `id="bookmark_5" class="bookmark blurb group ${what}"`);
  const doc = new DOMParser().parseFromString(`<ol>${html}</ol>`, 'text/html');
  expect(parseWorkElements([doc.getElementById('bookmark_5')])[0].id).toBe(id);
});
