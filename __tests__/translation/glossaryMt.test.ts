import { mtHtmlToSegment, segmentToMtHtml } from '../../main/translation/providers/mtText';
import type { GlossaryHit } from '../../main/translation/providers/types';

const P = (s: string) => `<span translate="no" class="notranslate">${s}</span>`;

describe('segmentToMtHtml with glossary terms', () => {
  const terms: GlossaryHit[] = [
    { source: 'Harry Potter', target: '哈利·波特', kind: 'name', caseSensitive: true },
    { source: 'EDGE', target: null, kind: 'keep', caseSensitive: true },
    { source: 'portkey', target: '门钥匙', kind: 'term', caseSensitive: false },
    { source: 'Weasley', target: '韦斯莱', kind: 'name', caseSensitive: true },
  ];

  it('is unchanged without terms', () => {
    expect(segmentToMtHtml('Harry Potter &amp; <i1>EDGE</i1>')).toBe('Harry Potter &amp; EDGE');
  });

  it('protects names as their translation and keeps as written; terms go to the engine', () => {
    expect(segmentToMtHtml('Harry Potter took the portkey to EDGE.', terms, 'zh-Hans')).toBe(
      `${P('哈利·波特')} took the portkey to ${P('EDGE')}.`,
    );
  });

  it('writes names in Traditional characters for zh-Hant', () => {
    expect(segmentToMtHtml('The Weasleys waved.', terms, 'zh-Hant')).toBe(`The ${P('韋斯萊')} waved.`);
  });

  it('never matches inside an entity or across a line break', () => {
    const amp: GlossaryHit[] = [{ source: 'amp', target: 'X', kind: 'name', caseSensitive: true }];
    expect(segmentToMtHtml('Tom &amp; amp', amp, 'zh-Hans')).toBe(`Tom &amp; ${P('X')}`);
    expect(segmentToMtHtml('Harry\nPotter', terms, 'zh-Hans')).toBe('Harry<br>Potter');
  });

  it('escapes the glossary text it inserts', () => {
    const odd: GlossaryHit[] = [{ source: 'Tom', target: '<汤姆&>', kind: 'name', caseSensitive: true }];
    expect(segmentToMtHtml('Tom ran.', odd, 'zh-Hans')).toBe(`${P('&lt;汤姆&amp;&gt;')} ran.`);
  });

  it('comes back from the engine as plain segment text', () => {
    const reply = `${P('哈利·波特')}拿着门钥匙去了${P('EDGE')}。`;
    expect(mtHtmlToSegment(reply)).toBe('哈利·波特拿着门钥匙去了EDGE。');
  });
});
