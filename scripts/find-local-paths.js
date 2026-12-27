#!/usr/bin/env node
// Names the files of a finished app that hold a path of the machine it was built on, and fails
// if there is one.
//
//   node scripts/find-local-paths.js <app> <path>...
//
// Hermes keeps a text with a sign outside ASCII in UTF-16, which grep does not find.
const { Buffer } = require('buffer');
const fs = require('fs');
const path = require('path');

const [app, ...paths] = process.argv.slice(2);
if (!app || !paths.length || paths.some(p => !p)) {
  console.error('usage: find-local-paths.js <app> <path>...');
  process.exit(2);
}

const files = dir =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return files(file);
    return entry.isFile() ? [file] : [];
  });

for (const file of files(app)) {
  const bytes = fs.readFileSync(file);
  for (const p of paths) {
    // As bytes: told that it is UTF-16, `includes` looks at every other place alone.
    if (![Buffer.from(p), Buffer.from(p, 'utf16le')].some(text => bytes.includes(text))) continue;
    console.log(`${path.relative(app, file)} holds ${p}`);
    process.exitCode = 1;
  }
}
