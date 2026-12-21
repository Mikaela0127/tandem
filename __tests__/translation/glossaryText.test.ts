import {
  formatGlossaryText,
  GlossaryFormatError,
  parseGlossaryText,
} from '../../main/translation/glossary/textFormat';
import { cleanEntry, type NewEntry } from '../../main/translation/glossary/store';

const SAMPLE = `版本号：1.0.1
维护者：someone
更新时间：2026-12-01

// a comment line
词条
Wakaba Mutsumi = 若叶 睦
Hypatia：伊帕希娅，
Girls' School：女子学园
"Dr. Who: Origins" = 神秘博士：起源
Bad line without separator

通用词条
Hypercube：异方晶 // trailing comment
portkey = 门钥匙

禁翻词条
EDGE
"Y/N"

正则表达式
\\bWachm(?:ann|änner)\\b: 守卫
`;

describe('parseGlossaryText', () => {
  it('reads metadata, sections, separators and quotes', () => {
    const g = parseGlossaryText(SAMPLE);
    expect(g).toMatchObject({ version: '1.0.1', maintainer: 'someone', updated: '2026-12-01', skippedRegex: 1, skippedLines: 1 });
    expect(g.entries.map(e => [e.source, e.target, e.kind, e.caseSensitive])).toEqual([
      ['Wakaba Mutsumi', '若叶 睦', 'name', true],
      ['Wakaba', '若叶', 'name', true],
      ['Mutsumi', '睦', 'name', true],
      ['Hypatia', '伊帕希娅', 'name', true],
      ["Girls' School", '女子学园', 'name', true],
      ['Dr. Who: Origins', '神秘博士：起源', 'name', true],
      ['Hypercube', '异方晶', 'term', false],
      ['portkey', '门钥匙', 'term', false],
      ['EDGE', 'EDGE', 'keep', true],
      ['Y/N', 'Y/N', 'keep', true],
    ]);
  });

  it('refuses a file without a version line', () => {
    expect(() => parseGlossaryText('词条\nRon：罗恩\n')).toThrow(GlossaryFormatError);
  });

  it('accepts the English section and metadata names', () => {
    const g = parseGlossaryText('version: 2\nterms\nRon: 罗恩\nforbidden terms\nNASA\n');
    expect(g.version).toBe('2');
    expect(g.entries.map(e => e.kind)).toEqual(['name', 'keep']);
  });

  it('does not split the = form into words when the counts differ', () => {
    const g = parseGlossaryText('版本号：1\n词条\nHarry James Potter = 哈利·波特\n');
    expect(g.entries.map(e => e.source)).toEqual(['Harry James Potter']);
  });

  it('round-trips through formatGlossaryText', () => {
    const g = parseGlossaryText(SAMPLE);
    const again = parseGlossaryText(formatGlossaryText({ version: '1.0.1', maintainer: 'someone' }, g.entries));
    expect(again.entries.map(e => [e.source, e.target, e.kind])).toEqual(
      g.entries.map(e => [e.source, e.target, e.kind]),
    );
  });

  it('skips a byte order mark, written as an escape in the source', () => {
    // U+FEFF, built from its code point so this test does not depend on the literal.
    const bom = String.fromCharCode(0xfeff);
    const g = parseGlossaryText(`${bom}版本号：3\n词条\nRon：罗恩\n`);
    expect(g.version).toBe('3');
    expect(g.entries.map(e => e.source)).toEqual(['Ron']);
    expect(g.skippedLines).toBe(0);
    // Only a leading one: elsewhere it is part of the text, as before.
    expect(parseGlossaryText(`版本号：3\n词条\nR${bom}on：罗恩\n`).entries[0].source).toBe(`R${bom}on`);
  });

  it('reads a line named like an Object method as an entry, not a section', () => {
    const g = parseGlossaryText('版本号：1\n禁翻词条\nconstructor\n__proto__\ntoString\nEDGE\n');
    expect(g.entries.map(e => e.source)).toEqual(['constructor', '__proto__', 'toString', 'EDGE']);
    expect(g.skippedLines).toBe(0);
  });

  it('keeps a comment marker inside a quoted target', () => {
    const g = parseGlossaryText('版本号：1\n词条\nBeta："乙 // 注" // a real comment\nGamma：丙 // comment\n');
    expect(g.entries.map(e => [e.source, e.target])).toEqual([
      ['Beta', '乙 // 注'],
      ['Gamma', '丙'],
    ]);
  });

  it('reads old files as before: comments after a quoted target, quotes in comments, apostrophes', () => {
    const g = parseGlossaryText(
      [
        '版本号：1',
        '词条',
        'A："甲" // note "quoted"',
        "B：'cause it's // note",
        'C：http://x.example // link',
        '"Dr. Who: Origins" = 神秘博士：起源 // show',
        'D // not an entry: no separator before the comment',
        '禁翻词条',
        '"Y/N" // keep',
        'E, ',
      ].join('\n'),
    );
    expect(g.entries.map(e => [e.source, e.target])).toEqual([
      ['A', '甲'],
      ['B', "'cause it's"],
      ['C', 'http://x.example'],
      ['Dr. Who: Origins', '神秘博士：起源'],
      ['Y/N', 'Y/N'],
      ['E', 'E'],
    ]);
    expect(g.skippedLines).toBe(1);
  });
});

describe('formatGlossaryText', () => {
  const entry = (source: string, target: string, kind: 'name' | 'term' | 'keep' = 'name') => ({
    source,
    target: kind === 'keep' ? source : target,
    kind,
    caseSensitive: kind !== 'term',
  });
  const roundTrip = (entries: ReturnType<typeof entry>[]) => {
    const g = parseGlossaryText(formatGlossaryText({ version: '1' }, entries));
    return { g, rows: g.entries.map(e => [e.source, e.target, e.kind, e.caseSensitive]) };
  };
  const rows = (entries: ReturnType<typeof entry>[]) => entries.map(e => [e.source, e.target, e.kind, e.caseSensitive]);

  it('round-trips targets the reader would otherwise cut or unquote', () => {
    const entries = [
      entry('Alpha', '甲，'),
      entry('Alpha2', '甲,'),
      entry('Beta', '乙 // 注'),
      entry('Gamma', '"丙"'),
      entry('Delta', '“丁”'),
      entry('Eps', "'戊'"),
      entry('Zeta', '"己" // 注'),
      entry('Eta', '“庚” and "辛" // 注'),
      entry('Theta', "'Tis"),
      entry('Iota', '壬：癸 = 子'),
      entry('Kappa', 'http://x.example'),
      entry('Lambda', '丑 "寅"', 'term'),
    ];
    const { g, rows: back } = roundTrip(entries);
    expect(back).toEqual(rows(entries));
    expect(g.skippedLines).toBe(0);
  });

  it('round-trips sources with quote marks', () => {
    const entries = [
      entry('He said "hi"', '他说'),
      entry('“Quoted”', '引'),
      entry('"Straight"', '直'),
      entry("Girls' School", '女子学园'),
      entry('"A" and “B”', '甲乙'),
      entry('Say "a: b"', '说'),
      entry('a // b', '注'),
      entry('He said "hi"', '他说', 'keep'),
      entry('"Y/N"', '', 'keep'),
    ];
    const { g, rows: back } = roundTrip(entries);
    expect(back).toEqual(rows(entries));
    expect(g.skippedLines).toBe(0);
  });

  it('quotes a keep entry named like a section, so the sections after it survive', () => {
    const entries = [
      entry('Terms', '', 'keep'),
      entry('general terms', '', 'keep'),
      entry('正则表达式', '', 'keep'),
      entry('constructor', '', 'keep'),
      entry('EDGE', '', 'keep'),
    ];
    const { g, rows: back } = roundTrip(entries);
    expect(back).toEqual(rows(entries));
    expect(g.skippedLines).toBe(0);
  });

  it('writes the common cases as before', () => {
    const text = formatGlossaryText({ version: '2', maintainer: 'me', updated: '2026-12-21' }, [
      entry('Wakaba Mutsumi', '若叶 睦'),
      entry('Dr. Who: Origins', '神秘博士：起源'),
      entry('Hypercube', '异方晶', 'term'),
      entry('EDGE', '', 'keep'),
      entry('Y/N', '', 'keep'),
    ]);
    expect(text).toBe(
      [
        '版本号：2',
        '维护者：me',
        '更新时间：2026-12-21',
        '',
        '词条',
        'Wakaba Mutsumi：若叶 睦',
        '"Dr. Who: Origins"：神秘博士：起源',
        '',
        '通用词条',
        'Hypercube：异方晶',
        '',
        '禁翻词条',
        'EDGE',
        '"Y/N"',
        '',
      ].join('\n'),
    );
  });

  it('round-trips any entry the store accepts, made of the characters the format treats specially', () => {
    const CHARS = ['a', 'B', ' ', ':', '：', '=', '＝', '"', '“', '”', "'", '/', '/', ',', '，', '甲', '\t'];
    const WORDS = ['Terms', 'regex', '词条', 'version', 'constructor', ' //'];
    // Park-Miller: a fixed sequence, so a failure can be replayed
    let seed = 1;
    const rnd = (n: number) => {
      seed = (seed * 16807) % 2147483647;
      return Math.floor((seed / 2147483647) * n);
    };
    const text = () =>
      Array.from({ length: 1 + rnd(12) }, () => (rnd(10) ? CHARS[rnd(CHARS.length)] : WORDS[rnd(WORDS.length)])).join('');
    // The format has no escapes: a value holding all three closing marks may not fit.
    const fits = (s: string) => !['"', '”', "'"].every(c => s.includes(c));
    const failed: unknown[] = [];
    for (let i = 0; i < 20000; i++) {
      const kind = (['name', 'term', 'keep'] as const)[rnd(3)];
      let e: NewEntry;
      try {
        e = cleanEntry({ source: text(), target: text(), kind, caseSensitive: kind !== 'term' });
      } catch {
        continue;
      }
      if (!fits(e.source) || !fits(e.target)) continue;
      const after = cleanEntry({ source: 'Z', target: 'z', kind, caseSensitive: kind !== 'term' });
      const g = parseGlossaryText(formatGlossaryText({ version: '1' }, [e, after]));
      const back = g.entries.map(x => [x.source, x.target, x.kind]);
      if (g.skippedLines || JSON.stringify(back) !== JSON.stringify([e, after].map(x => [x.source, x.target, x.kind]))) {
        failed.push(e);
      }
    }
    expect(failed).toEqual([]);
  });

  it('keeps what it can of a source that holds every closing mark', () => {
    // Nothing in it needs quotes: written as it is.
    const plain = entry(`Z "A" ”B” 'C'`, '甲');
    // A separator needs quotes, and no pair fits: the straight quotes go.
    const lossy = entry(`Z "A" ”B” 'C': D`, '乙');
    const g = parseGlossaryText(formatGlossaryText({ version: '1' }, [plain, lossy]));
    expect(g.entries.map(e => e.source)).toEqual([`Z "A" ”B” 'C'`, `Z A ”B” 'C': D`]);
  });

  it('writes a line break inside a value as a space, so it cannot start a new line', () => {
    const text = formatGlossaryText({ version: '1', maintainer: 'a\n词条' }, [entry('Ro\nn', '罗\r\n恩'), entry('Next', '下')]);
    const g = parseGlossaryText(text);
    expect(g.maintainer).toBe('a 词条');
    expect(g.entries.map(e => [e.source, e.target])).toEqual([
      ['Ro n', '罗 恩'],
      ['Next', '下'],
    ]);
    expect(g.skippedLines).toBe(0);
  });
});
