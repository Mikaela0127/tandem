// library.db is opened and migrated in one place, DatabaseManager.js; Database.js only
// hands out its connection.
import fs from 'fs';
import path from 'path';

const read = file => fs.readFileSync(path.join(__dirname, '..', 'main', 'storage', file), 'utf8');

function summary(source) {
  const target = Number(/const TARGET_VERSION = (\d+);/.exec(source)[1]);
  const steps = [...source.matchAll(/await (from\d+to\d+)\(this\.db\)/g)].map(m => m[1]);
  return { target, steps };
}

test('DatabaseManager.js migrates step by step up to its target version', () => {
  const { target, steps } = summary(read('DatabaseManager.js'));
  expect(steps).toEqual(Array.from({ length: target - 1 }, (_, i) => `from${i + 1}to${i + 2}`));
});

test('Database.js neither opens library.db nor migrates it', () => {
  const source = read('Database.js');
  expect(source).not.toMatch(/openDatabase/);
  expect(source).not.toMatch(/from\d+to\d+/);
  expect(source).toMatch(/manager\.open\(\)/);
});
