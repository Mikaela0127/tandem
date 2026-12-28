// The reader's settings: one object in memory over two storages, which other screens write too.
// The settings table is the app's own, on real SQLite.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));
jest.mock('react-native-fs', () => ({ exists: async () => false }));
jest.mock('../main/storage/dbPath', () => ({ databasePath: name => `/db/${name}` }));
jest.mock('../main/downloads/DownloadQueue', () => ({ addToDownloadQueue: jest.fn() }));

let mockDb;
jest.mock('react-native-sqlite-storage', () => ({
  __esModule: true,
  default: { enablePromise: () => {}, openDatabase: async () => mockDb },
}));

// AsyncStorage merges the top level of an object as both phones do.
const mockStored = new Map();
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: async key => mockStored.get(key) ?? null,
  setItem: async (key, value) => void mockStored.set(key, value),
  removeItem: async key => void mockStored.delete(key),
  mergeItem: async (key, value) =>
    void mockStored.set(key, JSON.stringify({ ...JSON.parse(mockStored.get(key) ?? '{}'), ...JSON.parse(value) })),
}));

let store;
let dao;
let raw;
const row = () => ({ ...raw.prepare('SELECT * FROM settings WHERE id = 1').get() });
const json = () => JSON.parse(mockStored.get('Settings') ?? '{}');

// The app starts: nothing in memory, everything in the storages.
async function start() {
  jest.resetModules();
  store = require('../main/reader/readerSettings');
  const { SettingsDAO } = require('../main/storage/dao/SettingsDAO');
  dao = new SettingsDAO(mockDb);
  store.loadReaderSettings(dao);
  return store.loadedReaderSettings();
}

beforeEach(async () => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  mockStored.clear();
  raw = new DatabaseSync(':memory:', { enableForeignKeyConstraints: false });
  mockDb = {
    executeSql: jest.fn(async (sql, params = []) => {
      const statement = raw.prepare(sql);
      if (statement.columns().length === 0) return [{ rows: { length: 0 }, ...statement.run(...params) }];
      const rows = statement.all(...params);
      return [{ rows: { length: rows.length, item: i => ({ ...rows[i] }) } }];
    }),
    close: async () => {},
  };
  await require('../main/storage/DatabaseManager').database.open();
  mockDb.executeSql.mockClear();
});
afterEach(() => jest.restoreAllMocks());

test('a new installation reads as before', async () => {
  expect(await start()).toEqual(store.DEFAULTS);
  expect(store.DEFAULTS).toMatchObject({ face: 'system', line: 1.6, para: 1, indent: 0, letters: 0, margin: 'normal', paperLight: 'app' });
  expect(store.textSize(store.DEFAULTS)).toBe(1);
});

test('what was chosen in Preferences up to 0.1.7 still holds', async () => {
  raw.exec("UPDATE settings SET fontSize = 1.4, useCustomSize = 1, useCustomFont = 1, font = 'file:///f.ttf', fontFamily = 'F'");
  expect(await start()).toMatchObject({ size: 1.4, customSize: true, face: 'file', font: 'file:///f.ttf', fontFamily: 'F' });
  // Chosen again since: the switch of the old versions says less than the font.
  await store.patchReaderSettings({ face: 'serif' });
  expect(await start()).toMatchObject({ face: 'serif', font: 'file:///f.ttf' });
});

test('the switch for the font file counts where an earlier version has moved it since', async () => {
  await start();
  await store.patchReaderSettings({ face: 'file', font: 'file:///f.ttf' });
  raw.exec('UPDATE settings SET useCustomFont = 0');
  expect(await start()).toMatchObject({ face: 'system', font: 'file:///f.ttf' });
  await store.patchReaderSettings({ face: 'kai' });
  raw.exec('UPDATE settings SET useCustomFont = 1');
  expect(await start()).toMatchObject({ face: 'file' });
});

test('a font file switched off leaves the font from before it, also after the next start', async () => {
  await start();
  store.patchReaderSettings({ face: 'serif' });
  await store.patchReaderSettings({ fontFile: true });
  expect(store.getReaderSettings().face).toBe('file');
  expect(await start()).toMatchObject({ face: 'file' });
  store.patchReaderSettings({ fontFile: false });
  expect(store.getReaderSettings().face).toBe('serif');
  // The same after "Imported" in the reader, but not after "Reset".
  store.patchReaderSettings({ face: 'file' });
  store.patchReaderSettings({ fontFile: false });
  expect(store.getReaderSettings().face).toBe('serif');
  store.patchReaderSettings(store.TEXT_DEFAULTS);
  store.patchReaderSettings({ fontFile: true });
  await store.patchReaderSettings({ fontFile: false });
  expect(await start()).toMatchObject({ face: 'system' });
});

test('a remembered size does not count while the switch for it is off', async () => {
  raw.exec('UPDATE settings SET fontSize = 2');
  const settings = await start();
  expect(settings.size).toBe(2);
  expect(store.textSize(settings)).toBe(1);
  expect(store.textSize({ ...settings, customSize: true })).toBe(2);
});

test('the size that two fingers ask for is one that the slider has too', async () => {
  await start();
  expect([1.234, 1.25, 0.2, 9].map(store.nearestSize)).toEqual([1.2, 1.3, 0.5, 3]);
});

test('a change shows at once, and is there after the next start', async () => {
  await start();
  const changed = jest.fn();
  const stop = store.subscribeReaderSettings(changed);
  const written = store.patchReaderSettings({ line: 1.9, size: 1.3, customSize: true, paperDark: 'night' });
  expect(store.getReaderSettings()).toMatchObject({ line: 1.9, size: 1.3, paperDark: 'night' });
  expect(changed).toHaveBeenCalledTimes(1);
  store.patchReaderSettings({ line: 1.9 });
  expect(changed).toHaveBeenCalledTimes(1);
  stop();
  await written;
  expect(await start()).toMatchObject({ line: 1.9, size: 1.3, customSize: true, paperDark: 'night' });
});

test('writes only what it changes: other screens write to the same places', async () => {
  await start();
  raw.exec("UPDATE settings SET theme = 'dark', viewMode = 'small', isIncognitoMode = 1");
  mockStored.set('Settings', JSON.stringify({ time: 720, readerLine: 1.4, chapterOrder: 'oldest' }));
  await store.patchReaderSettings({ size: 0.8, para: 0.4 });
  expect(row()).toMatchObject({ theme: 'dark', viewMode: 'small', isIncognitoMode: 1, fontSize: 0.8 });
  expect(json()).toEqual({ time: 720, readerLine: 1.4, chapterOrder: 'oldest', readerPara: 0.4 });
  // And the other way round.
  await dao.updateSettings({ theme: 'light', isIncognitoMode: false });
  expect(row()).toMatchObject({ theme: 'light', isIncognitoMode: 0, viewMode: 'small', fontSize: 0.8 });
});

test('a moving slider writes one after the other, the last value at the end', async () => {
  await start();
  const sizes = [1.1, 1.2, 1.3, 1.4, 1.5, 1.6];
  await Promise.all(sizes.map(size => store.patchReaderSettings({ size })));
  expect(row().fontSize).toBe(1.6);
  expect(mockDb.executeSql.mock.calls.filter(([sql]) => sql.startsWith('UPDATE')).length).toBeLessThan(sizes.length);
});

test('a write that fails does not stop the next one', async () => {
  await start();
  const error = jest.spyOn(console, 'error').mockImplementation(() => {});
  mockDb.executeSql.mockRejectedValueOnce(new Error('locked'));
  const both = [store.patchReaderSettings({ size: 2 }), store.patchReaderSettings({ line: 2 })];
  expect(await Promise.all(both)).toEqual([false, false]);
  expect(error).toHaveBeenCalled();
  expect(await store.patchReaderSettings({ customSize: true })).toBe(true);
  expect(row()).toMatchObject({ fontSize: 1, useCustomSize: 1 });
});

test('a change made before the stored values are there wins over them', async () => {
  mockStored.set('Settings', JSON.stringify({ readerLine: 2.2, readerPara: 0 }));
  const loading = start();
  store.patchReaderSettings({ line: 1.3 });
  expect(await loading).toMatchObject({ line: 1.3, para: 0 });
  expect(json()).toMatchObject({ readerLine: 1.3, readerPara: 0 });
});

test('the font file of the old versions follows the chosen font', async () => {
  await start();
  await store.patchReaderSettings({ face: 'file', font: 'file:///f.ttf', fontFamily: 'F', size: 2, customSize: true });
  expect(row()).toMatchObject({ useCustomFont: 1, font: 'file:///f.ttf', fontFamily: 'F', useCustomSize: 1 });
  await store.patchReaderSettings(store.TEXT_DEFAULTS);
  expect(row()).toMatchObject({ useCustomFont: 0, font: 'file:///f.ttf', useCustomSize: 0 });
  expect(store.getReaderSettings()).toEqual({ ...store.DEFAULTS, font: 'file:///f.ttf', fontFamily: 'F' });
});

test('a stored value that means nothing counts as the default, a number outside the range as its end', async () => {
  raw.exec("UPDATE settings SET fontSize = 'x', font = NULL");
  const wrong = { readerFace: 'comic', readerLine: '1.6;}</style>', readerPara: null, readerMargin: 3, readerPaperLight: {}, readerSideTaps: 'no' };
  mockStored.set('Settings', JSON.stringify(wrong));
  expect(await start()).toEqual(store.DEFAULTS);
  mockStored.set('Settings', JSON.stringify({ readerLine: 9, readerPara: -1 }));
  expect(await start()).toMatchObject({ line: 2.2, para: 0 });
  await store.patchReaderSettings({ line: 1.7000000000000002, size: NaN });
  expect(store.getReaderSettings()).toMatchObject({ line: 1.7, size: 1 });
  expect(json().readerLine).toBe(1.7);
  mockStored.set('Settings', JSON.stringify({ readerFace: 'file', readerMargin: 'huge', readerPaperLight: 'pink', readerPaperDark: 'green ' }));
  expect(await start()).toEqual(store.DEFAULTS);
});

test('the first-line indent and the letter spacing: kept, checked, and gone with "Reset"', async () => {
  await start();
  await store.patchReaderSettings({ indent: 1.5, letters: 7 });
  expect(json()).toEqual({ readerIndent: 1.5, readerLetters: 7 });
  expect(await start()).toMatchObject({ indent: 1.5, letters: 7 });
  const stored = async (readerIndent, readerLetters) => {
    mockStored.set('Settings', JSON.stringify({ readerIndent, readerLetters }));
    const { indent, letters } = await start();
    return [indent, letters];
  };
  // Hundredths of an em, and only whole ones.
  expect(await stored(2.04, 4.6)).toEqual([2, 5]);
  expect(await stored(40, 40)).toEqual([4, 20]);
  expect(await stored(-1, -1)).toEqual([0, 0]);
  expect(await stored('2em;}</style>', {})).toEqual([0, 0]);
  await store.patchReaderSettings({ indent: 4, letters: 20 });
  await store.patchReaderSettings(store.TEXT_DEFAULTS);
  expect(json()).toMatchObject({ readerIndent: 0, readerLetters: 0 });
  expect(await start()).toEqual(store.DEFAULTS);
});

test('each kind of theme has a paper of its own', async () => {
  await start();
  await store.patchReaderSettings({ paperLight: 'parchment', paperDark: 'black' });
  expect(json()).toEqual({ readerPaperLight: 'parchment', readerPaperDark: 'black' });
  expect(await start()).toMatchObject({ paperLight: 'parchment', paperDark: 'black' });
});

test('who asks later gets the values as they are then', async () => {
  await start();
  await store.patchReaderSettings({ line: 2, paperDark: 'grey' });
  expect(await store.loadedReaderSettings()).toMatchObject({ line: 2, paperDark: 'grey' });
});

test('stored settings that are no object are given up, or nothing could be stored again', async () => {
  for (const broken of ['{"time":720', '[1]', 'null', '"x"', '7']) {
    mockStored.set('Settings', broken);
    expect(await start()).toEqual(store.DEFAULTS);
    await store.patchReaderSettings({ line: 2 });
    expect(json()).toEqual({ readerLine: 2 });
  }
});

test('a second onboarding keeps what the reader has set since the start', async () => {
  await start();
  const { finishOnboarding } = require('../main/storage/jsonSettings');
  mockStored.set('Settings', JSON.stringify({ finishedOnboarding: false, time: 720 }));
  await store.patchReaderSettings({ line: 2, sideTaps: false });
  expect(await finishOnboarding()).toMatchObject({ finishedOnboarding: true, time: 720, chapterOrder: 'newest' });
  expect(json()).toEqual({ finishedOnboarding: true, time: 720, readerLine: 2, readerSideTaps: false });
});

test('nothing writes a whole settings object, which would take back what another part has written', () => {
  const main = path.join(__dirname, '../main');
  const sources = fs
    .readdirSync(main, { recursive: true })
    .filter(file => /\.(js|jsx|ts|tsx)$/.test(file))
    .map(file => [file, fs.readFileSync(path.join(main, file), 'utf8')]);
  const offenders = sources.filter(([, code]) => /setItem\(\s*['"]Settings['"]|\bsaveSettings\(/.test(code));
  expect(offenders.map(([file]) => file)).toEqual([]);
});
