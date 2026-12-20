import { toTraditional } from '../../main/translation/opencc';

describe('toTraditional', () => {
  test('converts Simplified to Traditional with Taiwan character variants', () => {
    expect(toTraditional('她后来看着头发')).toBe('她後來看著頭髮');
    expect(toTraditional('里面')).toBe('裡面');
    expect(toTraditional('着急')).toBe('著急');
  });

  test('does not apply the computing phrase table to fiction', () => {
    // 'twp' would turn these into 檔案 (computer file), 視窗 (GUI window), 程式 (program).
    expect(toTraditional('他把文件递给她。')).toBe('他把文件遞給她。');
    expect(toTraditional('她在售票窗口排队。')).toBe('她在售票窗口排隊。');
    expect(toTraditional('他关上了窗口。')).toBe('他關上了窗口。');
    expect(toTraditional('按程序办事')).toBe('按程序辦事');
  });

  test('leaves the segment format alone: escapes, markers, line breaks, Latin text', () => {
    expect(toTraditional('他说 &lt;不&gt; &amp; 走了\n<i1>后来</i1> Mara')).toBe('他說 &lt;不&gt; &amp; 走了\n<i1>後來</i1> Mara');
  });

  test('keeps Traditional text and empty input as they are', () => {
    expect(toTraditional('她後來看著頭髮')).toBe('她後來看著頭髮');
    expect(toTraditional('')).toBe('');
  });

  test('Jest resolves the package export to the CommonJS build', () => {
    expect(require.resolve('opencc-js/cn2t').replace(/\\/g, '/')).toMatch(/\/opencc-js\/dist\/umd\/cn2t\.js$/);
  });

  test('loads the converter on first use only, and once', () => {
    let loads = 0;
    jest.isolateModules(() => {
      jest.doMock('opencc-js/cn2t', () => {
        loads++;
        return { Converter: (o: { from: string; to: string }) => (s: string) => `${o.from}>${o.to}:${s}` };
      });
      const fresh = require('../../main/translation/opencc') as typeof import('../../main/translation/opencc');
      expect(loads).toBe(0);
      expect(fresh.toTraditional('后')).toBe('cn>tw:后');
      expect(fresh.toTraditional('来')).toBe('cn>tw:来');
      expect(loads).toBe(1);
    });
    jest.dontMock('opencc-js/cn2t');
  });
});
