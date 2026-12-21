import { nodeDb } from './helpers/nodeDb';
import { GlossaryStore, GlossaryError } from '../../main/translation/glossary/store';
import { from7to8 } from '../../main/storage/dbMigration';

beforeAll(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

async function freshStore() {
  const db = nodeDb();
  await from7to8(db);
  let t = 1000;
  return { db, store: new GlossaryStore(db, () => ++t) };
}

describe('from7to8', () => {
  it('creates the tables and can run twice', async () => {
    const db = nodeDb();
    await from7to8(db);
    await from7to8(db);
    const [r] = await db.executeSql(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'glossary%' ORDER BY name",
    );
    const names = [];
    for (let i = 0; i < r.rows.length; i++) names.push(r.rows.item(i).name);
    expect(names).toEqual(['glossary', 'glossary_entry', 'glossary_meta', 'glossary_stats']);
    const store = new GlossaryStore(db);
    expect(await store.rev()).toBe(0);
  });
});

describe('GlossaryStore', () => {
  it('creates a glossary with entries and bumps the revision', async () => {
    const { store } = await freshStore();
    const id = await store.createGlossary({ name: ' HP ', scope: 'fandom', scopeKey: 'Harry Potter' }, [
      { source: ' Harry ', target: ' 哈利 ', kind: 'name', caseSensitive: true },
      { source: 'EDGE', target: '', kind: 'keep', caseSensitive: true },
    ]);
    const g = await store.getGlossary(id);
    expect(g).toMatchObject({ name: 'HP', scope: 'fandom', scopeKey: 'Harry Potter', enabled: true });
    const entries = await store.listEntries(id);
    expect(entries.map(e => [e.source, e.target, e.kind])).toEqual([
      ['EDGE', 'EDGE', 'keep'],
      ['Harry', '哈利', 'name'],
    ]);
    expect(await store.rev()).toBe(1);
  });

  it('refuses entries and glossaries that are incomplete', async () => {
    const { store } = await freshStore();
    await expect(store.createGlossary({ name: '', scope: 'global' })).rejects.toBeInstanceOf(GlossaryError);
    await expect(store.createGlossary({ name: 'x', scope: 'work' })).rejects.toBeInstanceOf(GlossaryError);
    const id = await store.createGlossary({ name: 'x', scope: 'global' });
    await expect(
      store.addEntry(id, { source: 'Ron', target: ' ', kind: 'name', caseSensitive: true }),
    ).rejects.toBeInstanceOf(GlossaryError);
    expect(await store.listEntries(id)).toEqual([]);
  });

  it('writes nothing when one entry of a batch is invalid', async () => {
    const { store } = await freshStore();
    await expect(
      store.createGlossary({ name: 'x', scope: 'global' }, [
        { source: 'Ron', target: '罗恩', kind: 'name', caseSensitive: true },
        { source: '', target: 'x', kind: 'name', caseSensitive: true },
      ]),
    ).rejects.toBeInstanceOf(GlossaryError);
    expect(await store.listGlossaries()).toEqual([]);
    expect(await store.rev()).toBe(0);
  });

  it('edits, replaces and deletes, bumping the revision each time', async () => {
    const { db, store } = await freshStore();
    const id = await store.createGlossary({ name: 'x', scope: 'global' });
    await store.addEntry(id, { source: 'Ron', target: '罗恩', kind: 'name', caseSensitive: true });
    const [entry] = await store.listEntries(id);
    await store.updateEntry(entry.id, { source: 'Ron', target: '荣恩', kind: 'name', caseSensitive: true });
    expect((await store.listEntries(id))[0].target).toBe('荣恩');
    await store.replaceEntries(
      id,
      [{ source: 'Hermione', target: '赫敏', kind: 'name', caseSensitive: true }],
      { version: '1.0.2' },
    );
    expect((await store.listEntries(id)).map(e => e.source)).toEqual(['Hermione']);
    expect((await store.getGlossary(id))!.version).toBe('1.0.2');
    await store.updateGlossary(id, { enabled: false });
    expect((await store.getGlossary(id))!.enabled).toBe(false);
    await store.deleteGlossary(id);
    expect(await store.getGlossary(id)).toBeNull();
    const [left] = await db.executeSql('SELECT COUNT(*) AS n FROM glossary_entry');
    expect(left.rows.item(0).n).toBe(0);
    expect(await store.rev()).toBe(6); // six changes
  });

  it('writes no entries for a glossary that has been deleted', async () => {
    const { db, store } = await freshStore();
    const id = await store.createGlossary({ name: 'x', scope: 'global' });
    await store.deleteGlossary(id);
    await store.addEntry(id, { source: 'Ron', target: '罗恩', kind: 'name', caseSensitive: true });
    const [r] = await db.executeSql('SELECT COUNT(*) AS n FROM glossary_entry');
    expect(r.rows.item(0).n).toBe(0);
  });

  it('keeps stored values for keys left undefined in a patch, and nulls an empty URL', async () => {
    const { store } = await freshStore();
    const id = await store.createGlossary({
      name: 'imported', scope: 'global', sourceUrl: 'https://example.org/g.txt', enabled: false,
    });
    await store.updateGlossary(id, { name: 'renamed', sourceUrl: undefined, enabled: undefined });
    expect(await store.getGlossary(id)).toMatchObject({
      name: 'renamed', sourceUrl: 'https://example.org/g.txt', enabled: false,
    });
    const own = await store.createGlossary({ name: 'own', scope: 'global', sourceUrl: '  ' });
    expect((await store.getGlossary(own))!.sourceUrl).toBeNull();
  });

  it('adds up name checks per glossary without changing the revision', async () => {
    const { store } = await freshStore();
    const a = await store.createGlossary({ name: 'a', scope: 'global' });
    const b = await store.createGlossary({ name: 'b', scope: 'global' });
    await store.deleteGlossary(b);
    const rev = await store.rev();
    await store.recordChecks(new Map([[a, { checked: 3, missed: 1 }], [b, { checked: 5, missed: 5 }]]));
    await store.recordChecks(new Map([[a, { checked: 2, missed: 0 }]]));
    expect(await store.stats()).toEqual(new Map([[a, { checked: 5, missed: 1 }]]));
    expect(await store.rev()).toBe(rev);
    await store.replaceEntries(a, []);
    expect(await store.stats()).toEqual(new Map());
  });

  it('loads the entries that apply to a work, in priority order', async () => {
    const { store } = await freshStore();
    await store.createGlossary({ name: 'global', scope: 'global' }, [
      { source: 'Harry', target: 'H-global', kind: 'name', caseSensitive: true },
      { source: 'Snape', target: '斯内普', kind: 'name', caseSensitive: true },
    ]);
    await store.createGlossary({ name: 'work', scope: 'work', scopeKey: '42' }, [
      { source: 'Harry', target: 'H-work', kind: 'name', caseSensitive: true },
    ]);
    await store.createGlossary({ name: 'other', scope: 'work', scopeKey: '43' }, [
      { source: 'Ron', target: 'R', kind: 'name', caseSensitive: true },
    ]);
    const off = await store.createGlossary({ name: 'off', scope: 'global', enabled: false }, [
      { source: 'Draco', target: 'D', kind: 'name', caseSensitive: true },
    ]);
    const { entries, rev } = await store.loadForWork({ workId: '42', fandoms: [] });
    expect(entries.map(e => `${e.source}=${e.target}`)).toEqual(['Harry=H-work', 'Snape=斯内普']);
    expect(rev).toBe(4);
    expect(off).toBeGreaterThan(0);
  });
});

describe('cleanEntry', () => {
  const { cleanEntry } = require('../../main/translation/glossary/store');

  it('turns line breaks inside a term into one space, so the entry stays one line', () => {
    const e = cleanEntry({ source: ' Tony\r\n  Stark ', target: '托尼\n斯塔克', kind: 'name' });
    expect(e.source).toBe('Tony Stark');
    expect(e.target).toBe('托尼 斯塔克');
  });

  it('keeps a keep entry equal to its cleaned source', () => {
    const e = cleanEntry({ source: 'Avengers\nTower', target: '', kind: 'keep' });
    expect(e.target).toBe('Avengers Tower');
  });
});
