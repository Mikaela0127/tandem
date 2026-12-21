// HTML comments in machine translation replies are removed in linear time (review
// A2-4.3): many unclosed '<!--' must not freeze the JS thread.

import { mtHtmlToSegment } from '../../main/translation/providers/mtText';

describe('mtHtmlToSegment comments', () => {
  test('closed comments go, whatever they hold', () => {
    expect(mtHtmlToSegment('a<!-- x -->b<!---->c')).toBe('abc');
    expect(mtHtmlToSegment('a<!-- <!-- nested -->b')).toBe('ab');
    expect(mtHtmlToSegment('a<!-- one<br> -->b<!-- two -->c')).toBe('abc');
    expect(mtHtmlToSegment('a<!-- -- -->b')).toBe('ab');
  });

  test('an unclosed comment stays as text, as before', () => {
    expect(mtHtmlToSegment('a<!-- x -->b<!-- never closed')).toBe('ab&lt;!-- never closed');
    expect(mtHtmlToSegment('a<!-->b')).toBe('a&lt;!--&gt;b');
  });

  test('many unclosed openers take linear time', () => {
    const hostile = '<!--'.repeat(100_000);
    const started = Date.now();
    const out = mtHtmlToSegment(hostile);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(out).toBe('&lt;!--'.repeat(100_000));
  });
});
