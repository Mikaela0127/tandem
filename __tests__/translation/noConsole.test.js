// Design 13.2, key handling: nothing under main/translation/ may log, so request
// bodies, keys and translated text never reach a device log or error report.
const fs = require('fs');
const path = require('path');

function sourceFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx|js|jsx)$/.test(entry.name) ? [full] : [];
  });
}

test('main/translation, the translation screens and the reader bridge have no console calls', () => {
  const main = path.join(__dirname, '..', '..', 'main');
  const files = [
    ...sourceFiles(path.join(main, 'translation')),
    ...sourceFiles(path.join(main, 'screens', 'translation')),
    // Runs in the reader WebView, where it sees chapter text and translations.
    path.join(main, 'reader', 'translationScript.js'),
  ];
  const offenders = files.filter(file =>
    /\bconsole\s*(\.|\[)/.test(fs.readFileSync(file, 'utf8')),
  );
  expect(offenders).toEqual([]);
});
