// A work, its tags and its warnings are stored together, or not at all. The question about the author's
// wish, the lists and the filters read the tags while a work is saved again.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { phoneDb } from '../helpers/phoneDb';

jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));
jest.mock('react-native-fs', () => ({
  exists: async file => file.endsWith('library.db'),
  unlink: async () => {},
  moveFile: async () => {},
}));
jest.mock('../../main/storage/dbPath', () => ({ databasePath: name => `/db/${name}` }));

let mockDb;
jest.mock('react-native-sqlite-storage', () => ({
  __esModule: true,
  default: { enablePromise: () => {}, openDatabase: async () => mockDb },
}));

const { database } = require('../../main/storage/DatabaseManager');
const { WorkDAO } = require('../../main/storage/dao/WorkDAO');

const OLD = {
  id: '7', title: 'Old', author: 'someone', tags: ['Fandom', 'Do Not Translate', 'Tea'], warnings: ['Violence'],
};
const NEW = {
  ...OLD, title: 'New', tags: ['Tea', 'Crossover', 'Fandom', 'Do Not Translate'], warnings: ['Violence', 'Death'],
};
const OTHER = { ...OLD, id: '8', title: 'Other', tags: ['Tea', 'Fandom'] };

let folder;
let file;
let dao;
beforeEach(async () => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'save-work-'));
  file = path.join(folder, 'library.db');
  await database.close();
  mockDb = phoneDb(file);
  dao = new WorkDAO(await database.open());
});
afterEach(() => {
  mockDb.raw.close();
  fs.rmSync(folder, { recursive: true });
  jest.restoreAllMocks();
});

// Everything a save writes to, with the order of the rows.
const stored = (raw = mockDb.raw) =>
  ['works', 'tags', 'work_tags', 'warnings', 'work_warnings'].map(table =>
    raw.prepare(`SELECT rowid AS row, * FROM ${table} ORDER BY rowid`).all().map(row => ({ ...row })));

describe.each(['add', 'update'])('%s', save => {
  it('shows the old work or the new one between any two steps', async () => {
    await dao.add(OLD);
    const old = stored();
    const reader = new DatabaseSync(file, { readOnly: true });
    const seen = [];
    const prepare = mockDb.raw.prepare.bind(mockDb.raw);
    mockDb.raw.prepare = sql => {
      seen.push(stored(reader));
      return prepare(sql);
    };
    await dao[save](NEW);
    mockDb.raw.prepare = prepare;
    reader.close();
    expect(seen.length).toBeGreaterThan(5);
    const now = stored();
    expect(now).not.toEqual(old);
    for (const state of seen) expect([old, now]).toContainEqual(state);
  });

  it('keeps the old work when a step fails', async () => {
    await dao.add(OLD);
    const old = stored();
    mockDb.raw.exec("CREATE TRIGGER stop BEFORE INSERT ON work_warnings BEGIN SELECT RAISE(ABORT, 'no'); END");
    await expect(dao[save](NEW)).rejects.toThrow('no');
    expect(stored()).toEqual(old);
    mockDb.raw.exec('DROP TRIGGER stop');
    await dao[save](NEW);
    expect(await dao.get('7')).toMatchObject(NEW);
  });

  // The plugin still runs the statements after the one that found no room, each for itself.
  it('keeps the old work when the phone gets full at any step', async () => {
    await dao.add(OLD);
    const old = stored();
    let isSaved = false;
    let at = 0;
    for (; !isSaved; at++) {
      mockDb.fullAt = at;
      isSaved = await dao[save](NEW).then(() => true, () => false);
      if (!isSaved) expect([at, stored()]).toEqual([at, old]);
    }
    expect(at).toBeGreaterThan(5);
    expect(await dao.get('7')).toMatchObject(NEW);
  });
});

it('stores nothing of a new work when a step fails', async () => {
  for (let at = 0; at < 10; at++) {
    mockDb.fullAt = at;
    await expect(dao.add(OLD)).rejects.toThrow('full');
    expect([at, stored()]).toEqual([at, [[], [], [], [], []]]);
  }
  mockDb.fullAt = undefined;
  mockDb.raw.exec("CREATE TRIGGER stop BEFORE INSERT ON work_warnings BEGIN SELECT RAISE(ABORT, 'no'); END");
  await expect(dao.add(OLD)).rejects.toThrow('no');
  expect(stored()).toEqual([[], [], [], [], []]);
});

it('keeps the order of the tags, shares them between works, and keeps those that no work has any more', async () => {
  await dao.add(OLD);
  await dao.add(OTHER);
  await dao.add({ ...NEW, tags: ['Tea', 'Crossover', 'Tea', 'Fandom'], warnings: [] });
  expect(await dao.get('7')).toMatchObject({ title: 'New', tags: ['Tea', 'Crossover', 'Fandom'], warnings: [] });
  expect(await dao.get('8')).toMatchObject(OTHER);
  const [, tags, , warnings] = stored();
  expect(tags.map(({ id, name }) => [id, name])).toEqual([
    [1, 'Fandom'], [2, 'Do Not Translate'], [3, 'Tea'], [4, 'Crossover'],
  ]);
  expect(warnings.map(({ name }) => name)).toEqual(['Violence']);
  // Without lists it has none.
  await dao.add({ id: '7', title: 'Bare', author: 'someone' });
  expect(await dao.get('7')).toMatchObject({ title: 'Bare', tags: [], warnings: [] });
});
