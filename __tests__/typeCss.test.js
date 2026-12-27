/* eslint-disable no-new-func -- the page's code is a source string; the test loads it as the WebView would */
// The text settings of the reader as CSS, and their change on an open page.
import { cascade } from './helpers/cascade';
import { TRANSLATION_SCRIPT_BODY } from '../main/reader/translationScript';
import { DEFAULTS } from '../main/reader/readerSettings';
import { sanitizeStoredHtml } from '../main/web/worksScreen/serializeHtml';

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

// The rules on a chapter as the page has it, each paragraph with its translation and what stands under that while it is
// on its way (translationScript.js). `work`: the CSS of the work, before the reader's own.
describe('on a chapter', () => {
  const chapter = work =>
    sanitizeStoredHtml(
      `<div id="workskin">
        <div class="notes"><h3>Notes:</h3><blockquote class="userstuff"><p id="note">Hello.</p></blockquote><p id="jump">(See the end.)</p></div>
        <div class="userstuff">
          <h3 id="heading">One</h3>
          <p id="plain">The ferry <em>came</em>.</p>
          <p id="divider">* * *</p>
          <p id="middle" align="center">Two</p>
          <p id="spaces">&nbsp; &nbsp; It was late.</p>
          <p id="arabic">مرحبا <em>you</em></p>
          <p id="word">She said <em>سلام</em>.</p>
          <p id="letter" class="letter">Dear you,</p>
          <p id="arabicLetter" class="letter">سلام</p>
          <div class="letter"><p id="inLetter">Yours</p></div>
          <blockquote><p id="quoted">Said long ago.</p><p id="quotedArabic">قديم</p></blockquote>
          <div><p id="boxed">In a plain box.</p><p id="boxedSpaces">　　它晚了。</p></div>
          <ul><li id="item">One<p id="listed">Two</p></li></ul>
          <table><tr><td><p id="cell">Three</p></td></tr></table>
        </div>
      </div>`,
      new Set(work ? ['letter'] : []),
    ).replace(/<\/p>/g, '<span class="tdm-tr">译文</span><span class="tdm-st"><span class="tdm-chip">重试</span></span></p>');
  const on = (changes, { work = '', old } = {}) => cascade(chapter(work), `${work} ${css(changes)}`, { old });
  // The elements among `ids` that have the value `is` of the property.
  const which = (look, name, is) => ids => ids.split(' ').filter(id => look(id, name) === is).join(' ');

  const PARAGRAPHS =
    '#note #jump #plain #divider #middle #spaces #arabic #word #letter #inLetter #quoted #boxed #boxedSpaces #listed #cell';
  const translated = ids => ids.split(' ').map(id => `${id}>.tdm-tr`).join(' ');

  test('the first line of a paragraph is indented, and that of its translation', () => {
    const work = '#workskin .letter { color: red; }';
    const indented = which(on({ indent: 2 }, { work }), 'text-indent', '2em');
    expect(indented(`${PARAGRAPHS} #heading #item`)).toBe('#note #plain #arabic #word #quoted #boxed');
    // The author's spaces are gone in a translation.
    expect(indented(translated(PARAGRAPHS))).toBe(translated('#note #plain #spaces #arabic #word #quoted #boxed #boxedSpaces'));
    // Nothing else in it begins with an indent of its own.
    expect(indented('#plain>em #plain>.tdm-st #plain>.tdm-st>.tdm-chip #spaces>.tdm-st #quoted>.tdm-st')).toBe('');
  });

  test('an old web view indents what stands in the text itself, and nothing that should not be', () => {
    const indented = which(on({ indent: 0.5 }, { old: true }), 'text-indent', '0.5em');
    expect(indented(`${PARAGRAPHS} #heading #item`)).toBe('#note #plain #arabic #word #letter');
    expect(indented(translated('#plain #spaces #boxedSpaces #divider'))).toBe(translated('#plain #spaces #boxedSpaces'));
  });

  test("the work's own indent goes on where the reader has none, and in what has a look of its own", () => {
    const work = '#workskin .userstuff p { text-indent: 5em; } #workskin .userstuff .letter { text-indent: 3em; }';
    expect(which(on({}, { work }), 'text-indent', '5em')('#plain #divider #quoted')).toBe('#plain #divider #quoted');
    const look = on({ indent: 2 }, { work });
    expect(['#plain', '#quoted', '#divider', '#letter', '#letter>.tdm-tr'].map(id => look(id, 'text-indent'))).toEqual([
      '2em', '2em', '5em', '3em', '3em',
    ]);
  });

  test.each([[undefined], [true]])('the letters of the whole chapter stand further apart, but for those that join (an old web view: %s)', old => {
    const spaced = which(on({ letters: 5 }, { old }), 'letter-spacing', '0.05em');
    const others = PARAGRAPHS.replace(' #arabic', '');
    expect(spaced(`${PARAGRAPHS} #heading #item`)).toBe(`${others} #heading #item`);
    const joined = '#arabic #arabic>em #word>em #quotedArabic #arabicLetter';
    expect(which(on({ letters: 5 }, { old }), 'letter-spacing', 'normal')(`${joined} #plain>em`)).toBe(joined);
    expect(spaced(translated(`${PARAGRAPHS} #quotedArabic`))).toBe(translated(`${PARAGRAPHS} #quotedArabic`));
  });

  test("the work's own letter spacing: a rule for every paragraph gives way, a look of its own stays", () => {
    const work = '#workskin .userstuff p { letter-spacing: 3px; } #workskin .userstuff .letter { letter-spacing: 9px; }';
    const look = on({ letters: 20 }, { work });
    expect(['#plain', '#quoted', '#letter', '#arabicLetter'].map(id => look(id, 'letter-spacing'))).toEqual(['0.2em', '0.2em', '9px', '9px']);
  });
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
