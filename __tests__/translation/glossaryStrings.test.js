// The glossary screens only use string keys that exist in English and Simplified
// Chinese, with the same placeholders in both.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..', '..');
const en = require('../../languages/en.json');
const zh = require('../../languages/zh-Hans.json');

const SCREENS = ['GlossaryEditScreen.jsx', 'GlossaryListScreen.jsx'].map(name =>
  path.join(root, 'main', 'screens', 'translation', name),
);

function keysIn(file) {
  const text = fs.readFileSync(file, 'utf8');
  return [...text.matchAll(/'((?:glossary|translation|general)_[A-Za-z0-9_-]+)'/g)].map(m => m[1]);
}

function placeholders(value) {
  return [...String(value).matchAll(/{{\s*(\w+)\s*}}/g)].map(m => m[1]).sort();
}

test('every key the glossary screens use exists in en and zh-Hans with the same placeholders', () => {
  const keys = [...new Set(SCREENS.flatMap(keysIn))];
  expect(keys).toEqual(expect.arrayContaining(['general_retry', 'glossary_save_failed', 'glossary_scope_work_id']));
  const missing = keys.filter(k => !(k in en) || !(k in zh));
  expect(missing).toEqual([]);
  const mismatched = keys.filter(k => placeholders(en[k]).join() !== placeholders(zh[k]).join());
  expect(mismatched).toEqual([]);
});
