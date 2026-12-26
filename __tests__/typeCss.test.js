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
const { typeCss, typeCssJs } = load({ OS: 'android' }, PHONE);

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
  expect(serif).toMatch(/html #workskin, .*\.userstuff > p:not\(\[class\]\).* \{ font-family: ui-serif, /);
  expect(css({ face: 'serif' }, { hant: true })).toContain("ui-serif, 'Songti TC', 'Songti SC', serif;");
  expect(css({ face: 'kai' })).toContain("ui-serif, 'Kaiti SC', 'Kaiti TC', serif;");
  expect(css({ face: 'kai' })).toContain('--tdm-tr-hant: "Kaiti TC"');
});

test('a font file under a name of our own, which no stored name or path can break out of', () => {
  const font = "file:///c/My Font (1)'.ttf');}</style><script>x()</script>";
  const file = css({ face: 'file', font, fontFamily: "a}</style>'" });
  expect(rules(file)[0]).toBe(
    "@font-face {font-family: 'tdm-custom-font'; src: url('file:///c/My%20Font%20%281%29%27.ttf%27%29;}%3C/style%3E%3Cscript%3Ex%28%29%3C/script%3E')}",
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

test('the distance of paragraphs; web views without :where() keep the first of the two rules', () => {
  const [, story, plain] = rules(css({ para: 0.4 }));
  expect(story).toMatch(/> p:not\(\[class\]\) \{ margin-top: 0\.4em; margin-bottom: 0\.4em; \}$/);
  expect(story).not.toContain(':where');
  expect(plain).toMatch(/^html #workskin p:where\(.*\) \{ margin-top: 0\.4em; margin-bottom: 0\.4em; \}$/);
});

test('the margins of a phone; on a tablet they change the line, not the edge', () => {
  expect(css({ margin: 'narrow' })).toContain('max-width: 900px; padding: 20px 12px var(--tdm-room, 120px);');
  expect(css({ margin: 'wide' })).toContain('max-width: 680px; padding: 20px 32px var(--tdm-room, 120px);');
  expect(css({ margin: 'wide' }, { longest: '34em' })).toContain('max-width: 34em; padding: 20px 20px var(--tdm-room, 120px);');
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
  function page(text, fonts) {
    const style = { textContent: text };
    const win = { tdmTextResized: jest.fn() };
    const document = { getElementById: id => (id === 'tdm-type' ? style : null), fonts };
    return { style, win, run: next => new Function('window', 'document', typeCssJs(next))(win, document) };
  }

  test('a change keeps the place, now and when a font has loaded; the same text again does nothing', async () => {
    const fonts = { load: jest.fn(async () => []) };
    const { style, win, run } = page(css(), fonts);
    run(css());
    expect(win.tdmTextResized).not.toHaveBeenCalled();
    const next = css({ face: 'file', font: 'file:///it\'s "f".ttf', line: 2 });
    run(next);
    expect(style.textContent).toBe(next);
    expect(win.tdmTextResized).toHaveBeenCalledTimes(1);
    expect(fonts.load).toHaveBeenCalledWith("1em 'tdm-custom-font'");
    await Promise.resolve();
    expect(win.tdmTextResized).toHaveBeenCalledTimes(2);
  });

  test('a font that does not load, and a page without the style or without fonts to ask', async () => {
    const { win, run } = page(css(), { load: async () => { throw new Error('gone'); } });
    run(css({ line: 2 }));
    await Promise.resolve();
    await Promise.resolve();
    expect(win.tdmTextResized).toHaveBeenCalledTimes(1);
    const old = page(css());
    old.run(css({ line: 2 }));
    expect(old.style.textContent).toBe(css({ line: 2 }));
    expect(() => new Function('window', 'document', typeCssJs(css()))({}, { getElementById: () => null })).not.toThrow();
  });
});
