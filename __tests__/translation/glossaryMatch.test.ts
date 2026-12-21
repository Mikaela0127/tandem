import {
  applicableEntries,
  findTerms,
  wordForms,
  type Glossary,
  type GlossaryEntry,
} from '../../main/translation/glossary/match';

let nextId = 1;
function glossary(over: Partial<Glossary>): Glossary {
  return {
    id: nextId++,
    name: 'g',
    scope: 'global',
    scopeKey: null,
    sourceUrl: null,
    version: null,
    maintainer: null,
    enabled: true,
    updatedAt: 0,
    ...over,
  };
}
function entry(g: Glossary, source: string, target: string, over: Partial<GlossaryEntry> = {}): GlossaryEntry {
  return {
    id: nextId++,
    glossaryId: g.id,
    source,
    target,
    kind: 'name',
    caseSensitive: true,
    note: null,
    ...over,
  };
}

describe('wordForms', () => {
  it('adds simple English plurals for single words', () => {
    expect(wordForms('Weasley')).toEqual(['Weasley', 'Weasleys']);
    expect(wordForms('witch')).toEqual(['witch', 'witches']);
    expect(wordForms('box')).toEqual(['box', 'boxes']);
    expect(wordForms('fairy')).toEqual(['fairy', 'fairies']);
    expect(wordForms('boy')).toEqual(['boy', 'boys']);
  });

  it('leaves phrases, short words and non-Latin terms alone', () => {
    expect(wordForms('Death Eater')).toEqual(['Death Eater']);
    expect(wordForms('A')).toEqual(['A']);
    expect(wordForms('若叶睦')).toEqual(['若叶睦']);
    expect(wordForms('Y/N')).toEqual(['Y/N']);
  });
});

describe('applicableEntries', () => {
  const work = { workId: '42', fandoms: ['Harry Potter - J. K. Rowling'] };

  it('keeps work, then fandom, then global glossaries; own before imported', () => {
    const globalOwn = glossary({ scope: 'global' });
    const globalImported = glossary({ scope: 'global', sourceUrl: 'https://example.org/g.txt' });
    const fandom = glossary({ scope: 'fandom', scopeKey: 'Harry Potter - J. K. Rowling' });
    const workG = glossary({ scope: 'work', scopeKey: '42' });
    const otherWork = glossary({ scope: 'work', scopeKey: '43' });
    const otherFandom = glossary({ scope: 'fandom', scopeKey: 'Naruto' });
    const disabled = glossary({ scope: 'global', enabled: false });
    const entries = [
      entry(globalImported, 'Harry', 'H-imported'),
      entry(globalOwn, 'Harry', 'H-global'),
      entry(fandom, 'Harry', 'H-fandom'),
      entry(workG, 'Harry', 'H-work'),
      entry(otherWork, 'Ron', 'R-other-work'),
      entry(otherFandom, 'Sasuke', 'S'),
      entry(disabled, 'Hermione', 'X'),
      entry(globalImported, 'Snape', 'S-imported'),
      entry(globalOwn, 'Snape', 'S-own'),
    ];
    const result = applicableEntries(
      [globalImported, globalOwn, fandom, workG, otherWork, otherFandom, disabled],
      entries,
      work,
    );
    expect(result.map(e => `${e.source}=${e.target}`)).toEqual(['Harry=H-work', 'Snape=S-own']);
  });

  it('lets the first definition of the same term win', () => {
    const g = glossary({});
    const result = applicableEntries(
      [g],
      [
        entry(g, 'Will', '威尔'),
        entry(g, 'Will', '小威'),
        entry(g, 'portkey', '门钥匙', { kind: 'term', caseSensitive: false }),
        entry(g, 'Portkey', '港钥', { kind: 'term', caseSensitive: false }),
      ],
      work,
    );
    expect(result.map(e => e.target)).toEqual(['威尔', '门钥匙']);
  });

  it('keeps a case-sensitive name and a case-insensitive term that differ in case', () => {
    const g = glossary({});
    const entries = applicableEntries(
      [g],
      [entry(g, 'Will', '威尔'), entry(g, 'will', '意志', { kind: 'term', caseSensitive: false })],
      work,
    );
    expect(entries.map(e => e.target)).toEqual(['威尔', '意志']);
    // Where both match, the earlier entry claims the text.
    expect(findTerms('Will said they will go.', entries).map(h => h.target)).toEqual(['威尔', '意志']);
    expect(findTerms('Will left.', entries).map(h => h.target)).toEqual(['威尔']);
  });

  it('skips entries with an empty source', () => {
    const g = glossary({});
    expect(applicableEntries([g], [entry(g, '  ', 'x')], work)).toEqual([]);
  });
});

describe('findTerms', () => {
  const g = glossary({});

  it('finds names at word edges only', () => {
    const entries = [entry(g, 'Ron', '罗恩')];
    expect(findTerms('Ron smiled. Ronald did not.', entries).map(h => h.source)).toEqual(['Ron']);
    expect(findTerms('Ronald did not, Bronwyn neither.', entries)).toEqual([]);
    expect(findTerms("Ron's wand", entries).map(h => h.target)).toEqual(['罗恩']);
  });

  it('respects case sensitivity', () => {
    const entries = [
      entry(g, 'Will', '威尔'),
      entry(g, 'portkey', '门钥匙', { kind: 'term', caseSensitive: false }),
    ];
    const hits = findTerms('They will take the Portkey.', entries);
    expect(hits.map(h => h.source)).toEqual(['portkey']);
  });

  it('matches plurals of single words', () => {
    const entries = [entry(g, 'Weasley', '韦斯莱')];
    expect(findTerms('The Weasleys arrived.', entries).map(h => h.target)).toEqual(['韦斯莱']);
  });

  it('lets a longer term claim the text before a shorter one inside it', () => {
    const entries = [
      entry(g, 'Harry', '哈利'),
      entry(g, 'Harry Potter', '哈利·波特'),
      entry(g, 'Potter', '波特'),
    ];
    const hits = findTerms('Harry Potter came in. Harry sat down.', entries);
    expect(hits.map(h => h.source)).toEqual(['Harry Potter', 'Harry']);
  });

  it('lists hits longest first, once each, up to the limit', () => {
    const entries = [
      entry(g, 'Ron', '罗恩'),
      entry(g, 'Hermione', '赫敏'),
      entry(g, 'Dumbledore', '邓布利多'),
    ];
    const text = 'Ron, Hermione and Ron met Dumbledore.';
    expect(findTerms(text, entries).map(h => h.source)).toEqual(['Dumbledore', 'Hermione', 'Ron']);
    expect(findTerms(text, entries, 2).map(h => h.source)).toEqual(['Dumbledore', 'Hermione']);
  });

  it('reports keep entries with a null target', () => {
    const entries = [entry(g, 'EDGE', 'EDGE', { kind: 'keep' })];
    expect(findTerms('Welcome to EDGE.', entries)).toEqual([
      { source: 'EDGE', target: null, kind: 'keep', caseSensitive: true, glossaryId: g.id, entryId: entries[0].id },
    ]);
  });

  it('matches terms without edges inside other scripts and symbols', () => {
    const entries = [
      entry(g, 'Y/N', '你'),
      entry(g, '若叶睦', '若叶睦', { kind: 'keep' }),
    ];
    const hits = findTerms('Y/N looked at 若叶睦さん.', entries);
    expect(hits.map(h => h.source).sort()).toEqual(['Y/N', '若叶睦'].sort());
  });

  it('treats accented Latin letters as part of a word', () => {
    const entries = [entry(g, 'Zoe', '佐伊')];
    expect(findTerms('Zoeé is not Zoe.', entries).length).toBe(1);
    expect(findTerms('Zoeé alone.', entries)).toEqual([]);
    // The same accent written as e + combining acute.
    expect(findTerms('Zoe\u0301 alone.', entries)).toEqual([]);
  });

  it('stays fast when a term occurs very often', () => {
    const entries = [entry(g, '。', '.', { kind: 'term', caseSensitive: false })];
    const started = Date.now();
    expect(findTerms('。'.repeat(20000), entries).length).toBe(1);
    expect(Date.now() - started).toBeLessThan(500);
  });

  it('keeps text positions right when lower-casing changes a character', () => {
    const entries = [entry(g, 'stanbul', 'x', { kind: 'term', caseSensitive: false })];
    // 'İ' lower-cases to two code units; the match must still sit at a word edge check.
    expect(findTerms('İstanbul', entries)).toEqual([]);
    expect(findTerms('In stanbul', entries).length).toBe(1);
  });
});
