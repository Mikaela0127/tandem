// scripts/build-release-apk.sh reads the keystore password from the Keychain, so it is
// never run here: these checks read the script. The password lives in the shell
// variable `pass`, which child processes (basename, apksigner) must never inherit.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const script = path.join(__dirname, '..', 'scripts', 'build-release-apk.sh');
const lines = fs
  .readFileSync(script, 'utf8')
  .split('\n')
  .map(line => line.trim())
  .filter(line => line && !line.startsWith('#'));

test('parses', () => {
  const result = spawnSync('bash', ['-n', script], { encoding: 'utf8' });
  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
});

test('unsets pass before assigning it, so an inherited export attribute is dropped', () => {
  // set +a does not clear an export attribute that a caller or local.env gave `pass`,
  // and an assignment keeps it.
  const firstAssignment = lines.findIndex(line => /^pass=/.test(line));
  const firstUnset = lines.findIndex(line => /^unset pass$/.test(line));
  expect(firstAssignment).toBeGreaterThan(-1);
  expect(firstUnset).toBeGreaterThan(-1);
  expect(firstUnset).toBeLessThan(firstAssignment);
});

test('removes pass after signing and on exit, and never exports it', () => {
  const assignments = lines.filter(line => /^pass=/.test(line));
  expect(assignments).toHaveLength(1);
  const assignedAt = lines.findIndex(line => /^pass=/.test(line));
  expect(lines.slice(assignedAt + 1)).toContain('unset pass');
  const trap = lines.find(line => /^trap .* EXIT$/.test(line));
  expect(trap).toMatch(/unset pass/);
  expect(lines.filter(line => /\b(export|declare\s+-\w*x\w*|typeset\s+-\w*x\w*)\b[^#]*\bpass\b/.test(line))).toEqual([]);
});
