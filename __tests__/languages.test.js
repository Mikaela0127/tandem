// The language files, and that the screens take their words from them.
const fs = require('fs');
const path = require('path');
const parser = require('@babel/parser');
const traverse = require('@babel/traverse').default;

const root = path.join(__dirname, '..');
const read = language =>
  JSON.parse(fs.readFileSync(path.join(root, 'languages', `${language}.json`), 'utf8'));
const LANGUAGES = ['en', 'fr', 'zh-Hans', 'zh-Hant', 'ja', 'ko'];
const strings = Object.fromEntries(LANGUAGES.map(language => [language, read(language)]));

const files = fs
  .readdirSync(path.join(root, 'main'), { recursive: true })
  .filter(file => /\.jsx?$/.test(file));
const trees = files.map(file => [
  file,
  parser.parse(fs.readFileSync(path.join(root, 'main', file), 'utf8'), {
    sourceType: 'module',
    plugins: ['jsx', 'typescript'],
  }),
]);

const isTranslate = callee => callee.name === 't' || callee.property?.name === 't';

test('every string asked for exists', () => {
  const missing = [];
  for (const [file, tree] of trees) {
    traverse(tree, {
      CallExpression({ node }) {
        if (!isTranslate(node.callee)) return;
        const [key] = node.arguments;
        const options = key?.type === 'ConditionalExpression' ? [key.consequent, key.alternate] : [key];
        for (const option of options) {
          if (option?.type !== 'StringLiteral') continue;
          const { value } = option;
          if (!(value in strings.en) && !(`${value}_other` in strings.en)) {
            missing.push(`${file}: ${value}`);
          }
        }
      },
    });
  }
  expect(missing).toEqual([]);
});

// French has no texts for the translation features yet (see the README).
const NOT_IN_FRENCH =
  /^(translation|glossary|whole_work|allowance|ao3_(rating|warning|category))_|^screen_preferences_(setting_sync_bookmarks|label_bookmarks_category)$|^screen_work_translate_screen$|^component_comments_translate$/;

test.each(LANGUAGES)('%s has every string', language => {
  const missing = Object.keys(strings.en).filter(key => !(key in strings[language]));
  expect(missing.filter(key => language !== 'fr' || !NOT_IN_FRENCH.test(key))).toEqual([]);
});

const placeholders = text => [...new Set(text.match(/\{\{\s*\w+\s*\}\}/g))].sort();

test.each(LANGUAGES)('%s fills in the same values as English', language => {
  const different = Object.keys(strings.en).filter(
    key =>
      key in strings[language] &&
      String(placeholders(strings[language][key])) !== String(placeholders(strings.en[key])),
  );
  expect(different).toEqual([]);
});

test('plurals use the forms i18next knows', () => {
  for (const language of LANGUAGES) {
    expect(Object.keys(strings[language]).filter(key => key.endsWith('_plural'))).toEqual([]);
  }
});

// A screen for developers, and what the parsers store for a page without a title.
const NOT_TRANSLATED =
  /^(screens\/more\/DebugScreen\.jsx|web\/browse\/fetchWorks\.js|web\/worksScreen\/fetchWork\.js)$/;

test('no text on screen is written in the code', () => {
  const found = [];
  const SHOWN = /^(title|message|body|subtitle|placeholder|accessibilityLabel|text[12]?|textLine[12]|label)$/;
  const isSentence = text => /[A-Za-z]{2,}/.test(text) && /[A-Z ]/.test(text.trim());
  const NAMES = new Set(['Tandem', 'AO3', 'https://raw.githubusercontent.com/…']);
  for (const [file, tree] of trees) {
    if (NOT_TRANSLATED.test(file)) continue;
    const report = (node, text) => found.push(`${file}:${node.loc.start.line} ${text.trim()}`);
    const texts = node => {
      switch (node?.type) {
        case 'StringLiteral':
          return [[node, node.value]];
        case 'TemplateLiteral':
          return [[node, node.quasis.map(part => part.value.cooked).join('')]];
        case 'ConditionalExpression':
          return [...texts(node.consequent), ...texts(node.alternate)];
        case 'LogicalExpression':
          return [...texts(node.left), ...texts(node.right)];
        case 'BinaryExpression':
          return node.operator === '+' ? [...texts(node.left), ...texts(node.right)] : [];
        case 'JSXExpressionContainer':
          return texts(node.expression);
        default:
          return [];
      }
    };
    const check = node =>
      texts(node).forEach(([at, text]) => {
        if (isSentence(text) && !NAMES.has(text)) report(at, text);
      });
    traverse(tree, {
      JSXText: ({ node }) => /[A-Za-z]{2,}/.test(node.value) && report(node, node.value),
      JSXElement: ({ node }) =>
        node.children.filter(child => child.type === 'JSXExpressionContainer').forEach(check),
      JSXAttribute: ({ node }) => SHOWN.test(node.name.name) && check(node.value),
      ObjectProperty: path =>
        SHOWN.test(path.node.key.name) &&
        // The names of the languages stay in their own language.
        !(path.node.key.name === 'label' && /advancedSearch|LanguageManager/.test(file)) &&
        check(path.node.value),
      CallExpression: ({ node }) => {
        const name = node.callee.property?.name ?? node.callee.name;
        if (/^(alert|showAlert|showToast)$/.test(name)) node.arguments.slice(0, 2).forEach(check);
      },
    });
  }
  expect(found).toEqual([]);
});
