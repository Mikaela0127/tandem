// Every action a workflow runs is pinned to a commit SHA: a tag can be moved to other
// code after review. There is no Dependabot, so the pins are bumped by hand, and the
// "# vX.Y.Z" comment says which release a SHA is.
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', '.github', 'workflows');
const files = fs.readdirSync(dir).filter(name => /\.ya?ml$/.test(name));

const usesLines = file =>
  fs
    .readFileSync(path.join(dir, file), 'utf8')
    .split('\n')
    .map((text, i) => ({ text, line: i + 1 }))
    .filter(({ text }) => /^\s*(?:-\s+)?uses:/.test(text));

test('the workflows directory has workflows', () => {
  expect(files.length).toBeGreaterThan(0);
});

describe.each(files)('%s', file => {
  test('pins every action to a full commit SHA with its release in a comment', () => {
    const bad = usesLines(file)
      .filter(({ text }) => {
        const m = text.match(/uses:\s*['"]?([^'"\s#]+)['"]?\s*(#.*)?$/);
        if (!m) return true;
        const [, ref, comment] = m;
        // Actions in this repository are reviewed with it.
        if (ref.startsWith('./')) return false;
        return !/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/.test(ref) || !/^#\s*v\d+(\.\d+){0,2}\s*$/.test(comment || '');
      })
      .map(({ text, line }) => `${file}:${line}: ${text.trim()}`);
    expect(bad).toEqual([]);
  });
});
