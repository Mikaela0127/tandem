jest.mock('../../main/downloads/Downloader', () => ({
  __esModule: true,
  getDownloaded: jest.fn(),
  isDownloaded: jest.fn(),
}));
jest.mock('../../main/web/requestManager', () => ({
  __esModule: true,
  default: jest.fn(),
}));
// A phone: the page is built for the device it is read on.
jest.mock('react-native', () => ({
  Platform: { OS: 'android' },
  Dimensions: { get: () => ({ width: 411, height: 914 }) },
  PixelRatio: { getFontScale: () => 1 },
}));
jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: async () => null }));

import { Platform } from 'react-native';
import { getDownloaded, isDownloaded } from '../../main/downloads/Downloader';
import getUrl from '../../main/web/requestManager';
import { createCompleteHtml, fetchChapter, fetchChapterWithTheme, READER_PAGE_POLICY } from '../../main/web/worksScreen/fetchChapter';
import { sanitizeStoredHtml } from '../../main/web/worksScreen/serializeHtml';
import { loadReaderSettings, patchReaderSettings } from '../../main/reader/readerSettings';
import { applyRules } from '../../main/reader/wordRules';
import { themes } from '../../main/utils/themes';

// The page of a chapter, with settings as a restored library.db could hold them.
function page(chapterHtml, cssStyles = '', settings = {}) {
  loadReaderSettings({ getSettings: async () => ({ useCustomFont: false, useCustomSize: false, ...settings }), updateSettings: async () => {} });
  return createCompleteHtml(chapterHtml, cssStyles, null);
}
const typeOf = html =>
  /<style id="tdm-type-font">([^<]*)<\/style>\s*<style id="tdm-type">([^<]*)<\/style>\s*<\/head>/.exec(html).slice(1).join('');

describe('reader page (createCompleteHtml)', () => {
  // The released app loads nothing over http, which the pictures of many older works are given with.
  test('a policy comes first in <head>: no script, https for all; images, styles, fonts and <base> stay open', async () => {
    const html = await page('<p>x</p>');
    expect(html.indexOf(READER_PAGE_POLICY)).toBe(html.indexOf('<head>') + '<head>'.length + 3);
    expect(READER_PAGE_POLICY).toBe(
      '<meta http-equiv="Content-Security-Policy" content="script-src \'none\'; object-src \'none\'; upgrade-insecure-requests">',
    );
    expect(html).toContain('<base href="https://archiveofourown.org" />');
  });

  // A rule of the work for it, as `#workskin { margin: 0 15%; }`, would count once for each.
  test.each([
    ['AO3 gives', '<div id="workskin"><div class="userstuff"><p>x</p></div></div>'],
    ['AO3 gives, with a class of the work', '\n<div class="own" id="workskin"><p>x</p></div>'],
    ['a chapter without one gets', '<div class="userstuff"><p>x</p></div>'],
  ])('there is one #workskin, the one that %s', async (_name, chapter) => {
    const html = await page(chapter);
    expect(html.split('id="workskin"')).toHaveLength(2);
    expect(html).toContain(chapter);
    const body = html.slice(html.indexOf('<body>') + '<body>'.length).trim();
    expect(body).toMatch(/^<div[^>]* id="workskin"/);
  });

  test('the window keeps the size of the screen, however wide a table of the work is', async () => {
    const html = await page('<table></table>');
    expect(html.match(/<meta name="viewport"[^>]*>/g)).toEqual([
      '<meta name="viewport" content="width=device-width, initial-scale=1.0, minimum-scale=1.0">',
    ]);
  });

  test("it hides AO3's headings of work and chapter, not text that the author gave such a class", async () => {
    const css = (await page('<p>x</p>')).replace(/\s+/g, ' ');
    const hides = css.indexOf('.title, .byline { display: none; }');
    expect(hides).toBeGreaterThan(0);
    expect(css.indexOf('.userstuff .title, .userstuff .byline { display: revert; }')).toBeGreaterThan(hides);
  });

  test('word rules cannot add anything ahead of the policy or outside the chapter text', async () => {
    const html = await page('<p>Y/N</p>', '#workskin p { color: red; }');
    const out = applyRules(html, [
      { match: '<head>', replace: '<head><script>x()</script>' },
      { match: 'Content-Security-Policy', replace: 'x' },
      { match: 'Y/N', replace: '</p><script>x()</script>' },
    ]);
    expect(out).toBe(html.replace('<p>Y/N</p>', '<p>&lt;/p&gt;&lt;script&gt;x()&lt;/script&gt;</p>'));
  });

  test('the text settings stand last in <head>, after the CSS of the work', async () => {
    const html = await page('<p>x</p>', '#workskin p { line-height: 1; }', { useCustomSize: true, fontSize: 1.4 });
    expect(html.indexOf('#workskin p { line-height: 1; }')).toBeLessThan(html.indexOf('<style id="tdm-type">'));
    expect(typeOf(html)).toContain("html body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 1.4em;");
    expect(typeOf(html)).not.toContain('@font-face');
  });

  test('a page made after a change of them has it from the start', async () => {
    await page('<p>x</p>');
    await patchReaderSettings({ customSize: true, size: 2, line: 2 });
    expect(typeOf(await createCompleteHtml('<p>x</p>', '', null))).toMatch(/font-size: 2em; line-height: 2/);
  });

  test('a stored font or size, of a backup say, cannot leave the <style> element', async () => {
    const html = await page('<p>x</p>', '', {
      useCustomFont: true,
      fontFamily: 'a}</style><script>x()</script><style>',
      font: "file:///c/My Font (1)'.ttf');}</style><script>x()</script>",
      useCustomSize: true,
      fontSize: '1em;}</style><script>x()</script>',
    });
    expect(html).not.toContain('<script>');
    expect(html.match(/<style/g)).toHaveLength(3);
    expect(typeOf(html)).toContain("@font-face {font-family: 'tdm-custom-font'; src: url('file:///c/My%20Font%20%281%29%27.ttf");
    expect(typeOf(html)).toContain('font-size: 1em;');
  });

  test('on iOS it shows no text before an imported font, which the app brings, has come', async () => {
    const font = 'file:///c/My.ttf';
    const waits = async settings => (await page('<p>x</p>', '', settings)).includes('<style id="tdm-font-wait">');
    // Android's page opens the file by itself.
    expect(await waits({ useCustomFont: true, font })).toBe(false);
    Platform.OS = 'ios';
    try {
      expect(await waits({ useCustomFont: true, font })).toBe(true);
      expect(await waits({ useCustomFont: true, font: '' })).toBe(false);
      expect(await waits({ font })).toBe(false);
    } finally {
      Platform.OS = 'android';
    }
  });
});

describe("a work's own CSS", () => {
  test('cannot leave its <style> element', async () => {
    const html = await page('<p>x</p>', 'p { color: red; } </style><script>x()</script>');
    expect(html.match(/<\/style>/g)).toHaveLength(3);
    expect(html.indexOf('<script>')).toBeLessThan(html.indexOf('</style>'));
  });

  // The page of a work with this text and this CSS, read from AO3 and as a download.
  const [fetched, downloaded] = [false, true].map(isFile => async (text, css = '') => {
    await page('');
    const style = css && `<style>${css}</style>`;
    getUrl.mockResolvedValue(`<html><body><div id="workskin">${style}${text}</div></body></html>`);
    isDownloaded.mockResolvedValueOnce(isFile);
    if (isFile) getDownloaded.mockResolvedValueOnce(await fetchChapter('7', 71));
    return fetchChapterWithTheme('7', 71);
  });
  const ways = [['read from AO3', fetched], ['downloaded', downloaded]];

  test.each(ways)('what it gives a look of its own is marked, for the text settings to leave alone (%s)', async (_, open) => {
    const css = '#workskin .sms, #workskin p.Letter:first-child, .-big { padding: .5em; } #workskin .userstuff p { margin: 1.5em; }';
    const text =
      '<div class="userstuff"><p align="left" class="you sms">.sms class="sms"</p><p class="MsoNormal">a</p>' +
      '<div class="Letter" align="left"><p>b</p></div><p class="letter smsx" title="sms">c</p><p class="-big">d</p></div>';
    expect(await open(text, css)).toContain(
      '<div class="userstuff" data-tdm-own=""><p align="left" class="you sms" data-tdm-own="">.sms class="sms"</p><p class="MsoNormal">a</p>' +
        '<div class="Letter" data-tdm-own="" align="left"><p>b</p></div><p class="letter smsx" title="sms">c</p><p class="-big" data-tdm-own="">d</p></div>',
    );
    // The <font> goes, what is in it stays.
    expect(await open('<font color="red"><p class="sms">a</p></font>', css)).toContain('<p class="sms" data-tdm-own="">a</p>');
    expect(await open(text)).toContain(text);
  });

  test.each(ways)('its text cannot take the marks apart, or set them itself (%s)', async (_, open) => {
    const css = '#workskin .own { color: red; }';
    // Written as it is, whatever quotes, brackets and names its values and its text have.
    const text =
      '<p title=" class=">one own <img alt="x onerror=go() y"></p><p class="&quot;&gt; own&amp;" id="a">"own"</p>' +
      '<p title="&quot; class=&quot;own&quot;">class="own"</p>';
    expect(await open(text, css)).toContain(text);
    expect(await open('<p class="&quot;&gt; own" align="left">a</p>', css)).toContain(
      '<p class="&quot;&gt; own" data-tdm-own="" align="left">a</p>',
    );
    expect(await open('<p data-tdm-own="" class="a">a</p>', css)).toContain('<p class="a">a</p>');
  });
});

describe('chapter body (pickChapterBody)', () => {
  const { pickChapterBody } = require('../../main/web/worksScreen/fetchChapter');
  const DomParser = require('react-native-html-parser').DOMParser;
  const parse = html => new DomParser().parseFromString(`<html><body>${html}</body></html>`, 'text/html');
  const BANNER =
    '<div id="admin-banner" class="announcement group"><blockquote class="userstuff"><p>AO3 is now up! A long site-wide notice that is longer than the story text itself, by quite a lot of words.</p></blockquote></div>';

  test('#workskin wins when the page has it', () => {
    const doc = parse(`${BANNER}<div id="workskin"><div class="userstuff"><p>Story</p></div></div>`);
    expect(pickChapterBody(doc).getAttribute('id')).toBe('workskin');
  });

  test('without #workskin, the admin banner is never taken for the chapter', () => {
    const doc = parse(`${BANNER}<div id="chapters"><div class="userstuff"><p>The story.</p></div></div>`);
    expect(pickChapterBody(doc).textContent || pickChapterBody(doc).toString()).toContain('The story.');
  });

  test('a page with only site notices gives no chapter instead of the notice', () => {
    const doc = parse(`${BANNER}<div class="announcement"><div class="userstuff"><p>Another notice</p></div></div>`);
    expect(pickChapterBody(doc)).toBeNull();
  });

  test('comments and summaries are not chapters either', () => {
    const doc = parse(
      '<div id="chapters"><div class="userstuff"><p>Short.</p></div></div>' +
        '<blockquote class="userstuff summary"><p>A summary longer than the chapter.</p></blockquote>' +
        '<li class="comment group"><blockquote class="userstuff"><p>A comment longer than the chapter.</p></blockquote></li>',
    );
    expect(pickChapterBody(doc).toString()).toContain('Short.');
  });
});

describe('the page a chapter is fetched from', () => {
  const page = '<html><body><div id="workskin"><p>Text</p></div></body></html>';

  test("a one-shot's stand-in chapter id (the negated work id) means the work's own page", async () => {
    getUrl.mockResolvedValue(page);
    for (const id of [-97586666, '-97586666', 97586666, null]) {
      getUrl.mockClear();
      expect((await fetchChapter('97586666', id))[0]).toContain('Text');
      expect(getUrl.mock.calls[0][0]).toBe('https://archiveofourown.org/works/97586666?view_adult=true');
    }
  });

  test("by that id it is the oldest chapter's, also when the author has put another before it since", async () => {
    const menu = ids => `<select id="selected_id"><option value="">All</option>${ids.map((id, i) => `<option value="${id}">${i + 1}. Part</option>`).join('')}</select>`;
    const answer = ids => async url => {
      const shown = /chapters\/(\d+)/.exec(url)?.[1] ?? ids[0];
      return `<html><body>${menu(ids)}<div id="workskin"><p>Text of ${shown}</p></div></body></html>`;
    };
    const signal = {};
    for (const [ids, asked, text] of [[[72, 71], 2, 'Text of 71'], [[71, 72], 1, 'Text of 71']]) {
      getUrl.mockReset();
      getUrl.mockImplementation(answer(ids));
      expect((await fetchChapter('7', -7, true, signal))[0]).toContain(text);
      expect(getUrl).toHaveBeenCalledTimes(asked);
      expect(getUrl.mock.lastCall.slice(1)).toEqual([true, expect.objectContaining({ bulk: true, signal })]);
    }
    // Any other chapter is asked for as it is.
    getUrl.mockClear();
    getUrl.mockImplementation(answer([73, 72, 71]));
    expect((await fetchChapter('7', 72))[0]).toContain('Text of 72');
    expect(getUrl).toHaveBeenCalledTimes(1);
    // For one that the author has taken away AO3 leads to the work's first chapter: that is not its text.
    getUrl.mockImplementation(async () => answer([71, 73])(''));
    expect(await fetchChapter('7', 72)).toBeNull();
    expect((await fetchChapter('7', '71'))[0]).toContain('Text of 71');
  });

  // To download it, a guest asks for all of the work, which can have become very long since.
  describe('when all of a work takes too long', () => {
    const LATE = Object.assign(new Error('Request timed out'), { name: 'TimeoutError' });
    const WORK = 'https://archiveofourown.org/works/7';
    const indexOf = ids => `<html><body><ol class="chapter index group">${ids
      .map(id => `<li><a href="/works/7/chapters/${id}">Part</a></li>`)
      .join('')}</ol></body></html>`;
    let index;
    const asked = () => getUrl.mock.calls.map(([url]) => url.replace(WORK, '').replace('?view_adult=true', ''));
    beforeEach(() => {
      getUrl.mockReset();
      getUrl.mockImplementation(async url => {
        const id = /chapters\/(\d+)/.exec(url)?.[1];
        if (id) return page.replace('Text', `Text of ${id}`);
        if (url.includes('/navigate')) return index;
        throw LATE;
      });
    });

    test.each([
      ['after', [71, 72]],
      ['before', [72, 71]],
    ])('its only chapter of then comes by an address of its own, still as a guest, with a new one %s it', async (_, ids) => {
      index = indexOf(ids);
      const signal = {};
      expect((await fetchChapter('7', -7, true, signal))[0]).toContain('Text of 71');
      expect(asked()).toEqual(['', '/navigate', '/chapters/71']);
      for (const [, ...given] of getUrl.mock.calls) {
        expect(given).toEqual([true, expect.objectContaining({ signal, guest: expect.anything() })]);
      }
      expect(getUrl.mock.calls[1][2].guest.isEnough(index)).toBe(true);
    });

    test('nothing else is asked for where that would not help', async () => {
      const refused = new Error('Request failed with status code 500');
      for (const [id, error] of [[-7, refused], [71, LATE]]) {
        getUrl.mockRejectedValue(error);
        await expect(fetchChapter('7', id, true)).rejects.toBe(error);
      }
      expect(asked()).toEqual(['', '/chapters/71']);
    });
  });

  // Without a menu. What an author writes can have AO3's classes, and links to any chapter.
  test('which chapter it shows is told by its own title alone', async () => {
    const link = id => `<a href="/works/7/chapters/${id}">Part</a>`;
    getUrl.mockResolvedValue(
      '<html><body><div id="workskin"><div id="chapters"><div class="chapter" id="chapter-2">' +
        `<p class="notice">To accept, visit <a href="/users/me/creatorships">your page</a>.</p>` +
        `<div class="chapter preface group"><h3 class="title">${link(72)}: ${link(75)}</h3></div>` +
        `<div class="userstuff module"><div class="chapter"><h3 class="title">${link(79)}</h3></div></div></div></div></div></body></html>`,
    );
    for (const id of [75, 79]) expect(await fetchChapter('7', id)).toBeNull();
    expect((await fetchChapter('7', 72))[0]).toContain('chapters/79');
  });

  // Until the reader has signed in to it. AO3's own pages say whether somebody is logged in.
  test('the page of a Wi-Fi network is not AO3 saying that there is no text', async () => {
    const PORTAL = '<html><body><div id="main"><h1>Welcome</h1><form action="/accept"></form></div></body></html>';
    for (const html of [PORTAL, '']) {
      getUrl.mockReset();
      getUrl.mockResolvedValue(html);
      for (const id of [71, -7]) {
        for (const noWebview of [false, true]) {
          await expect(fetchChapter('7', id, noWebview)).rejects.toMatchObject({ name: 'NotFromAo3Error' });
        }
      }
      expect(getUrl).toHaveBeenCalledTimes(4);
    }
    for (const link of ['<a href="/users/login">Log In</a>', '<a rel="nofollow" href="/users/logout">Log Out</a>']) {
      getUrl.mockResolvedValue(`<html><body>${link}<div id="main"><p class="notice">Not revealed yet</p></div></body></html>`);
      expect(await fetchChapter('7', 71, true)).toBeNull();
    }
  });

  test('a real chapter id has its own page', async () => {
    getUrl.mockClear();
    getUrl.mockResolvedValue(page);
    await fetchChapter('55570687', 141038650);
    expect(getUrl.mock.calls[0][0]).toBe('https://archiveofourown.org/works/55570687/chapters/141038650?view_adult=true');
  });

  test('opens with a comment in the CSS of the work, or in its text', async () => {
    const styled = '<style><!-- old --> #workskin .sms { color: red; } <!----></style>';
    getUrl.mockResolvedValue(`<html><body><div id="workskin">${styled}<!-- x --><p class="sms">Text</p></div></body></html>`);
    const [html, css] = await fetchChapter('7', 71);
    expect(html).toBe('<div id="workskin"><p class="sms" data-tdm-own="">Text</p></div>');
    expect(css).toContain('#workskin .sms { color: red; }');
    // Without #workskin the length of the text decides.
    getUrl.mockResolvedValue('<html><body><div class="userstuff"><!-- x --><p>Text</p></div></body></html>');
    expect((await fetchChapter('7', 71))[0]).toContain('<p>Text</p>');
  });

  // As a word processor makes them. The rest of the chapter was missing, without a word.
  test.each([
    '<colgroup><col width="50%"><col></colgroup>',
    '<colgroup><col width="50%"/><col /></colgroup>',
    '<colgroup><col width="50%"></col><col></col></colgroup>',
    '<COLGROUP><COL WIDTH="50%"><COL></COLGROUP>',
  ])('goes on after a table with column widths: %s', async columns => {
    const table = inner => `<p>Before</p><table>${inner}<tbody><tr><td>One</td><td>Two</td></tr></tbody></table><p>After</p>`;
    getUrl.mockResolvedValue(
      `<html><body><div id="workskin">${table(columns)}</div><div id="feedback"><p>Kudos</p></div></body></html>`,
    );
    const [html] = await fetchChapter('7', 71);
    expect(html).toBe(`<div id="workskin">${table('<colgroup><col width="50%"><col></colgroup>')}</div>`);
    // Read again, as a download is.
    expect(sanitizeStoredHtml(html)).toBe(html);
  });

  test('comes on the chosen paper, and what an older download holds is cleaned', async () => {
    loadReaderSettings({ getSettings: async () => ({}), updateSettings: async () => {} });
    await patchReaderSettings({ paperLight: 'parchment' });
    getUrl.mockResolvedValue(page);
    expect(await fetchChapterWithTheme('7', 2, themes.light)).toContain('--bg-color: #f1e3c6;');
    isDownloaded.mockResolvedValueOnce(true);
    getDownloaded.mockResolvedValueOnce(['<div class="userstuff"><p onclick="x()">Kept</p><script>y()</script></div>', '']);
    const kept = await fetchChapterWithTheme('7', 2, themes.light);
    expect(kept).toContain('--bg-color: #f1e3c6;');
    expect(kept).toContain('<p>Kept</p>');
    expect(kept).not.toContain('y()');
  });

  test('a page without a chapter is an error that says so', async () => {
    getUrl.mockResolvedValue('<html><body><div id="admin-banner"><div class="userstuff">Notice</div></div></body></html>');
    await expect(fetchChapterWithTheme('1', 2)).rejects.toThrow('No chapter text');
  });
});
