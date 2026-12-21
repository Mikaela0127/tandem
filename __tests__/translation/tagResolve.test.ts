// AO3 tags from the glossary, the fixed vocabulary and the tag cache (design 11.1).
import fs from 'fs';
import path from 'path';
import { nodeDb } from './helpers/nodeDb';
import { migrateCache } from '../../main/translation/cache';
import type { GlossaryEntry } from '../../main/translation/glossary/match';
import {
  glossaryTagTranslation,
  glossaryWholeMatch,
  joinRelationship,
  normalizeTag,
  splitRelationship,
} from '../../main/translation/tags/resolve';
import { lookupTagTranslations, writeTagTranslations } from '../../main/translation/tags/store';
import { FIXED_TAG_KEYS, fixedTagKey } from '../../main/translation/tags/vocabulary';

let nextId = 1;
function entry(
  source: string,
  target: string,
  kind: GlossaryEntry['kind'] = 'name',
  caseSensitive = false,
): GlossaryEntry {
  return { id: nextId++, glossaryId: 1, source, target, kind, caseSensitive, note: null };
}

describe('normalizeTag', () => {
  test('NFC, whitespace runs as one space, trimmed', () => {
    expect(normalizeTag('  Café   AU\n')).toBe('Café AU');
    expect(normalizeTag(undefined as unknown as string)).toBe('');
  });
});

describe('splitRelationship', () => {
  test('romantic, platonic and mixed relationships keep their separators', () => {
    expect(splitRelationship('Harry Potter/Draco Malfoy')).toEqual({
      names: ['Harry Potter', 'Draco Malfoy'],
      separators: ['/'],
    });
    expect(splitRelationship('Hermione Granger & Ron Weasley')).toEqual({
      names: ['Hermione Granger', 'Ron Weasley'],
      separators: [' & '],
    });
    expect(splitRelationship('A/B & C')).toEqual({ names: ['A', 'B', 'C'], separators: ['/', ' & '] });
  });

  test('a tag without a separator, or with an empty side, is not a relationship', () => {
    expect(splitRelationship('Harry Potter')).toBeNull();
    expect(splitRelationship('Rock&Roll')).toBeNull();
    expect(splitRelationship('/Draco')).toBeNull();
    expect(splitRelationship('Harry/')).toBeNull();
  });

  test('joining puts each separator back between its names', () => {
    expect(joinRelationship(['甲', '乙', '丙'], ['/', ' & '])).toBe('甲/乙 & 丙');
  });
});

describe('glossaryWholeMatch', () => {
  test('matches the whole tag only, ignoring case unless the entry is case-sensitive', () => {
    const entries = [entry('Harry Potter', '哈利·波特'), entry('Hurt/Comfort', '伤害/安慰', 'term')];
    expect(glossaryWholeMatch('harry potter', entries)).toBe('哈利·波特');
    expect(glossaryWholeMatch('Hurt/Comfort', entries)).toBe('伤害/安慰');
    expect(glossaryWholeMatch('Harry Potter (Character)', entries)).toBeNull();
    expect(glossaryWholeMatch('Young Harry Potter', entries)).toBeNull();

    const strict = [entry('Will', '威尔', 'name', true)];
    expect(glossaryWholeMatch('Will', strict)).toBe('威尔');
    expect(glossaryWholeMatch('will', strict)).toBeNull();
  });

  test('compares NFC forms and collapsed whitespace', () => {
    expect(glossaryWholeMatch('Pokémon', [entry('Pokémon', '宝可梦', 'term')])).toBe('宝可梦');
    expect(glossaryWholeMatch(' Kim  Dokja ', [entry('Kim Dokja', '金独子')])).toBe('金独子');
  });

  test('the first entry in priority order wins; a keep entry keeps the tag as written', () => {
    expect(glossaryWholeMatch('Lan Zhan', [entry('Lan Zhan', '蓝湛'), entry('lan zhan', '藍湛')])).toBe('蓝湛');
    expect(glossaryWholeMatch('BTS', [entry('BTS', 'BTS', 'keep')])).toBe('BTS');
  });
});

describe('glossaryTagTranslation', () => {
  const entries = [
    entry('Harry Potter', '哈利'),
    entry('Draco Malfoy', '德拉科'),
    entry('Hermione Granger', '赫敏'),
    entry('Harry Potter/Draco Malfoy', '德哈', 'term'),
  ];

  test('a whole-tag entry comes before splitting', () => {
    expect(glossaryTagTranslation('Harry Potter/Draco Malfoy', entries, 'zh-Hans')).toBe('德哈');
  });

  test('a relationship is split and joined with the same separators', () => {
    expect(glossaryTagTranslation('Draco Malfoy/Harry Potter', entries, 'zh-Hans')).toBe('德拉科/哈利');
    expect(glossaryTagTranslation('Harry Potter & Hermione Granger', entries, 'zh-Hans')).toBe('哈利 & 赫敏');
  });

  test('a relationship with a name the glossary lacks is left for the cache or provider', () => {
    expect(glossaryTagTranslation('Harry Potter/Original Character', entries, 'zh-Hans')).toBeNull();
    expect(glossaryTagTranslation('Fluff', entries, 'zh-Hans')).toBeNull();
    expect(glossaryTagTranslation('Harry Potter', [], 'zh-Hans')).toBeNull();
  });

  test('Traditional targets get the Simplified glossary text converted', () => {
    const shared = [entry('Hermione Granger', '赫敏·格兰杰'), entry('Ron Weasley', '罗恩·韦斯莱')];
    expect(glossaryTagTranslation('Hermione Granger/Ron Weasley', shared, 'zh-Hant')).toBe('赫敏·格蘭傑/羅恩·韋斯萊');
    expect(glossaryTagTranslation('Hermione Granger/Ron Weasley', shared, 'zh-Hans')).toBe('赫敏·格兰杰/罗恩·韦斯莱');
  });
});

describe('fixed vocabulary', () => {
  test('ratings, warnings and categories have keys; other tags do not', () => {
    expect(fixedTagKey('Explicit')).toBe('ao3_rating_explicit');
    expect(fixedTagKey(' No Archive Warnings Apply ')).toBe('ao3_warning_none_apply');
    expect(fixedTagKey('Underage')).toBe(fixedTagKey('Underage Sex'));
    expect(fixedTagKey('F/M')).toBe('ao3_category_fm');
    expect(fixedTagKey('Fluff')).toBeNull();
    expect(fixedTagKey('constructor')).toBeNull();
    expect(fixedTagKey('toString')).toBeNull();
  });

  test('every key is a string in English, Simplified and Traditional Chinese', () => {
    const dir = path.join(__dirname, '..', '..', 'languages');
    const load = (name: string) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
    const en = load('en.json');
    const hans = load('zh-Hans.json');
    const hant = load('zh-Hant.json');
    for (const [ao3, key] of Object.entries(FIXED_TAG_KEYS)) {
      expect(typeof en[key]).toBe('string');
      expect(typeof hans[key]).toBe('string');
      expect(typeof hant[key]).toBe('string');
      // English is AO3's own wording (the earlier warning name maps to the current one).
      if (ao3 !== 'Underage') expect(en[key]).toBe(ao3);
      expect(hans[key]).not.toBe(en[key]);
    }
  });
});

describe('tag cache', () => {
  async function freshDb() {
    const db = nodeDb();
    await migrateCache(db);
    return db;
  }
  const META = { target: 'zh-Hans' as const, source: 'provider' as const, providerId: 'deepseek', model: 'm', now: 1_766_000_000_000 };

  test('writes and reads translations per target', async () => {
    const db = await freshDb();
    await writeTagTranslations(db, [{ tag: 'Fluff', translation: '甜文' }, { tag: 'Angst', translation: '虐' }], META);
    await writeTagTranslations(db, [{ tag: 'Fluff', translation: '甜文（繁）' }], { ...META, target: 'zh-Hant' });
    const hans = await lookupTagTranslations(db, ['Fluff', 'Angst', 'Missing', 'Fluff'], 'zh-Hans');
    expect([...hans]).toEqual(
      expect.arrayContaining([
        ['Fluff', { translation: '甜文', glossaryKey: null, providerId: 'deepseek' }],
        ['Angst', { translation: '虐', glossaryKey: null, providerId: 'deepseek' }],
      ]),
    );
    expect(hans.size).toBe(2);
    expect(await lookupTagTranslations(db, ['Fluff'], 'zh-Hant')).toEqual(
      new Map([['Fluff', { translation: '甜文（繁）', glossaryKey: null, providerId: 'deepseek' }]]),
    );
    const row = db.raw.prepare("SELECT * FROM tag_translation WHERE tag = 'Fluff' AND target_lang = 'zh-Hans'").get() as any;
    expect(row).toMatchObject({ source: 'provider', provider_id: 'deepseek', model: 'm', created_at: META.now });
  });

  test('a retranslation replaces the row; lookups of many tags are chunked', async () => {
    const db = await freshDb();
    await writeTagTranslations(db, [{ tag: 'Fluff', translation: '甜文' }], META);
    await writeTagTranslations(db, [{ tag: 'Fluff', translation: '糖' }], META);
    const many = Array.from({ length: 1000 }, (_, i) => `Tag ${i}`);
    await writeTagTranslations(db, many.map(tag => ({ tag, translation: `标签${tag}` })), META);
    const found = await lookupTagTranslations(db, ['Fluff', ...many], 'zh-Hans');
    expect(found.size).toBe(1001);
    expect(found.get('Fluff')?.translation).toBe('糖');
  });

  test('keeps the glossary key each row was made with', async () => {
    const db = await freshDb();
    await writeTagTranslations(
      db,
      [
        { tag: 'Lan Zhan Is Whipped', translation: '蓝湛是妻管严', glossaryKey: 'k1' },
        { tag: 'Fluff', translation: '甜文', glossaryKey: null },
      ],
      META,
    );
    const found = await lookupTagTranslations(db, ['Lan Zhan Is Whipped', 'Fluff'], 'zh-Hans');
    expect(found.get('Lan Zhan Is Whipped')).toEqual({ translation: '蓝湛是妻管严', glossaryKey: 'k1', providerId: 'deepseek' });
    expect(found.get('Fluff')).toEqual({ translation: '甜文', glossaryKey: null, providerId: 'deepseek' });
  });

  test('keeps the provider that made each row, for credit lines; none for a row no provider made', async () => {
    const db = await freshDb();
    await writeTagTranslations(db, [{ tag: 'Fluff', translation: '甜文' }], { ...META, providerId: 'on-device' });
    await writeTagTranslations(db, [{ tag: 'Angst', translation: '虐' }], { target: 'zh-Hans', source: 'glossary', now: META.now });
    const found = await lookupTagTranslations(db, ['Fluff', 'Angst'], 'zh-Hans');
    expect(found.get('Fluff')?.providerId).toBe('on-device');
    expect(found.get('Angst')?.providerId).toBeNull();
  });

  test('refuses empty rows, a bad target and a provider row without provider', async () => {
    const db = await freshDb();
    await expect(writeTagTranslations(db, [{ tag: 'Fluff', translation: ' ' }], META)).rejects.toThrow('Empty translation');
    await expect(writeTagTranslations(db, [{ tag: '', translation: '甜' }], META)).rejects.toThrow('Empty tag');
    await expect(
      writeTagTranslations(db, [{ tag: 'Fluff', translation: '甜' }], { ...META, target: 'fr' as any }),
    ).rejects.toThrow('Invalid target');
    await expect(
      writeTagTranslations(db, [{ tag: 'Fluff', translation: '甜' }], { ...META, providerId: null }),
    ).rejects.toThrow('Missing provider');
    await expect(lookupTagTranslations(db, ['Fluff'], 'en' as any)).rejects.toThrow('Invalid target');
    expect(Number((db.raw.prepare('SELECT COUNT(*) AS n FROM tag_translation').get() as any).n)).toBe(0);
  });
});
