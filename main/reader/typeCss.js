// The reader's text settings as CSS. They stand after the work's own CSS, in style elements of their
// own, so that they can change on an open page. A setting at its default adds no rule: the text then
// looks as the work and the base style (web/worksScreen/fetchChapter.js) have it.
import i18n from 'i18next';
import { Platform } from 'react-native';
import { IS_TABLET, readerLine } from '../utils/tablet';
import { escapeStyleText, FLUSH, JOINED, OWN_LOOK } from '../web/worksScreen/serializeHtml';
import { textSize } from './readerSettings';

const STYLE_IDS = ['tdm-type-font', 'tdm-type'];
// What the page has under the text without anything that needs more.
export const PAGE_ROOM = 120;

const SYSTEM = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
// The page's own name for the chosen file, whose name could be anything.
export const FILE_FONT = 'tdm-custom-font';

// Fonts for the text of a work, and for a translation into Chinese. In the text the Latin letters
// come first; in a translation the Chinese font does, or its quotation marks and dashes would come
// from a Latin one. Which Chinese fonts are there differs: Android has a serif as `serif`, a Mac has
// Songti and Kaiti, an iPhone may have none of them.
const faces = hant => {
  const songti = hant ? "'Songti TC', 'Songti SC'" : "'Songti SC', 'Songti TC'";
  const kaiti = hant ? "'Kaiti TC', 'Kaiti SC'" : "'Kaiti SC', 'Kaiti TC'";
  return {
    system: { stack: SYSTEM },
    serif: {
      stack: `ui-serif, ${songti}, serif`,
      hant: '"Songti TC", "Noto Serif CJK TC", "Source Han Serif TC", "PingFang TC", serif',
      hans: '"Songti SC", "Noto Serif CJK SC", "Source Han Serif SC", "PingFang SC", serif',
    },
    kai: {
      stack: `ui-serif, ${kaiti}, serif`,
      hant: '"Kaiti TC", "PingFang TC", sans-serif',
      hans: '"Kaiti SC", "PingFang SC", sans-serif',
    },
    file: {
      stack: `'${FILE_FONT}', ${SYSTEM}`,
      hant: `"${FILE_FONT}", "PingFang TC", "Noto Sans CJK TC", "Source Han Sans TC", sans-serif`,
      hans: `"${FILE_FONT}", "PingFang SC", "Noto Sans CJK SC", "Source Han Sans SC", sans-serif`,
    },
  };
};

/** For chineseFonts.js: the font families to look for Chinese characters in, and the system's. */
export const probedFonts = {
  plain: SYSTEM,
  serif: faces(false).serif.stack,
  kai: `'Kaiti SC', 'Kaiti TC', ${SYSTEM}`,
};

// Between the text and the edge of the window, and the longest line on a phone, which only one held
// sideways reaches. A tablet has longest lines of its own (tablet.js), and with large text or in a
// narrow window nothing but the edge.
const MARGINS = {
  narrow: { side: 12, width: 900 },
  normal: { side: 20, width: 800 },
  wide: { side: 32, width: 680 },
};

// The picker's local copy: a file: URI (content: also accepted). Characters that could end the CSS
// string or the <style> element are percent-encoded, which names the same file. Anything else loads
// nothing.
function fontUrl(value) {
  const url = String(value ?? '');
  if (!/^(file|content):/i.test(url)) return '';
  return url.replace(/['"\\<>()\s\u0000-\u001f\u007f]/g, c =>
    c.charCodeAt(0) < 0x80 ? `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}` : encodeURIComponent(c),
  );
}

// Everything in the work inherits font and line height from its root. The paragraphs are named too, to
// win over a work's rule for every <p>. A paragraph or box with a look of its own (a chat message, a
// letter) keeps what the author gave it. `spared`: one more mark of the serializer that a rule passes over.
const without = (...marks) => marks.map(mark => (mark ? `:not([${mark}])` : '')).join('');
const roots = spared => ['html #workskin', 'html #workskin .userstuff'].map(text => `${text}${without(spared)}`).join(', ');
const storyP = spared =>
  ['html #workskin .userstuff', 'html #workskin'].map(text => `${text} > p${without(OWN_LOOK, spared)}`).join(', ');
// Those in a list, a quotation or a plain box. In a rule of its own: web views from before 2021 do not
// know the selector, and would drop the rule. Named with the class as well: a work can have a rule for
// ".userstuff p".
const plainP = (spared, texts = ['html #workskin', 'html #workskin .userstuff']) => {
  const marked = `.userstuff [${OWN_LOOK}], .userstuff [${OWN_LOOK}] p${spared ? `, [${spared}]` : ''}`;
  return texts.map(text => `${text} p:where(:not(${marked}))`).join(', ');
};

const indentRules = size => [
  `${storyP(FLUSH)} { text-indent: ${size}; }`,
  // Not AO3's own lines, which stand outside .userstuff.
  `${plainP(FLUSH, ['html #workskin .userstuff'])} { text-indent: ${size}; }`,
  // It is inherited: whatever has lines of its own in a paragraph would begin with it too. A translation does.
  `p:not([${OWN_LOOK}]) > :not(.tdm-tr) { text-indent: 0; }`,
  `#workskin p[${FLUSH}="spaces"]:not([${OWN_LOOK}]) > .tdm-tr { text-indent: ${size}; }`,
];

const letterRules = size => [
  `${roots(JOINED)}, ${storyP(JOINED)} { letter-spacing: ${size}; }`,
  `${plainP(JOINED)} { letter-spacing: ${size}; }`,
  // As weak as can be: it only ends what is inherited.
  `[${JOINED}] { letter-spacing: normal; }`,
  `[${JOINED}] > .tdm-tr { letter-spacing: ${size}; }`,
];

/**
 * The CSS of `settings` (readerSettings.js). `longest` is the longest line on a tablet, null on a
 * phone; `hant` whether the app speaks Traditional Chinese; `opensFile` whether the page can open
 * the font file itself (else fontFile.js hands it over).
 */
export function typeCss(settings, { longest = null, hant = false, opensFile = true } = {}) {
  const { face, font, line, para, indent, letters, margin } = settings;
  const { stack, hant: trHant, hans: trHans } = faces(hant)[face];
  const { side, width } = MARGINS[margin];
  const story = [];
  const variables = [];
  if (face !== 'system') {
    story.push(`font-family: ${stack};`);
    variables.push(`--tdm-tr-hant: ${trHant};`, `--tdm-tr-hans: ${trHans};`);
  }
  if (line !== 1.6) {
    story.push(`line-height: ${line};`);
    // Chinese needs a little more than the text it stands under.
    variables.push(`--tdm-tr-line: ${+(line + 0.15).toFixed(2)};`);
  }
  const rules = [
    // Always the first line (see parts()).
    face === 'file' && opensFile ? `@font-face {font-family: '${FILE_FONT}'; src: url('${fontUrl(font)}')}` : '',
    `html body { font-family: ${stack}; font-size: ${textSize(settings)}em; line-height: ${line}; ` +
      `max-width: ${longest ?? `${width}px`}; ` +
      // The reader's bars and sheets need more (tdmSetRoom of positionScript.js).
      `padding: 20px ${side}px var(--tdm-room, ${PAGE_ROOM}px); }`,
    variables.length > 0 ? `:root { ${variables.join(' ')} }` : '',
    ...(story.length > 0 ? [`${roots()}, ${storyP()}`, plainP()].map(which => `${which} { ${story.join(' ')} }`) : []),
    // The gap is the larger one of the two margins that meet, so both are set.
    ...(para !== 1
      ? [storyP(), plainP()].map(which => `${which} { margin-top: ${para}em; margin-bottom: ${para}em; }`)
      : []),
    ...(indent > 0 ? indentRules(`${indent}em`) : []),
    ...(letters > 0 ? letterRules(`${letters / 100}em`) : []),
  ];
  return rules.filter(Boolean).join('\n');
}

/** Whether the app hands the font file to the page (fontFile.js): iOS lets a page open no file of the app. */
export const handsOverFont = ({ face, font }) => Platform.OS === 'ios' && face === 'file' && font !== '';

// Until it has, a new page shows no text, or every chapter would come in another font first and then
// be set anew. For three seconds at most, as long as browsers wait for a font that a page opens.
export const FONT_WAIT = 'tdm-font-wait';
export const fontWait = settings =>
  handsOverFont(settings)
    ? `<style id="${FONT_WAIT}">@keyframes ${FONT_WAIT} { from { opacity: 0; } } body { animation: ${FONT_WAIT} 3s step-end; }</style>`
    : '';

/** The same for this device, at a text size of the system. */
export const pageTypeCss = (settings, textScale) =>
  typeCss(settings, {
    longest: IS_TABLET ? readerLine(textScale, settings.margin) : null,
    hant: String(i18n.language).startsWith('zh-Hant'),
    opensFile: Platform.OS === 'android',
  });

// The font file's rule apart from the others: put in anew it loads the file again, and there is no text
// until it has.
const parts = css => {
  const end = css.startsWith('@font-face') ? css.indexOf('\n') + 1 : 0;
  return [css.slice(0, end), css.slice(end)];
};

/** Such CSS for a page that is being made. */
export const typeStyles = css =>
  parts(css)
    .map((part, i) => `<style id="${STYLE_IDS[i]}">${escapeStyleText(part)}</style>`)
    .join('\n  ');

/** Puts such CSS on an open page. The place in the text is kept, also while a font still loads. */
export const typeCssJs = css => `
    (function (parts) {
      var styles = ${JSON.stringify(STYLE_IDS)}.map(function (id) { return document.getElementById(id); });
      var differs = function (style, i) { return style && style.textContent !== parts[i]; };
      if (!styles.some(differs)) return;
      var change = function () {
        styles.forEach(function (style, i) { if (differs(style, i)) style.textContent = parts[i]; });
      };
      if (!window.tdmChangeText) return change();
      window.tdmChangeText(change);
      if (document.fonts) document.fonts.load("1em '${FILE_FONT}'").then(window.tdmTextResized, function () {});
    })(${JSON.stringify(parts(css))});
    true;
`;
