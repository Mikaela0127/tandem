jest.mock('../../main/downloads/Downloader', () => ({
  __esModule: true,
  getDownloaded: jest.fn(),
  isDownloaded: jest.fn(),
}));
jest.mock('../../main/web/requestManager', () => ({
  __esModule: true,
  default: jest.fn(),
}));

import getUrl from '../../main/web/requestManager';
import { createCompleteHtml, fetchChapter, fetchChapterWithTheme, READER_PAGE_POLICY } from '../../main/web/worksScreen/fetchChapter';
import { applyRules } from '../../main/reader/wordRules';

// Settings as a restored library.db could hold them.
const dao = settings => ({ getSettings: async () => ({ useCustomFont: false, useCustomSize: false, ...settings }) });
const styleOf = html => /<style>([\s\S]*)<\/style>/.exec(html)[1];

describe('reader page (createCompleteHtml)', () => {
  test('a script policy comes first in <head>; images, styles, fonts and <base> stay open', async () => {
    const html = await createCompleteHtml('<p>x</p>', '', null, dao({}));
    expect(html.indexOf(READER_PAGE_POLICY)).toBe(html.indexOf('<head>') + '<head>'.length + 3);
    expect(READER_PAGE_POLICY).toBe(
      '<meta http-equiv="Content-Security-Policy" content="script-src \'none\'; object-src \'none\'">',
    );
    expect(html).toContain('<base href="https://archiveofourown.org" />');
  });

  test('word rules cannot add anything ahead of the policy or outside the chapter text', async () => {
    const html = await createCompleteHtml('<p>Y/N</p>', '#workskin p { color: red; }', null, dao({}));
    const out = applyRules(html, [
      { match: '<head>', replace: '<head><script>x()</script>' },
      { match: 'Content-Security-Policy', replace: 'x' },
      { match: 'Y/N', replace: '</p><script>x()</script>' },
    ]);
    expect(out).toBe(html.replace('<p>Y/N</p>', '<p>&lt;/p&gt;&lt;script&gt;x()&lt;/script&gt;</p>'));
  });

  test('a stored font family that is not a plain name cannot leave the <style> element', async () => {
    const html = await createCompleteHtml(
      '<p>x</p>',
      '',
      null,
      dao({ useCustomFont: true, fontFamily: "a}</style><script>x()</script><style>", font: 'file:///f.ttf' }),
    );
    expect(html).not.toContain('<script>');
    expect(styleOf(html)).toContain("@font-face {font-family: 'tdm-custom-font'; src: url('file:///f.ttf')}");
    expect(styleOf(html)).toContain("font-family: 'tdm-custom-font';");
  });

  test('a plain family name and a picked file URI are kept; unsafe characters in the URI are encoded', async () => {
    const html = await createCompleteHtml(
      '<p>x</p>',
      '',
      null,
      dao({ useCustomFont: true, fontFamily: 'My_Font-2', font: "file:///c/My Font (1)'.ttf');}</style><script>x()</script>" }),
    );
    expect(html).not.toContain('<script>');
    expect(styleOf(html)).toContain(
      "@font-face {font-family: 'My_Font-2'; src: url('file:///c/My%20Font%20%281%29%27.ttf%27%29;}%3C/style%3E%3Cscript%3Ex%28%29%3C/script%3E')}",
    );
    expect(styleOf(html)).toContain("font-family: 'My_Font-2';");
  });

  test('a font URI that is not a local file loads nothing', async () => {
    for (const font of ['https://tracker.example/f.ttf', 'data:font/ttf;base64,AAAA', '', null, 42]) {
      const html = await createCompleteHtml('<p>x</p>', '', null, dao({ useCustomFont: true, fontFamily: 'F', font }));
      expect(styleOf(html)).toContain("@font-face {font-family: 'F'; src: url('')}");
    }
  });

  test('font size: a number within the slider range, else the default', async () => {
    const size = async fontSize =>
      /font-size: ([^;]*);/.exec(await createCompleteHtml('', '', null, dao({ useCustomSize: true, fontSize })))[1];
    expect(await size(1.4)).toBe('1.4em');
    expect(await size('2')).toBe('2em');
    expect(await size(9)).toBe('3em');
    expect(await size(0.1)).toBe('0.5em');
    expect(await size('1em;}</style><script>x()</script>')).toBe('1em');
    expect(await size(null)).toBe('1em');
    expect(await size(Infinity)).toBe('1em');
  });

  test('without a custom font the system stack is used', async () => {
    const html = await createCompleteHtml('', '', null, dao({ fontFamily: '</style>' }));
    expect(styleOf(html)).toContain("font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;");
    expect(styleOf(html)).not.toContain('@font-face');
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

  test('a real chapter id has its own page', async () => {
    getUrl.mockClear();
    getUrl.mockResolvedValue(page);
    await fetchChapter('55570687', 141038650);
    expect(getUrl.mock.calls[0][0]).toBe('https://archiveofourown.org/works/55570687/chapters/141038650?view_adult=true');
  });

  test('a page without a chapter is an error that says so', async () => {
    getUrl.mockResolvedValue('<html><body><div id="admin-banner"><div class="userstuff">Notice</div></div></body></html>');
    await expect(fetchChapterWithTheme('1', 2, null, dao({}))).rejects.toThrow('No chapter text');
  });
});
