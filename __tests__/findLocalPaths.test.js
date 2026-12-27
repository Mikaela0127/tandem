// scripts/find-local-paths.js looks through a finished app for what names the machine it was built on.
import { Buffer } from 'buffer';
import { spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const SCRIPT = path.join(__dirname, '..', 'scripts', 'find-local-paths.js');
const HOME = '/Users/someone';
let app;
const put = (name, ...parts) => {
  const file = path.join(app, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.concat(parts.map(part => (Buffer.isBuffer(part) ? part : Buffer.from(part)))));
};
const look = (...paths) => {
  const { status, stdout } = spawnSync(process.execPath, [SCRIPT, app, ...paths], { encoding: 'utf8' });
  return { status, found: stdout.split('\n').filter(Boolean) };
};

beforeEach(() => {
  app = fs.mkdtempSync(path.join(os.tmpdir(), 'find-local-paths-'));
  put('Contents/Info.plist', '<plist/>');
  put('Contents/MacOS/Tandem', Buffer.from([0xcf, 0xfa, 0xed, 0xfe]), 'main/app.jsx /Users/runner/work');
});
afterEach(() => fs.rmSync(app, { recursive: true, force: true }));

test('an app without them passes', () => {
  expect(look(HOME)).toEqual({ status: 0, found: [] });
});

test('a path in the native code is found', () => {
  put('Contents/MacOS/Tandem', Buffer.from([0xcf, 0xfa]), `${HOME}/project/ios/App.swift`, Buffer.from([0]));
  expect(look('/Volumes/other', HOME)).toEqual({ status: 1, found: [`Contents/MacOS/Tandem holds ${HOME}`] });
});

// Hermes writes a text with a sign outside ASCII in UTF-16.
test.each([[[1, 2]], [[1]]])('and one in UTF-16 in the JavaScript, after the bytes %j', before => {
  put('Contents/Resources/main.jsbundle', Buffer.from(before), Buffer.from(`“${HOME}/x”`, 'utf16le'));
  expect(look(HOME)).toEqual({ status: 1, found: [`Contents/Resources/main.jsbundle holds ${HOME}`] });
});

test('a link that leads nowhere is passed over', () => {
  fs.symlinkSync(path.join(app, 'nowhere'), path.join(app, 'Contents', 'link'));
  expect(look(HOME)).toEqual({ status: 0, found: [] });
});

test('with nothing to look for it fails, since it would check nothing', () => {
  expect(look().status).toBe(2);
  expect(look('').status).toBe(2);
});
