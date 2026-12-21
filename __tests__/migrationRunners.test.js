// library.db is migrated by two classes; both must reach the same version.
import fs from 'fs';
import path from 'path';

const read = file => fs.readFileSync(path.join(__dirname, '..', 'main', 'storage', file), 'utf8');

function summary(source) {
  const target = Number(/const TARGET_VERSION = (\d+);/.exec(source)[1]);
  const steps = [...source.matchAll(/await (from\d+to\d+)\(this\.db\)/g)].map(m => m[1]);
  return { target, steps };
}

test('Database.js and DatabaseManager.js run the same migrations to the same version', () => {
  const a = summary(read('Database.js'));
  const b = summary(read('DatabaseManager.js'));
  expect(a).toEqual(b);
  expect(a.steps[a.steps.length - 1]).toBe(`from${a.target - 1}to${a.target}`);
});
