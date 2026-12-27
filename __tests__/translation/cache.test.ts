// Translation cache (design section 9) against a real SQLite: Node's built-in
// node:sqlite behind the same promise interface react-native-sqlite-storage offers.
import type { DatabaseSync } from 'node:sqlite';
import { nodeDb } from './helpers/nodeDb';
import {
  CACHE_SCHEMA_VERSION,
  CacheError,
  _resetCacheForTests,
  chapterKey,
  deleteAllTranslations,
  deleteChapter,
  deleteWork,
  lookupChapter,
  migrateCache,
  normaliseSource,
  openCache,
  providerIdFor,
  recentOutputRatios,
  recordUsage,
  segmentHash,
  storageByWork,
  tagStorage,
  toIntId,
  translatedChapters,
  usageTotals,
  writeTranslations,
  type SqlDb,
} from '../../main/translation/cache';

async function freshDb() {
  const db = nodeDb();
  await migrateCache(db);
  return db;
}

const KEY = chapterKey('123456', '7890', 'zh-Hant');
const META = { providerId: 'deepseek', model: 'deepseek-flash', promptVersion: 1, now: 1_766_000_000_000 };
const h = (text: string) => segmentHash(text);

function count(db: { raw: DatabaseSync }, table: string): number {
  return Number((db.raw.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as any).n);
}

describe('schema', () => {
  test('creates the tables and sets user_version; running again changes nothing', async () => {
    const db = nodeDb();
    await migrateCache(db);
    const tables = db.raw
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all()
      .map((r: any) => r.name);
    expect(tables).toEqual(['result_translation', 'tag_translation', 'translation_job', 'translation_segment', 'translation_usage']);
    expect((db.raw.prepare('PRAGMA user_version').get() as any).user_version).toBe(CACHE_SCHEMA_VERSION);
    await writeTranslations(db, KEY, [{ segIndex: 0, hash: h('Hello.'), translation: '你好。' }], META);
    await migrateCache(db);
    expect(count(db, 'translation_segment')).toBe(1);
  });

  test('a version 1 file gains the job and tag tables and keeps its rows', async () => {
    const db = nodeDb();
    await migrateCache(db);
    await writeTranslations(db, KEY, [{ segIndex: 0, hash: h('Hello.'), translation: '你好。' }], META);
    db.raw.exec('DROP TABLE translation_job; DROP TABLE tag_translation; PRAGMA user_version = 1');
    await migrateCache(db);
    expect(count(db, 'translation_segment')).toBe(1);
    expect(count(db, 'translation_job')).toBe(0);
    expect(count(db, 'tag_translation')).toBe(0);
    expect((db.raw.prepare('PRAGMA user_version').get() as any).user_version).toBe(CACHE_SCHEMA_VERSION);
  });

  test('a version 3 file gains the search-result table and keeps its tags', async () => {
    const db = nodeDb();
    await migrateCache(db);
    db.raw.exec("INSERT INTO tag_translation (tag, target_lang, translation, source, created_at) VALUES ('Angst', 'zh-Hant', '虐', 'provider', 1)");
    db.raw.exec('DROP TABLE result_translation; PRAGMA user_version = 3');
    await migrateCache(db);
    expect((db.raw.prepare('PRAGMA user_version').get() as any).user_version).toBe(CACHE_SCHEMA_VERSION);
    expect((db.raw.prepare('SELECT COUNT(*) AS n FROM tag_translation').get() as any).n).toBe(1);
    expect((db.raw.prepare('SELECT COUNT(*) AS n FROM result_translation').get() as any).n).toBe(0);
  });

  test('a version 2 file gains the tag table and keeps its rows', async () => {
    const db = nodeDb();
    await migrateCache(db);
    await writeTranslations(db, KEY, [{ segIndex: 0, hash: h('Hello.'), translation: '你好。' }], META);
    await recordUsage(db, { providerId: 'deepseek', model: 'deepseek-flash', sourceChars: 6, now: META.now });
    db.raw
      .prepare(
        `INSERT INTO translation_job (work_id, target_lang, provider_id, model, chapters, state, created_at, updated_at)
         VALUES (1, 'zh-Hant', 'deepseek', 'deepseek-flash', '[]', 'paused', 1, 1)`,
      )
      .run();
    db.raw.exec('DROP TABLE tag_translation; PRAGMA user_version = 2');
    await migrateCache(db);
    expect(count(db, 'translation_segment')).toBe(1);
    expect(count(db, 'translation_usage')).toBe(1);
    expect(count(db, 'translation_job')).toBe(1);
    expect(count(db, 'tag_translation')).toBe(0);
    expect((db.raw.prepare('PRAGMA user_version').get() as any).user_version).toBe(CACHE_SCHEMA_VERSION);
    const columns = db.raw
      .prepare("PRAGMA table_info('tag_translation')")
      .all()
      .map((c: any) => [c.name, c.type, c.notnull, c.pk]);
    expect(columns).toEqual([
      ['tag', 'TEXT', 1, 1],
      ['target_lang', 'TEXT', 1, 2],
      ['translation', 'TEXT', 1, 0],
      ['source', 'TEXT', 1, 0],
      ['provider_id', 'TEXT', 0, 0],
      ['model', 'TEXT', 0, 0],
      ['glossary_key', 'TEXT', 0, 0],
      ['created_at', 'INTEGER', 1, 0],
    ]);
  });

  test('a file from a newer app version is left alone', async () => {
    const db = nodeDb();
    db.raw.exec('PRAGMA user_version = 9');
    await migrateCache(db);
    const tables = db.raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all();
    expect(tables).toEqual([]);
  });

  test('has no foreign keys, so nothing in library.db can cascade into it', async () => {
    const db = await freshDb();
    expect(db.raw.prepare("PRAGMA foreign_key_list('translation_segment')").all()).toEqual([]);
    expect(db.raw.prepare("PRAGMA foreign_key_list('translation_usage')").all()).toEqual([]);
    expect(db.raw.prepare("PRAGMA foreign_key_list('tag_translation')").all()).toEqual([]);
  });

  test('openCache opens and migrates once, and retries after a failed open', async () => {
    _resetCacheForTests();
    const open = jest
      .fn<Promise<SqlDb>, []>()
      .mockRejectedValueOnce(new Error('disk'))
      .mockImplementation(async () => nodeDb());
    await expect(openCache(open)).rejects.toThrow('disk');
    const a = await openCache(open);
    const b = await openCache(open);
    expect(a).toBe(b);
    expect(open).toHaveBeenCalledTimes(2);
    const [res] = await a.executeSql('PRAGMA user_version');
    expect(res.rows.item(0).user_version).toBe(CACHE_SCHEMA_VERSION);
    _resetCacheForTests();
  });
});

describe('ids', () => {
  test('string and number ids become integers; one-shots keep their negative id', () => {
    expect(toIntId('123')).toBe(123);
    expect(toIntId(' 45 ')).toBe(45);
    expect(toIntId(-123)).toBe(-123);
    expect(toIntId('-123')).toBe(-123);
    expect(chapterKey(1, '-1', 'zh-Hans')).toEqual({ workId: 1, chapterId: -1, target: 'zh-Hans' });
  });

  test('anything else is refused', () => {
    for (const bad of ['12a', '', '1.5', 1.5, NaN, Infinity, 2 ** 60, null, undefined, {}, '0x10']) {
      expect(() => toIntId(bad)).toThrow(CacheError);
    }
    expect(() => chapterKey(1, 2, 'en' as any)).toThrow('Invalid target');
  });

  test('provider id is the preset, or custom:<config id>', () => {
    expect(providerIdFor({ id: 'groq-abc', presetId: 'groq' })).toBe('groq');
    expect(providerIdFor({ id: 'custom-x1', presetId: 'custom' })).toBe('custom:custom-x1');
  });
});

describe('source hash', () => {
  test('ignores Unicode form, spacing and line endings, but not line breaks', () => {
    expect(h('Café at  noon.')).toBe(h('Café at noon.'));
    expect(h('  a  b \t c  ')).toBe(h('a b c'));
    expect(h('one\r\ntwo')).toBe(h('one \n  two'));
    expect(h('one\ntwo')).not.toBe(h('one two'));
    expect(normaliseSource(' x \r\n  y  z ')).toBe('x\ny z');
  });

  test('differs for different text, markers included', () => {
    expect(h('She <i1>did</i1> look.')).not.toBe(h('She did look.'));
    expect(h('a')).not.toBe(h('b'));
  });

  test('values are pinned: base-36 cyrb53, dash, base-36 length', () => {
    // A change to the hash would orphan every cached row, so these must never change.
    // cyrb53('a') = 7929297801672961 is the reference value published with cyrb53.
    expect(h('a')).toBe(`${(7929297801672961).toString(36)}-1`);
    expect(h('Hello.')).toBe('dcv0zo73c3-6');
    expect(h('She <i1>did not</i1> look back.')).toBe('195azijd7fl-v');
    expect(h(' 一行 \r\n兩行')).toBe('1qxateliwyi-5');
    expect(h('')).toMatch(/^[0-9a-z]+-0$/);
  });
});

describe('segments', () => {
  test('write then look up a chapter, by hash', async () => {
    const db = await freshDb();
    await writeTranslations(
      db,
      KEY,
      [
        { segIndex: 0, hash: h('Hello.'), translation: '你好。' },
        { segIndex: 1, hash: h('She <i1>ran</i1>.'), translation: '她<i1>跑了</i1>。' },
      ],
      { ...META, glossaryRev: 'g1' },
    );
    const map = await lookupChapter(db, KEY);
    expect([...map.keys()]).toEqual([h('Hello.'), h('She <i1>ran</i1>.')]);
    expect(map.get(h('Hello.'))).toEqual({
      segIndex: 0,
      hash: h('Hello.'),
      translation: '你好。',
      providerId: 'deepseek',
      model: 'deepseek-flash',
      promptVersion: 1,
      glossaryRev: 'g1',
      createdAt: META.now,
    });
  });

  test('lookups are separate per chapter, work and target language', async () => {
    const db = await freshDb();
    await writeTranslations(db, KEY, [{ segIndex: 0, hash: h('Hello.'), translation: '你好。' }], META);
    expect((await lookupChapter(db, chapterKey('123456', '7890', 'zh-Hans'))).size).toBe(0);
    expect((await lookupChapter(db, chapterKey('123456', '7891', 'zh-Hant'))).size).toBe(0);
    expect((await lookupChapter(db, chapterKey('123457', '7890', 'zh-Hant'))).size).toBe(0);
    expect((await lookupChapter(db, chapterKey(123456, 7890, 'zh-Hant'))).size).toBe(1);
  });

  test('the only chapter of a work is found under both of its ids, with the later translation', async () => {
    const db = await freshDb();
    const [only, named] = [chapterKey(7, -7, 'zh-Hant'), chapterKey(7, 71, 'zh-Hant')];
    await writeTranslations(db, only, [
      { segIndex: 0, hash: h('Tea.'), translation: '後來的茶。' },
      { segIndex: 1, hash: h('Cup.'), translation: '杯。' },
    ], { ...META, now: META.now + 1 });
    await writeTranslations(db, named, [{ segIndex: 0, hash: h('Tea.'), translation: '先前的茶。' }], META);
    for (const key of [only, named]) {
      expect(Array.from((await lookupChapter(db, key)).values(), s => s.translation).sort()).toEqual(['後來的茶。', '杯。'].sort());
    }
    expect((await lookupChapter(db, chapterKey(7, -7, 'zh-Hans'))).size).toBe(0);
    expect((await lookupChapter(db, chapterKey(8, -8, 'zh-Hant'))).size).toBe(0);
  });

  test('an edited paragraph misses; a moved one keeps its translation', async () => {
    const db = await freshDb();
    await writeTranslations(
      db,
      KEY,
      [
        { segIndex: 0, hash: h('First.'), translation: '第一。' },
        { segIndex: 1, hash: h('Second.'), translation: '第二。' },
      ],
      META,
    );
    const map = await lookupChapter(db, KEY);
    // The author inserted a paragraph and edited "First.".
    expect(map.get(h('First, edited.'))).toBeUndefined();
    expect(map.get(h('Second.'))?.translation).toBe('第二。');
  });

  test('a retranslation overwrites the row, with the new provider and index', async () => {
    const db = await freshDb();
    await writeTranslations(db, KEY, [{ segIndex: 3, hash: h('Hello.'), translation: '你好。' }], META);
    await writeTranslations(
      db,
      KEY,
      [{ segIndex: 4, hash: h('Hello.'), translation: '哈囉。' }],
      { providerId: 'custom:custom-x1', model: 'm2', promptVersion: 2, now: META.now + 1 },
    );
    expect(count(db, 'translation_segment')).toBe(1);
    expect((await lookupChapter(db, KEY)).get(h('Hello.'))).toMatchObject({
      segIndex: 4,
      translation: '哈囉。',
      providerId: 'custom:custom-x1',
      model: 'm2',
      promptVersion: 2,
      glossaryRev: null,
    });
  });

  test('text with quotes and SQL is stored verbatim', async () => {
    const db = await freshDb();
    const nasty = `「他說'); DROP TABLE translation_segment; --」\n第二行`;
    await writeTranslations(db, KEY, [{ segIndex: 0, hash: h('x'), translation: nasty }], META);
    expect((await lookupChapter(db, KEY)).get(h('x'))?.translation).toBe(nasty);
  });

  test('a bad row refuses the whole write, before anything is stored', async () => {
    const db = await freshDb();
    const good = { segIndex: 0, hash: h('a'), translation: '甲' };
    const cases: [any, string][] = [
      [{ segIndex: 1, hash: h('b'), translation: '  ' }, 'Empty translation'],
      [{ segIndex: -1, hash: h('b'), translation: '乙' }, 'Invalid segment index'],
      [{ segIndex: 1.5, hash: h('b'), translation: '乙' }, 'Invalid segment index'],
      [{ segIndex: 1, hash: "x' OR 1=1", translation: '乙' }, 'Invalid segment hash'],
    ];
    for (const [bad, message] of cases) {
      await expect(writeTranslations(db, KEY, [good, bad], META)).rejects.toThrow(message);
    }
    await expect(writeTranslations(db, KEY, [good], { ...META, model: '' })).rejects.toThrow(CacheError);
    await expect(writeTranslations(db, KEY, [good], { ...META, now: Number.NaN })).rejects.toThrow(CacheError);
    expect(count(db, 'translation_segment')).toBe(0);
  });

  test('a database error mid-batch leaves nothing half-written', async () => {
    const db = await freshDb();
    db.raw.exec(`CREATE TRIGGER fail BEFORE INSERT ON translation_segment
                 WHEN NEW.seg_index = 2 BEGIN SELECT RAISE(ABORT, 'boom'); END`);
    const rows = [0, 1, 2].map(i => ({ segIndex: i, hash: h(`p${i}`), translation: `段${i}` }));
    await expect(writeTranslations(db, KEY, rows, META)).rejects.toThrow('boom');
    expect(count(db, 'translation_segment')).toBe(0);
  });

  test('delete a chapter (one language), a work (both), or all translations', async () => {
    const db = await freshDb();
    const hans = chapterKey('123456', '7890', 'zh-Hans');
    const other = chapterKey('123456', '7891', 'zh-Hant');
    const otherWork = chapterKey('999', '1', 'zh-Hant');
    for (const k of [KEY, hans, other, otherWork]) {
      await writeTranslations(db, k, [{ segIndex: 0, hash: h('a'), translation: '甲' }], META);
    }
    await recordUsage(db, { providerId: 'deepseek', model: 'm', sourceChars: 10, now: META.now });

    await deleteChapter(db, KEY);
    expect((await lookupChapter(db, KEY)).size).toBe(0);
    expect((await lookupChapter(db, hans)).size).toBe(1);

    await deleteWork(db, '123456');
    expect(count(db, 'translation_segment')).toBe(1);

    db.raw
      .prepare(
        `INSERT INTO tag_translation (tag, target_lang, translation, source, provider_id, model, created_at)
         VALUES ('Fluff', 'zh-Hant', '甜文', 'provider', 'deepseek', 'deepseek-flash', 1)`,
      )
      .run();
    await deleteAllTranslations(db);
    expect(count(db, 'translation_segment')).toBe(0);
    expect(count(db, 'tag_translation')).toBe(0);
    expect(count(db, 'translation_usage')).toBe(1);
  });

  test('storage per work counts UTF-8 bytes, largest first', async () => {
    const db = await freshDb();
    await writeTranslations(db, chapterKey(1, 1, 'zh-Hant'), [{ segIndex: 0, hash: h('a'), translation: '甲乙' }], META);
    await writeTranslations(
      db,
      chapterKey(2, 5, 'zh-Hans'),
      [
        { segIndex: 0, hash: h('a'), translation: '甲乙丙' },
        { segIndex: 1, hash: h('b'), translation: 'ok' },
      ],
      META,
    );
    expect(await storageByWork(db)).toEqual([
      { workId: 2, segments: 2, bytes: 11 },
      { workId: 1, segments: 1, bytes: 6 },
    ]);
  });

  test('tag storage counts rows and UTF-8 bytes of both targets', async () => {
    const db = await freshDb();
    expect(await tagStorage(db)).toEqual({ tags: 0, bytes: 0 });
    const insert = db.raw.prepare(
      `INSERT INTO tag_translation (tag, target_lang, translation, source, provider_id, model, created_at)
       VALUES (?, ?, ?, 'provider', 'deepseek', 'deepseek-flash', 1)`,
    );
    insert.run('Fluff', 'zh-Hans', '甜文');
    insert.run('Fluff', 'zh-Hant', '甜文');
    insert.run('AU', 'zh-Hans', 'AU');
    expect(await tagStorage(db)).toEqual({ tags: 3, bytes: 14 });
    // Translations of works are counted apart.
    await writeTranslations(db, chapterKey(1, 1, 'zh-Hant'), [{ segIndex: 0, hash: h('a'), translation: '甲乙' }], META);
    expect(await tagStorage(db)).toEqual({ tags: 3, bytes: 14 });
  });
});

describe('usage', () => {
  test('rows are totalled per provider and model within a time range', async () => {
    const db = await freshDb();
    const t0 = 1_766_000_000_000;
    await recordUsage(db, {
      providerId: 'deepseek',
      model: 'flash',
      workId: '123',
      chapterId: -123,
      sourceChars: 2500,
      usage: { inputTokens: 900, cachedInputTokens: 400, outputTokens: 1200 },
      now: t0,
    });
    await recordUsage(db, {
      providerId: 'deepseek',
      model: 'flash',
      sourceChars: 1000,
      usage: { inputTokens: 300, outputTokens: 500 },
      now: t0 + 10,
    });
    await recordUsage(db, { providerId: 'deepl', model: 'default', sourceChars: 800, usage: { billedChars: 800 }, now: t0 + 20 });
    await recordUsage(db, { providerId: 'deepseek', model: 'flash', sourceChars: 50, now: t0 - 1 });
    expect((await usageTotals(db, { since: t0, workId: 123 })).map(u => [u.calls, u.sourceChars])).toEqual([[1, 2500]]);

    expect(await usageTotals(db, { since: t0 })).toEqual([
      {
        providerId: 'deepl',
        model: 'default',
        calls: 1,
        sourceChars: 800,
        inputTokens: 0,
        cachedInputTokens: 0,
        cacheWriteTokens: 0,
        outputTokens: 0,
        billedChars: 800,
      },
      {
        providerId: 'deepseek',
        model: 'flash',
        calls: 2,
        sourceChars: 3500,
        inputTokens: 1200,
        cachedInputTokens: 400,
        cacheWriteTokens: 0,
        outputTokens: 1700,
        billedChars: 0,
      },
    ]);
    expect(await usageTotals(db, { since: t0, until: t0 + 10, providerId: 'deepseek' })).toMatchObject([
      { calls: 1, sourceChars: 2500 },
    ]);
    expect(await usageTotals(db, { since: t0 + 100 })).toEqual([]);
    const row = db.raw.prepare('SELECT work_id, chapter_id FROM translation_usage ORDER BY id LIMIT 1').get() as any;
    expect([row.work_id, row.chapter_id]).toEqual([123, -123]);
  });

  test('missing or invalid token counts are stored as unknown; bad records are refused', async () => {
    const db = await freshDb();
    await recordUsage(db, {
      providerId: 'x',
      model: 'm',
      sourceChars: 10,
      usage: { inputTokens: -5, outputTokens: Number.NaN, cachedInputTokens: 2.6 },
      now: 1,
    });
    const row = db.raw.prepare('SELECT * FROM translation_usage').get() as any;
    expect([row.input_tokens, row.output_tokens, row.cached_input_tokens]).toEqual([null, null, 3]);
    await expect(recordUsage(db, { providerId: '', model: 'm', sourceChars: 1, now: 1 })).rejects.toThrow(CacheError);
    await expect(recordUsage(db, { providerId: 'x', model: 'm', sourceChars: -1, now: 1 })).rejects.toThrow(CacheError);
    await expect(recordUsage(db, { providerId: 'x', model: 'm', sourceChars: 1, now: 1.5 })).rejects.toThrow(CacheError);
    await expect(
      recordUsage(db, { providerId: 'x', model: 'm', sourceChars: 1, workId: 'abc', now: 1 }),
    ).rejects.toThrow(CacheError);
  });

  test('recent output ratios: newest first, only calls that reported some output tokens', async () => {
    const db = await freshDb();
    for (let i = 0; i < 5; i++) {
      await recordUsage(db, {
        providerId: 'p',
        model: 'm',
        sourceChars: 1000 + i,
        // A call without usage, and one that reported zero output tokens, are skipped.
        usage: i === 2 ? {} : i === 1 ? { outputTokens: 0 } : { outputTokens: 600 + i },
        now: 100 + i,
      });
    }
    await recordUsage(db, { providerId: 'p', model: 'other', sourceChars: 5, usage: { outputTokens: 5 }, now: 200 });
    expect(await recentOutputRatios(db, 'p', 'm', 3)).toEqual([
      { sourceChars: 1004, outputTokens: 604 },
      { sourceChars: 1003, outputTokens: 603 },
      { sourceChars: 1000, outputTokens: 600 },
    ]);
  });
});

describe('translatedChapters', () => {
  test('lists the chapters with any translation into the target', async () => {
    const db = await freshDb();
    await writeTranslations(db, KEY, [{ segIndex: 0, hash: h('Hello.'), translation: '你好。' }], META);
    await writeTranslations(db, chapterKey('123456', '7891', 'zh-Hans'), [{ segIndex: 0, hash: h('Hi.'), translation: '嗨。' }], META);
    expect([...(await translatedChapters(db, '123456', 'zh-Hant'))]).toEqual(['7890']);
    expect([...(await translatedChapters(db, 9, 'zh-Hant'))]).toEqual([]);
  });
});
