// What the app takes a tag for, from its page on AO3. The pages are made up, after AO3's own template
// (otwarchive, app/views/tags/show.html.erb).
import { checkTagCanonical } from '../../main/web/other/tagUtils';
import getUrl from '../../main/web/requestManager';

jest.mock('../../main/web/requestManager', () => ({ __esModule: true, default: jest.fn() }));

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

// A and Tea stand for the names in addresses, which the app does not go by.
const mainTag = name => page(name, `<p>This tag belongs to the Fandom Category.
    It's a <a href="/faq/glossary#canonicaldef">canonical tag</a>. You can use it to <a href="/tags/A/works">filter works</a>
    and to <a href="/tags/A/bookmarks">filter bookmarks</a>.</p>
  <div class="synonym listbox group"><h3 class="heading">Tags with the same meaning:</h3>
    <ul class="tags commas index group"><li><a class="tag" href="/tags/Tea">Another name</a></li></ul></div>`);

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
