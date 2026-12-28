// A release build writes the lines of the console to the system's log, which other software and anybody with the phone
// on a cable can read. So no line holds what the reader looks for or reads: no tag, title, name, address or id. What may
// stand in a line is fixed text, a count, a status number, one of the values below, and an error as forLog
// (main/web/hideFromLog.js) gives it, because the message of an error can have an address.
const fs = require('fs');
const path = require('path');
const { parseSync, traverse } = require('@babel/core');

const root = path.join(__dirname, '..');
const files = fs
  .readdirSync(path.join(root, 'main'), { recursive: true })
  .filter(name => /\.(jsx?|tsx?)$/.test(name))
  .map(name => path.join('main', name));

// Add one here only if it can never hold the reader's words, an address, or the id of a work or a chapter. Each is
// for its own file: a "name" is that of a setting in one and that of a reader in another.
const HARMLESS = {
  'main/downloads/DownloadManager.js': ['randomDelay'],
  'main/downloads/DownloadQueue.js': ['key'], // the name of a list of downloads
  'main/reader/wordRules.js': ['rules.indexOf(rule) + 1'],
  'main/screens/JSErrorScreen.jsx': ['errorInfo'], // the components around an error of the app
  'main/screens/chapterReader.jsx': ['data.type'], // of a message from the reader's page
  'main/storage/Database.js': ['count'], // works taken out of the database
  'main/utils/useDisplaySettings.js': ['name'], // of a display setting
  'main/web/browse/fetchTagsWorks.js': ['paginationInfo.currentPage', 'paginationInfo.maxPages'],
  'main/web/browse/fetchWorks.js': ['paginationInfo.currentPage', 'paginationInfo.maxPages'],
  'main/web/other/tagUtils.js': ['exists', 'isCanonical'],
  'main/web/updater.js': ['intervalMinutes', 'networkType'],
  'main/web/worksScreen/fetchWork.js': ['page.problem', 'problem'], // workPageCheck.js: one of a few fixed texts
};
const isNumber = text => /^[\w.]+\.(length|status)$/.test(text);

// These ask AO3 for nothing and open no file: their errors are those of the database and of the app's own settings.
const hasOwnErrors = (code, file) => /^main\/storage\//.test(file) && !/react-native-fs|downloads\//.test(code);
const isError = text => /^(e|err|error|\w+Error)$/.test(text);

// Their lines are still to be done.
const LEFT = ['main/screens/workScreen.jsx', 'main/web/worksScreen/fetchChapter.js'];

function tellingLines(code, filename) {
  const plugins = /\.tsx?$/.test(filename) ? ['jsx', 'typescript'] : ['jsx'];
  const ast = parseSync(code, { filename: path.join(root, filename), babelrc: false, configFile: false, parserOpts: { plugins } });
  const textOf = node => code.slice(node.start, node.end);
  const found = [];
  const isForDevelopers = at =>
    at.findParent(({ node }) => ['IfStatement', 'LogicalExpression'].includes(node.type) && textOf(node.test ?? node.left) === '__DEV__');
  const mayStand = node => {
    if (node.type === 'StringLiteral') return true;
    if (node.type === 'TemplateLiteral') return node.expressions.every(mayStand);
    const text = textOf(node);
    return /^forLog\((e|err|error|\w+Error)\)$/.test(text) || (HARMLESS[filename] ?? []).includes(text) || isNumber(text) || (hasOwnErrors(code, filename) && isError(text));
  };
  traverse(ast, {
    Identifier(at) {
      if (at.node.name !== 'console' || !at.isReferencedIdentifier() || isForDevelopers(at)) return;
      const call = at.parentPath.parentPath;
      const isCall = at.parentPath.isMemberExpression() && call.isCallExpression() && call.node.callee === at.parent;
      if (!isCall || !call.node.arguments.every(mayStand)) found.push(`${filename}:${at.node.loc.start.line}`);
    },
  });
  return found;
}

test('finds a line that tells too much', () => {
  const lines = [
    'console.log(`Fetching works from: ${url}`);',
    "console.log('res:', presets);",
    'console.error("Work not loaded:", error);',
    'console.error("Work not loaded:", error.message);',
    'console.log(forLog(title));',
    'load().catch(console.error);',
    'const { log } = console;',
    '__DEV__ || console.log(works.length, title);',
  ];
  // The last one is a mistake, but one for developers all the same.
  expect(tellingLines(lines.join('\n'), 'main/screens/a.jsx')).toEqual([1, 2, 3, 4, 5, 6, 7].map(n => `main/screens/a.jsx:${n}`));

  const fine = [
    'console.log(`Found ${works.length} works, status ${answer.status}`);',
    'console.error("Work not loaded:", forLog(error));',
    'if (__DEV__) console.log(url);',
  ];
  expect(tellingLines(fine.join('\n'), 'main/screens/a.jsx')).toEqual([]);

  const ownError = 'console.error("Not saved:", error);';
  expect(tellingLines(ownError, 'main/storage/a.js')).toEqual([]);
  // The path of a download is in what goes wrong with it.
  expect(tellingLines(`import RNFS from 'react-native-fs';\n${ownError}`, 'main/storage/a.js')).toEqual(['main/storage/a.js:2']);
  expect(tellingLines('console.warn(`Not saved: ${name}`);', 'main/screens/a.jsx')).toEqual(['main/screens/a.jsx:1']);
});

test('no line of the log tells what the reader looks for or reads', () => {
  expect(files).toContain(LEFT[0]);
  const found = files.filter(file => !LEFT.includes(file)).flatMap(file => tellingLines(fs.readFileSync(path.join(root, file), 'utf8'), file));
  expect(found).toEqual([]);
});
