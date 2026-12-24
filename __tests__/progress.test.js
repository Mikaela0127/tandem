import { from6to7 } from '../main/storage/dbMigration';
import { ProgressDAO, normalizeAnchor, onProgressSaved } from '../main/storage/dao/ProgressDAO';

function fakeDb(columns, rows = []) {
  const executed = [];
  return {
    executed,
    async executeSql(sql, params) {
      executed.push([sql, params]);
      if (sql.startsWith('PRAGMA table_info')) {
        const items = columns.map(name => ({ name }));
        return [{ rows: { length: items.length, item: i => items[i] } }];
      }
      if (sql.startsWith('SELECT')) {
        return [{ rows: { length: rows.length, item: i => rows[i] } }];
      }
      return [{ rows: { length: 0, item: () => undefined } }];
    },
  };
}

beforeAll(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

describe('from6to7', () => {
  test('adds both anchor columns when missing', async () => {
    const db = fakeDb(['workId', 'chapterID', 'progress']);
    await from6to7(db);
    const alters = db.executed.map(([sql]) => sql).filter(sql => sql.startsWith('ALTER'));
    expect(alters).toEqual([
      'ALTER TABLE progress_entries ADD COLUMN anchor_seg INTEGER;',
      'ALTER TABLE progress_entries ADD COLUMN anchor_offset REAL;',
    ]);
  });

  test('is idempotent when the columns exist (fresh install schema)', async () => {
    const db = fakeDb(['workId', 'chapterID', 'progress', 'anchor_seg', 'anchor_offset']);
    await from6to7(db);
    expect(db.executed.filter(([sql]) => sql.startsWith('ALTER'))).toEqual([]);
  });

  test('adds only the missing column after a partial run', async () => {
    const db = fakeDb(['workId', 'chapterID', 'progress', 'anchor_seg']);
    await from6to7(db);
    expect(db.executed.filter(([sql]) => sql.startsWith('ALTER')).map(([sql]) => sql)).toEqual([
      'ALTER TABLE progress_entries ADD COLUMN anchor_offset REAL;',
    ]);
  });
});

describe('normalizeAnchor', () => {
  test('accepts valid anchors and clamps the offset', () => {
    expect(normalizeAnchor({ seg: 3, offset: 0.25 })).toEqual({ seg: 3, offset: 0.25 });
    expect(normalizeAnchor({ seg: 0, offset: 1.7 })).toEqual({ seg: 0, offset: 1.7 }); // in the translation
    expect(normalizeAnchor({ seg: 0, offset: 2.4 })).toEqual({ seg: 0, offset: 2 });
  });

  test('rejects missing or malformed anchors', () => {
    expect(normalizeAnchor(null)).toBeNull();
    expect(normalizeAnchor({ seg: null, offset: null })).toBeNull();
    expect(normalizeAnchor({ seg: -1, offset: 0 })).toBeNull();
    expect(normalizeAnchor({ seg: 1.5, offset: 0 })).toBeNull();
    expect(normalizeAnchor({ seg: 2, offset: NaN })).toBeNull();
  });
});

describe('ProgressDAO', () => {
  test('set writes the anchor, or NULLs when none is given', async () => {
    const db = fakeDb([]);
    const dao = new ProgressDAO(db);
    await dao.set('w1', 7, 0.5, { seg: 4, offset: 0.3 });
    await dao.set('w1', 7, 0.6);
    expect(db.executed[0][1]).toEqual(['w1', 7, 0.5, 4, 0.3]);
    expect(db.executed[1][1]).toEqual(['w1', 7, 0.6, null, null]);
  });

  test('getPosition returns the anchor or null for old rows', async () => {
    const withAnchor = new ProgressDAO(fakeDb([], [{ progress: 0.4, anchor_seg: 12, anchor_offset: 0.5 }]));
    expect(await withAnchor.getPosition('w1', 7)).toEqual({ progress: 0.4, anchor: { seg: 12, offset: 0.5 } });
    const oldRow = new ProgressDAO(fakeDb([], [{ progress: 0.4, anchor_seg: null, anchor_offset: null }]));
    expect(await oldRow.getPosition('w1', 7)).toEqual({ progress: 0.4, anchor: null });
    const none = new ProgressDAO(fakeDb([], []));
    expect(await none.getPosition('w1', 7)).toEqual({ progress: 0, anchor: null });
  });
});

describe('onProgressSaved', () => {
  test('tells of each save once it is stored, until removed', async () => {
    const db = fakeDb([]);
    const seen = [];
    const remove = onProgressSaved(save => seen.push([save, db.executed.length]));
    await new ProgressDAO(db).set('5', 12, 1.2);
    expect(seen).toEqual([[{ workId: '5', chapterID: 12, progress: 1 }, 1]]);
    remove();
    await new ProgressDAO(db).set('5', 12, 0.5);
    expect(seen).toHaveLength(1);
  });

  test('stays silent when the save fails', async () => {
    const listener = jest.fn();
    const remove = onProgressSaved(listener);
    const db = { executeSql: () => Promise.reject(new Error('disk full')) };
    await expect(new ProgressDAO(db).set('5', 12, 0.5)).rejects.toThrow('disk full');
    expect(listener).not.toHaveBeenCalled();
    remove();
  });
});

describe('readingIn', () => {
  const row = (workId, id, progress) => ({ workId, id, progress });

  test('says where to go on in each work', async () => {
    const db = fakeDb([], [row('1', 11, 1), row('1', 12, 0.4), row('1', 13, 0), row('2', 21, 0.99)]);
    const readings = await new ProgressDAO(db).readingIn(['1', 2, '3']);
    expect([...readings.keys()]).toEqual(['1', '2']);
    expect(readings.get('1')).toMatchObject({ index: 1, progress: 0.4, total: 3, finished: false });
    expect(readings.get('2')).toMatchObject({ index: 0, total: 1, finished: true });
    const [sql, params] = db.executed[0];
    expect(sql).toContain('IN (?, ?, ?)');
    expect(params).toEqual(['1', '2', '3']);
  });

  test('asks nothing for no works', async () => {
    const db = fakeDb([]);
    expect((await new ProgressDAO(db).readingIn([])).size).toBe(0);
    expect(db.executed).toEqual([]);
  });
});
