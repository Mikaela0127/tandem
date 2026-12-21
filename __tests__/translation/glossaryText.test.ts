import {
  formatGlossaryText,
  GlossaryFormatError,
  parseGlossaryText,
} from '../../main/translation/glossary/textFormat';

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
});
