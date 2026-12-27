// The app's engine in a release build loses what an `await` inside an object or array literal brings, if that literal is
// a branch of `a ? b : c` or the default of a destructured name: what comes out is an empty one. (The optimizer of Hermes
// 250829098.0.10, which React Native 0.85.3 comes with, makes the literal anew after the wait.) Jest runs on Node and sees
// nothing of it, so the source is checked here. With &&, || and ?? the engine gets it right, but they are as easy to leave out.
const fs = require('fs');
const path = require('path');
const { parseSync, traverse } = require('@babel/core');

const root = path.join(__dirname, '..');
const files = fs
  .readdirSync(path.join(root, 'main'), { recursive: true })
  .filter(name => /\.(jsx?|tsx?)$/.test(name))
  .map(name => path.join('main', name));

function lostAwaits(code, filename) {
  const plugins = /\.tsx?$/.test(filename) ? ['jsx', 'typescript'] : ['jsx'];
  const ast = parseSync(code, { filename: path.join(root, filename), babelrc: false, configFile: false, parserOpts: { plugins } });
  const found = new Set();
  const isBranch = literal => {
    const { parentPath: parent, key } = literal;
    if (parent.isTSAsExpression() || parent.isTSSatisfiesExpression()) return isBranch(parent);
    return (parent.isConditionalExpression() && key !== 'test') || parent.isLogicalExpression() || (parent.isAssignmentPattern() && key === 'right');
  };
  traverse(ast, {
    AwaitExpression(wait) {
      for (let at = wait; at && !at.isFunction(); at = at.parentPath) {
        if ((at.isObjectExpression() || at.isArrayExpression()) && isBranch(at)) found.add(`${filename}:${at.node.loc.start.line}`);
      }
    },
  });
  return [...found];
}

test('finds such a literal', () => {
  const lines = [
    'const a = async () => (b ? { c: await d() } : e);',
    'const a = async () => (b ? await e() : { c: { f: (await d()).g } });',
    'const a = async () => b && [await d()];',
    'const a = async () => { const { c = { f: await d() } } = b; };',
  ];
  expect(lines.flatMap(line => lostAwaits(line, 'a.js'))).toHaveLength(lines.length);
  const fine = [
    'const a = async () => ({ c: await d() });',
    'const a = async () => (b ? e({ c: await d() }) : null);',
    'const a = async () => { let g; if (b) g = { c: await d() }; return g; };',
    'const a = b ? { onPress: async () => { await d(); } } : null;',
  ];
  expect(fine.flatMap(line => lostAwaits(line, 'a.js'))).toEqual([]);
});

test('no await stands in a literal that is a branch', () => {
  expect(files.length).toBeGreaterThan(200);
  expect(files.flatMap(name => lostAwaits(fs.readFileSync(path.join(root, name), 'utf8'), name))).toEqual([]);
});
