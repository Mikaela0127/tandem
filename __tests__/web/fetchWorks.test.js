// What a page of AO3's works says: how many a search found, and the numbers of each work.
import { fetchTagWorks } from '../../main/web/browse/fetchTagsWorks';
import { fetchFilteredWorks, parseWorkElements } from '../../main/web/browse/fetchWorks';
import { fetchBookmarks } from '../../main/web/other/bookmarks';
import { fetchMarkedLater } from '../../main/web/other/markedLater';
import { fetchUserWorks } from '../../main/web/user/userWorks';
import { fetchWorkFromWorkID } from '../../main/web/worksScreen/fetchWork';
import getUrl from '../../main/web/requestManager';
import { fourSquareSymbols } from '../../main/utils/fourSquare';

jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));
jest.mock('../../main/web/requestManager', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('../../main/web/pacedFetch', () => ({}));
jest.mock('../../main/utils/currentSearch', () => ({}));
jest.mock('../../main/web/userAgent', () => ({}));
jest.mock('../../main/web/download/exportWork', () => ({ rememberDownloadLinks: () => {} }));
jest.mock('../../main/downloads/DownloadManager', () => ({}));
jest.mock('../../main/storage/onlyChapter', () => ({ keepOnlyChapter: async () => {} }));
jest.mock('../../main/storage/jsonSettings', () => ({ getJsonSettings: async () => ({}) }));
jest.mock('../../main/storage/Credentials', () => ({ getUsername: async () => 'reader' }));
jest.mock('i18next', () => ({ t: key => key }));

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

test.each([
  ['3/10', 3, 10],
  ['12/?', 12, '?'],
  ['1,234/1,234', 1234, 1234],
  ['<a href="/works/7/chapters/9">1,000</a>/?', 1000, '?'],
])('how many chapters a work in a list has: %s', async (chapters, currentChapter, chapterCount) => {
  getUrl.mockResolvedValueOnce(page('', `<dl class="stats"><dd class="chapters">${chapters}</dd></dl>`));
  expect((await fetchFilteredWorks()).works).toMatchObject([{ currentChapter, chapterCount }]);
});

// What AO3 has in the place of tags that the account hides.
test('a link that shows hidden tags is none of them', async () => {
  const hidden = (type, words) =>
    `<li class="${type}" id="work_7_category_${type}"><strong><a data-remote="true" href="/tags/show_hidden?creation_id=7&amp;creation_type=Work&amp;tag_type=${type}">${words}</a></strong></li>`;
  const tags = `${hidden('warnings', 'Show warnings')}<li class="characters"><a class="tag" href="/tags/Tom/works">Tom</a></li>${hidden('freeforms', 'Show additional tags')}`;
  const symbols = '<ul class="required-tags"><li><a><span class="warning-yes warnings" title="Major Character Death"></span></a></li></ul>';
  const list = inside => getUrl.mockResolvedValueOnce(page('').replace('<ul class="tags commas"></ul>', inside));
  list(`${symbols}<ul class="tags commas">${tags}</ul>`);
  expect((await fetchFilteredWorks()).works).toMatchObject([{ tags: ['Winter', 'Tom'], warnings: [], warningStatus: 'Yes' }]);
  // A tag can have the same name.
  list('<ul class="tags commas"><li class="freeforms"><a class="tag" href="/tags/Show%20warnings/works">Show warnings</a></li></ul>');
  expect((await fetchFilteredWorks()).works).toMatchObject([{ tags: ['Winter', 'Show warnings'] }]);
});

// TagsHelper#get_warnings_class: the sign is there for an account that hides the warnings, too.
test.each([
  ['warning-yes', 'yes'],
  ['warning-choosenotto', 'unspecified'],
  ['warning-no', null],
])("the square of a work whose warnings are hidden, from AO3's sign: %s", async (sign, square) => {
  const inside = `<ul class="required-tags"><li><a><span class="${sign} warnings" title="Any"></span></a></li></ul><ul class="tags commas"></ul>`;
  getUrl.mockResolvedValueOnce(page('').replace('<ul class="tags commas"></ul>', inside));
  const [work] = (await fetchFilteredWorks()).works;
  expect([work.warnings, fourSquareSymbols(work).warnings]).toEqual([[], square]);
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

// Such a bookmark has a page on AO3 all the same, which its title leads to.
test.each([
  ['series-12 user-3', '/series/12', 'https://archiveofourown.org/series/12'],
  ['external-work-12 user-3', '/external_works/12', 'https://archiveofourown.org/external_works/12'],
  ['series-12', 'https://archiveofourown.org/series/12?page=2', 'https://archiveofourown.org/series/12'],
  ['work-7', '/works/7', null],
  ['series-12', 'https://example.org/series/12', null],
  ['series-12', '//example.org/series/12', null],
  ['series-12', '/series/12/../../users/logout', null],
])('the page of a bookmark that is no work: %s with a link to %s', async (what, href, address) => {
  const entry = page('').replace('id="work_7" class="work blurb group"', `id="bookmark_5" class="bookmark blurb group ${what}"`);
  getUrl.mockResolvedValueOnce(entry.replace('href="/works/7"', `href="${href}"`));
  expect((await fetchBookmarks(1)).works.map(work => work.address)).toEqual([address]);
});

describe('the author of a work', () => {
  const inList = async byline => {
    getUrl.mockResolvedValueOnce(page('').replace('</h4>', ` by ${byline}</h4>`));
    return (await fetchFilteredWorks()).works[0].author;
  };
  // What the library keeps, once the work is opened.
  const onItsPage = async byline => {
    getUrl.mockResolvedValueOnce(
      `<html><body><div id="workskin"><h2 class="title heading">Tea</h2><h3 class="byline heading">${byline}</h3></div></body></html>`,
    );
    const workDAO = { add: jest.fn() };
    const chapterDAO = { getChaptersForWork: async () => [], hadOwnIds: async () => false, syncChaptersForWork: async () => {} };
    await fetchWorkFromWorkID('7', workDAO, chapterDAO, true);
    return workDAO.add.mock.calls[0][0].author;
  };
  const link = name => `<a rel="author" href="/users/${name}">${name}</a>`;

  test.each([
    ['the one AO3 links', link('someone'), 'someone'],
    ['the first of several', `${link('someone')}, ${link('another')}`, 'someone'],
    ['"Anonymous" when AO3 links nobody', '', 'Anonymous'],
  ])('is in a list as on its page %s', async (_name, byline, author) => {
    expect(await inList(byline)).toBe(author);
    expect(await onItsPage(byline)).toBe(author);
  });

  test('outside AO3, among bookmarks, is not called anonymous', async () => {
    const outside = page('').replace('id="work_7" class="work blurb group"', 'id="bookmark_5" class="bookmark blurb group external-work-12"');
    getUrl.mockResolvedValueOnce(outside);
    expect((await fetchBookmarks(1)).works).toMatchObject([{ id: null, author: 'Unknown author' }]);
  });
});

const LISTS = [
  ['a search', 'work', () => fetchFilteredWorks({ 'work_search[query]': 'tea' })],
  ["a tag's works", 'work', () => fetchTagWorks('Winter')],
  ['the bookmarks', 'bookmark', () => fetchBookmarks(1)],
  ['marked for later', 'work', () => fetchMarkedLater(1)],
  ["a reader's works", 'work', () => fetchUserWorks(1)],
];

describe('a page without an entry', () => {
  const quiet = () => jest.spyOn(console, 'error').mockImplementation(() => {});
  afterEach(() => console.error.mockRestore?.());
  const inMain = inside => `<html><body><div id="main">${inside}</div></body></html>`;

  test.each(LISTS)('is an empty list: %s', async (_name, kind, load) => {
    for (const empty of [`<ol class="${kind} index group"></ol>`, '<p>No results found.</p>']) {
      getUrl.mockResolvedValueOnce(inMain(`<h2 class="heading">0 Works by reader</h2>${empty}`));
      expect(await load()).toMatchObject({ works: [], hasMore: false });
    }
  });

  // The network of a hotel answers with a page of its own.
  test.each(LISTS)('is an error when it is not of AO3: %s', async (_name, _kind, load) => {
    quiet();
    for (const page of ['<html><body><h1>Welcome</h1><ul><li>Accept</li></ul></body></html>', '<html></html>', 'OK']) {
      getUrl.mockResolvedValueOnce(page);
      await expect(load()).rejects.toThrow('ao3_page_unknown');
    }
  });

  test.each(LISTS)('that AO3 does not send is an error: %s', async (_name, _kind, load) => {
    quiet();
    getUrl.mockRejectedValueOnce(new Error('offline'));
    await expect(load()).rejects.toThrow('offline');
  });

  // AO3 then sends another page of its own, with the way to log in at its top.
  test('is no empty list of the works marked for later when the login has ended', async () => {
    const page = inMain('<form action="/users/login"></form>');
    getUrl.mockResolvedValueOnce(page.replace('<body>', '<body><a href="/users/login">Log In</a>'));
    await expect(fetchMarkedLater(1)).rejects.toThrow('screen_read_later_error_not_logged_in');
  });
});

// Of AO3's links to the other pages of a list only this much is known here: each has the number of
// its page in its address, and the page on show has a class of its own.
describe("a list with AO3's links to its pages", () => {
  const link = number => `<li><a href="/works/search?commit=Search&amp;page=${number}">${number}</a></li>`;
  const SHOWN = '<li><span class="current">2</span></li>';
  const answer = (kind, count, pages) =>
    getUrl.mockResolvedValueOnce(
      `<html><body><div id="main"><ol class="index group">${blurb('').replace('work blurb', `${kind} blurb`).repeat(count)}</ol>` +
        `<ol class="pagination actions" role="navigation">${pages}</ol></div></body></html>`,
    );

  test.each(LISTS)('ends with the last of them, though it is full: %s', async (_name, kind, load) => {
    answer(kind, 20, link(1) + SHOWN);
    expect((await load()).hasMore).toBe(false);
  });

  test.each(LISTS)('goes on after one in the middle that is not full: %s', async (_name, kind, load) => {
    answer(kind, 19, link(1) + SHOWN + link(3));
    expect((await load()).hasMore).toBe(true);
  });

  // The list has become shorter since its first page came.
  test.each(LISTS)('ends with an empty one, wherever its links lead: %s', async (_name, kind, load) => {
    answer(kind, 0, link(1) + link(2));
    expect(await load()).toMatchObject({ works: [], hasMore: false });
  });

  test('goes on rather than end too early when nothing says which of them is on show', async () => {
    answer('work', 19, link(1) + link(2));
    expect((await fetchFilteredWorks()).hasMore).toBe(true);
  });

  test.each([[20, true], [19, false]])('goes by how full it is when no link has a number: %i works', async (count, more) => {
    answer('work', count, '<li><a href="/works">1</a></li>' + SHOWN);
    expect((await fetchFilteredWorks()).hasMore).toBe(more);
  });
});

// How AO3 writes the entries that are no work any more, or not yet, is not known here: these have
// what the app looks for left out.
describe('an entry that is no work', () => {
  const entry = (kind, id, inside) =>
    `<li id="${kind}_${id}" class="${kind} blurb group${kind === 'bookmark' ? ` work-${id}` : ''}">${inside}</li>`;
  const WORK =
    '<h4 class="heading"><a href="/works/1">Tea</a> by <a rel="author" href="/users/someone">someone</a></h4>' +
    '<h5 class="fandoms heading"><a href="/tags/Winter/works">Winter</a></h5>' +
    '<ul class="tags commas"><li class="freeforms"><a href="/tags/Snow">Snow</a></li></ul>' +
    '<dl class="stats"><dd class="chapters">1/1</dd></dl>';
  const DELETED = '<p class="message">Gone</p><h5 class="byline heading">Bookmarked by <a href="/users/reader">reader</a></h5>';
  const HIDDEN = '<h4 class="heading">Mystery Work</h4><h5 class="fandoms heading"><a href="/tags/Winter/works">Winter</a></h5>';
  const answer = (kind, ...insides) =>
    getUrl.mockResolvedValueOnce(
      `<html><body><div id="main"><ol class="index group">${insides.map((inside, i) => entry(kind, i + 1, inside)).join('')}</ol></div></body></html>`,
    );

  test.each(LISTS)('does not take the others with it: %s', async (_name, kind, load) => {
    answer(kind, WORK, DELETED, HIDDEN, WORK);
    const { works, hasMore } = await load();
    expect(works.map(({ id, title, tags }) => [id, title, tags])).toEqual([
      ['1', 'Tea', ['Winter', 'Snow']],
      ['4', 'Tea', ['Winter', 'Snow']],
    ]);
    expect(hasMore).toBe(false);
  });

  // AO3 puts 20 on a page.
  test.each(LISTS)('fills the page all the same: %s', async (_name, kind, load) => {
    answer(kind, DELETED, ...Array(19).fill(WORK));
    const { works, hasMore } = await load();
    expect(works).toHaveLength(19);
    expect(hasMore).toBe(true);
  });

  test('a work without a list of tags keeps its fandoms', async () => {
    answer('work', WORK.replace(/<ul.*<\/ul>/, ''));
    expect((await fetchFilteredWorks()).works).toMatchObject([{ id: '1', title: 'Tea', tags: ['Winter'], warnings: [] }]);
  });

  test('a page of which nothing can be read is an error', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const { DOMParser } = require('react-native-html-parser');
    const [li] = Array.from(new DOMParser().parseFromString(entry('work', 1, WORK), 'text/html').getElementsByTagName('li'));
    const broken = { getAttribute: () => { throw new Error('unreadable'); } };
    expect(() => parseWorkElements([broken, broken])).toThrow('unreadable');
    expect(parseWorkElements([broken, li]).map(({ id }) => id)).toEqual(['1']);
    expect(parseWorkElements([])).toEqual([]);
    console.error.mockRestore();
  });
});
