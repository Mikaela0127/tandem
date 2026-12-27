/* eslint-disable no-new-func -- the page's code is a source string; the test loads it as the WebView would */
// The text settings of the reader as CSS, and their change on an open page.
import { TRANSLATION_SCRIPT_BODY } from '../main/reader/translationScript';
import { DEFAULTS } from '../main/reader/readerSettings';

jest.mock('@react-native-async-storage/async-storage', () => ({}));

const PHONE = { width: 411, height: 914 };
const TABLET = { width: 800, height: 1280 };

function load(platform, screen, language = 'en') {
  let module;
  jest.isolateModules(() => {
    jest.doMock('react-native', () => ({ Platform: platform, Dimensions: { get: () => screen } }));
    jest.doMock('i18next', () => ({ language }));
    module = require('../main/reader/typeCss');
  });
  return module;
}
const { typeCss, typeCssJs, typeStyles } = load({ OS: 'android' }, PHONE);

const css = (changes, device) => typeCss({ ...DEFAULTS, ...changes }, device);
const rules = text => text.split('\n');

test('with every setting at its default, the page has the look it had without them', () => {
  expect(css()).toBe(
    "html body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; " +
      'font-size: 1em; line-height: 1.6; max-width: 800px; padding: 20px 20px var(--tdm-room, 120px); }',
  );
  expect(css({}, { longest: '40em' })).toContain('max-width: 40em; padding: 20px 20px var(--tdm-room, 120px);');
  // Remembered, not used.
  expect(css({ size: 2, font: 'file:///f.ttf' })).toBe(css());
});

test('the size', () => {
  expect(css({ size: 1.4, customSize: true })).toContain('font-size: 1.4em;');
});

test('the font of the text and of a translation into each kind of Chinese', () => {
  const serif = css({ face: 'serif' });
  expect(rules(serif)[0]).toContain("font-family: ui-serif, 'Songti SC', 'Songti TC', serif;");
  expect(serif).toMatch(/:root \{ --tdm-tr-hant: "Songti TC", [^;]*serif; --tdm-tr-hans: "Songti SC", [^;]*serif; \}/);
  expect(serif).toMatch(/html #workskin, html #workskin \.userstuff, .* \{ font-family: ui-serif, /);
  expect(css({ face: 'serif' }, { hant: true })).toContain("ui-serif, 'Songti TC', 'Songti SC', serif;");
  expect(css({ face: 'kai' })).toContain("ui-serif, 'Kaiti SC', 'Kaiti TC', serif;");
  expect(css({ face: 'kai' })).toContain('--tdm-tr-hant: "Kaiti TC"');
});

test('a font file under a name of our own, which no stored name or path can break out of', () => {
  const font = "file:///c/My Font (1)'.ttf');}</style><script>x()</script>\\\n\u0000";
  const file = css({ face: 'file', font, fontFamily: "a}</style>'" });
  expect(rules(file)[0]).toBe(
    "@font-face {font-family: 'tdm-custom-font'; src: url('file:///c/My%20Font%20%281%29%27.ttf%27%29;}%3C/style%3E%3Cscript%3Ex%28%29%3C/script%3E%5C%0A%00')}",
  );
  expect(file).toContain("font-family: 'tdm-custom-font', -apple-system");
  expect(file).toContain('--tdm-tr-hant: "tdm-custom-font", "PingFang TC"');
  expect(file).not.toContain('</style>');
  // Only a local file is loaded.
  for (const other of ['https://tracker.example/f.ttf', 'data:font/ttf;base64,AAAA', '']) {
    expect(css({ face: 'file', font: other })).toContain("src: url('')}");
  }
  // A page on iOS cannot open it, so it is not told to.
  const handed = css({ face: 'file', font }, { opensFile: false });
  expect(handed).not.toContain('@font-face');
  expect(handed).toContain("font-family: 'tdm-custom-font', ");
});

test('the distance of lines, and a little more for a translation', () => {
  const text = css({ line: 2 });
  expect(rules(text)[0]).toContain('line-height: 2;');
  expect(text).toContain(':root { --tdm-tr-line: 2.15; }');
  expect(text).toMatch(/html #workskin, .* \{ line-height: 2; \}/);
  expect(css({ line: 1.4 })).toContain('--tdm-tr-line: 1.55;');
});

test("every paragraph follows, but for those with a look of the author's; old web views keep the first of two rules", () => {
  const story = 'html #workskin .userstuff > p:not([data-tdm-own]), html #workskin > p:not([data-tdm-own])';
  const where = 'p:where(:not(.userstuff [data-tdm-own], .userstuff [data-tdm-own] p))';
  // As strong as a work's rule for ".userstuff p", and after it.
  const plain = `html #workskin ${where}, html #workskin .userstuff ${where}`;
  expect(rules(css({ para: 0.4 })).slice(1)).toEqual([
    `${story} { margin-top: 0.4em; margin-bottom: 0.4em; }`,
    `${plain} { margin-top: 0.4em; margin-bottom: 0.4em; }`,
  ]);
  expect(rules(css({ line: 2 })).slice(2)).toEqual([
    `html #workskin, html #workskin .userstuff, ${story} { line-height: 2; }`,
    `${plain} { line-height: 2; }`,
  ]);
});

test('the margins: the edge of the window, and the longest line, which a tablet has of its own', () => {
  expect(css({ margin: 'narrow' })).toContain('max-width: 900px; padding: 20px 12px var(--tdm-room, 120px);');
  expect(css({ margin: 'wide' })).toContain('max-width: 680px; padding: 20px 32px var(--tdm-room, 120px);');
  expect(css({ margin: 'wide' }, { longest: '34em' })).toContain('max-width: 34em; padding: 20px 32px var(--tdm-room, 120px);');
});

test("a translation follows the settings, and has today's look without them", () => {
  for (const [name, fallback] of [['line', '1.75'], ['hant', '"PingFang TC", '], ['hans', '"PingFang SC", ']]) {
    expect(TRANSLATION_SCRIPT_BODY).toContain(`var(--tdm-tr-${name}, ${fallback}`);
    expect(css({ face: 'file', line: 2 })).toContain(`--tdm-tr-${name}: `);
  }
});

describe('for this device', () => {
  const on = (...device) => {
    const { pageTypeCss } = load(...device);
    return (changes, textScale = 1) => pageTypeCss({ ...DEFAULTS, ...changes }, textScale);
  };

  test('phones by the window, tablets by the length of a line', () => {
    expect(on({ OS: 'android' }, PHONE)({}, 1.3)).toContain('max-width: 800px;');
    expect(on({ OS: 'android' }, TABLET)({}, 1.3)).toContain('max-width: 52em;');
    expect(on({ OS: 'ios', isPad: true }, TABLET)({ margin: 'narrow' }, 1.3)).toContain('max-width: 46em;');
  });

  test('only Android opens the font file by itself', () => {
    const file = { face: 'file', font: 'file:///f.ttf' };
    expect(on({ OS: 'android' }, PHONE)(file)).toContain('@font-face');
    expect(on({ OS: 'ios' }, PHONE)(file)).not.toContain('@font-face');
  });

  test("Chinese characters first in the app's own kind", () => {
    const serif = { face: 'serif' };
    expect(on({ OS: 'ios' }, PHONE, 'zh-Hant')(serif)).toContain("ui-serif, 'Songti TC'");
    expect(on({ OS: 'ios' }, PHONE, 'zh-Hans')(serif)).toContain("ui-serif, 'Songti SC'");
  });
});

describe('on an open page', () => {
  // The two style elements of a page that was made with `text`, each noting what is put into it.
  function page(text, fonts) {
    const styles = Object.fromEntries(
      Array.from(typeStyles(text).matchAll(/<style id="([^"]*)">([^<]*)<\/style>/g), ([, id, content]) => {
        const put = [content];
        return [id, { put, get textContent() { return put.at(-1); }, set textContent(next) { put.push(next); } }];
      }),
    );
    const win = { tdmChangeText: jest.fn(change => change()), tdmTextResized: jest.fn() };
    const document = { getElementById: id => styles[id] ?? null, fonts };
    const run = next => new Function('window', 'document', typeCssJs(next))(win, document);
    return { styles, win, run, css: () => styles['tdm-type-font'].textContent + styles['tdm-type'].textContent };
  }
  const FILE = { face: 'file', font: 'file:///it\'s "f".ttf' };

  test('a change keeps the place, now and when a font has loaded; the same text again does nothing', async () => {
    const fonts = { load: jest.fn(async () => []) };
    const { win, run, css: now } = page(css(), fonts);
    run(css());
    expect(win.tdmChangeText).not.toHaveBeenCalled();
    const next = css({ ...FILE, line: 2 });
    run(next);
    expect(now()).toBe(next);
    expect(win.tdmChangeText).toHaveBeenCalledTimes(1);
    expect(win.tdmTextResized).not.toHaveBeenCalled();
    expect(fonts.load).toHaveBeenCalledWith("1em 'tdm-custom-font'");
    await Promise.resolve();
    expect(win.tdmTextResized).toHaveBeenCalledTimes(1);
  });

  test('the font file is loaded anew only where it is another one', () => {
    const { styles, run, css: now } = page(css(FILE));
    const [made] = styles['tdm-type-font'].put;
    expect(made).toContain('@font-face');
    run(css({ ...FILE, line: 2 }));
    run(css({ ...FILE, line: 2.1 }));
    expect(styles['tdm-type-font'].put).toEqual([made]);
    expect(now()).toBe(css({ ...FILE, line: 2.1 }));
    run(css({ face: 'file', font: 'file:///g.ttf', line: 2.1 }));
    expect(styles['tdm-type-font'].put).toHaveLength(2);
    run(css());
    expect(now()).toBe(css());
  });

  test('a font that does not load, and a page without a place to keep, the styles or fonts to ask', async () => {
    const { win, run } = page(css(), { load: async () => { throw new Error('gone'); } });
    run(css({ line: 2 }));
    await Promise.resolve();
    await Promise.resolve();
    expect(win.tdmTextResized).not.toHaveBeenCalled();
    const preview = page(css());
    delete preview.win.tdmChangeText;
    preview.run(css({ line: 2 }));
    expect(preview.css()).toBe(css({ line: 2 }));
    expect(() => new Function('window', 'document', typeCssJs(css()))({}, { getElementById: () => null })).not.toThrow();
  });
});
