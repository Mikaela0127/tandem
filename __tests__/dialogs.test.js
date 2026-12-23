// On iOS a plain React Native Modal turns the whole app to portrait while it is open.
import fs from 'fs';
import path from 'path';

const root = path.join(__dirname, '..', 'main');
const files = fs
  .readdirSync(root, { recursive: true })
  .filter(name => /\.(jsx?|tsx?)$/.test(name) && path.basename(name) !== 'AppModal.jsx');

test('every dialog uses AppModal', () => {
  const plain = files.filter(name => {
    const source = fs.readFileSync(path.join(root, name), 'utf8');
    const imports = source.match(/import\s*\{[^}]*\}\s*from\s*['"]react-native['"]/g) ?? [];
    return imports.some(statement => /\bModal\b/.test(statement));
  });
  expect(plain).toEqual([]);
});
