// What the app takes a tag for, from its page on AO3. The pages are made up, after AO3's own template
// (otwarchive, app/views/tags/show.html.erb).
import { checkTagCanonical } from '../../main/web/other/tagUtils';
import getUrl from '../../main/web/requestManager';

jest.mock('../../main/web/requestManager', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('i18next', () => ({ t: key => key }));

beforeEach(() => {
  getUrl.mockReset();
  jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => console.log.mockRestore());

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const inPage = text => text.replace(/[&<>"']/g, sign => ENTITIES[sign]);

const page = (name, about) => `<!DOCTYPE html>
<html lang="en"><head><title>${inPage(name)} | Archive of Our Own</title></head><body class="logged-out">
<div id="outer" class="wrapper"><div id="main" class="tags-show region" role="main">
<div class="tag home profile">
  <div class="primary header module"><h2 class="heading">${inPage(name)}</h2><div class="icon"></div></div>
  ${about}
</div></div></div></body></html>`;

// A, Tea and Cha stand for the names in addresses, which the app does not go by.
const mainTag = name => page(name, `<p>This tag belongs to the Fandom Category.
    It's a <a href="/faq/glossary#canonicaldef">canonical tag</a>. You can use it to <a href="/tags/A/works">filter works</a>
    and to <a href="/tags/A/bookmarks">filter bookmarks</a>.</p>
  <div class="synonym listbox group"><h3 class="heading">Tags with the same meaning:</h3>
    <ul class="tags commas index group"><li><a class="tag" href="/tags/Tea">Another name</a></li></ul></div>`);
// The sentence has the name of the synonym as it is, without entities.
const synonym = (name, main) => page(name, `<p>This tag belongs to the Fandom Category.
  </p>
  <div class="merger module">
    <h3 class="heading">Mergers</h3>
    <p>${name} has been made a synonym of <a class="tag" href="/tags/A">${inPage(main)}</a>. Works and bookmarks tagged with ${name} will show up in ${main}'s filter.</p>
  </div>`);
const neither = (name, summary) => page(name, `<p>This tag belongs to the Additional Tags Category.
  </p>
  <p>This tag has not been marked common and can't be filtered on (yet).</p>
  <div class="work listbox group"><h3 class="heading">Works which have used it as a tag:</h3>
    <ul class="index group"><li id="work_7" class="work blurb group" role="article">
      <h4 class="heading"><a href="/works/7">Letters</a> by <a rel="author" href="/users/someone">someone</a></h4>
      <ul class="tags commas"><li class="freeforms"><a class="tag" href="/tags/Cha/works">Cha</a></li></ul>
      <blockquote class="userstuff summary"><p>${summary}</p></blockquote>
    </li></ul></div>`);

// Every sign that has a meaning of its own in an address or a page.
const NAMES = [
  ['Fate/stay night (Visual Novel)', 'Fate*s*stay%20night%20(Visual%20Novel)'],
  ['Dr. Stone', 'Dr*d*%20Stone'],
  ['Dungeons & Dragons', 'Dungeons%20*a*%20Dragons'],
  ["Where's Waldo?", "Where's%20Waldo*q*"],
  ['Voltron #1', 'Voltron%20*h*1'],
  ['Alternate Universe - "Tea" Shop', 'Alternate%20Universe%20-%20%22Tea%22%20Shop'],
  ['斗罗大陆 | Douluo Dalu', encodeURIComponent('斗罗大陆 | Douluo Dalu')],
];

test.each(NAMES)('asks for the page of a tag under the address that AO3 gives it: %s', async (name, address) => {
  getUrl.mockResolvedValue(mainTag(name));
  expect(await checkTagCanonical(name)).toMatchObject({ isCanonical: true, canonicalFor: null });
  expect(getUrl.mock.calls).toEqual([[`https://archiveofourown.org/tags/${address}`]]);
});

test.each(NAMES)('finds the main tag of a synonym, by its whole name: %s', async main => {
  getUrl.mockResolvedValue(synonym('Another "name" & more', main));
  expect(await checkTagCanonical('Another "name" & more')).toMatchObject({ isCanonical: false, canonicalFor: main });
  // Without a look at the page of the main tag.
  expect(getUrl).toHaveBeenCalledTimes(1);
});

// Its page shows works, with what their authors wrote.
test('a tag that is neither has no main tag, whatever is said in the summary of a work', async () => {
  getUrl.mockResolvedValue(neither('Tea AU', 'Tea is only a synonym of <a href="/tags/Trouble" rel="nofollow">trouble</a>.'));
  expect(await checkTagCanonical('Tea AU')).toMatchObject({ isCanonical: false, canonicalFor: null, exists: true });
});

// Taken for a tag that is neither, a synonym would be searched for by its own wording.
test.each([
  ['a page of the network', '<html><body><h1>Welcome to our Wi-Fi</h1></body></html>'],
  ['a text without any markup', 'Blocked'],
  ['an empty answer', ''],
])('%s says nothing about a tag', async (_name, answer) => {
  getUrl.mockResolvedValue(answer);
  await expect(checkTagCanonical('Tea')).rejects.toThrow('ao3_page_unknown');
});
