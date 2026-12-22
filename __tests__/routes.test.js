// Every screen that the source opens by name is one the navigator knows.
import fs from 'fs';
import path from 'path';

const root = path.join(__dirname, '..');
const files = fs
  .readdirSync(path.join(root, 'main'), { recursive: true })
  .filter(file => /\.jsx?$/.test(file))
  .map(file => path.join('main', file));
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('screens are opened by a name the navigator knows', () => {
  const routes = [...read('main/app.jsx').matchAll(/<Stack\.Screen\s+name=\{?['"](\w+)['"]/g)].map(m => m[1]);
  const opened = files.flatMap(file =>
    [...read(file).matchAll(/navigation(?:Ref)?\.(?:push|navigate|replace)\(\s*['"](\w+)['"]/g)].map(m => `${m[1]} (${file})`),
  );
  expect(opened.length).toBeGreaterThan(20);
  expect(opened.filter(entry => !routes.includes(entry.split(' ')[0]))).toEqual([]);
});
