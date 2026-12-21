import { applyRules } from '../main/reader/wordRules';

describe('word replacer rules', () => {
  test('plain, case-insensitive by default, regex, bad rules skipped', () => {
    const rules = [
      { match: 'Y/N', replace: 'Ann' },
      { match: 'colour', replace: 'color', caseSensitive: true },
      { match: 'h(e|i)llo', replace: 'hey', useRegex: true },
      { match: '(', replace: 'x', useRegex: true },
      { match: '' },
    ];
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    expect(applyRules('<p>y/n said Hello, Colour colour</p>', rules)).toBe('<p>Ann said hey, Colour color</p>');
    warn.mockRestore();
    expect(applyRules('<p>x</p>', null)).toBe('<p>x</p>');
  });

  // The shape createCompleteHtml gives the reader: escaped text, escaped attributes.
  const page = body =>
    '<!DOCTYPE html>\n<html lang="en">\n<head>\n  <meta charset="UTF-8">\n  <title>Chapter</title>\n' +
    '  <base href="https://archiveofourown.org" />\n' +
    '  <style>\n    body { font-family: Y/N; }\n    /* <body> Y/N */\n  </style>\n</head>\n' +
    `<body>\n  <div id="workskin">\n    ${body}\n  </div>\n</body>\n</html>`;

  test('a replacement with a quote cannot break out of an attribute', () => {
    const body = '<p>Y/N waved.<img src="x" alt="Y/N onerror=alert(1)//"></p>';
    const out = applyRules(page(body), [{ match: 'Y/N', replace: 'Sam "Ace"' }]);
    expect(out).toBe(page('<p>Sam "Ace" waved.<img src="x" alt="Y/N onerror=alert(1)//"></p>'));
  });

  test('a rule matching the quote itself changes text only', () => {
    const body = '<p class="a">"Hi," <a href="/works/1" title="t">she</a> said.</p>';
    const out = applyRules(page(body), [{ match: '"', replace: '「' }]);
    expect(out).toBe(page('<p class="a">「Hi,「 <a href="/works/1" title="t">she</a> said.</p>'));
  });

  test('replacements are text: no markup, and tags, head and style are never matched', () => {
    const rules = [
      { match: '</body>', replace: '<script>x()</script></body>' },
      { match: '<body>', replace: '<body><script>x()</script>' },
      { match: 'workskin', replace: 'x' },
      { match: 'Y/N', replace: '<img src=x onerror=alert(1)>' },
      { match: 'h[0-9]', replace: 'b', useRegex: true },
    ];
    const out = applyRules(page('<h2>Y/N</h2>'), rules);
    expect(out).toBe(page('<h2>&lt;img src=x onerror=alert(1)&gt;</h2>'));
  });

  test('rules see decoded text and cannot split an entity', () => {
    const body = '<p>Rock &amp; roll &lt;3</p>';
    expect(applyRules(page(body), [{ match: 'amp', replace: 'X' }, { match: 'lt', replace: 'X' }])).toBe(page(body));
    expect(applyRules(page(body), [{ match: ' & ', replace: ' and ' }, { match: '<3', replace: '♥' }])).toBe(
      page('<p>Rock and roll ♥</p>'),
    );
  });

  test('a literal rule inserts its text as written', () => {
    const out = applyRules('<p>X marks</p>', [{ match: 'X', replace: "$$5 $& $' $`" }]);
    expect(out).toBe("<p>$$5 $&amp; $' $` marks</p>");
  });

  test('a regex rule keeps $1, inside text only', () => {
    const rules = [{ match: '(\\w+)/N', replace: '$1-<b>N</b>', useRegex: true }];
    expect(applyRules('<p title="Y/N">Y/N</p>', rules)).toBe('<p title="Y/N">Y-&lt;b&gt;N&lt;/b&gt;</p>');
    // $' copies the rest of the same text run, still as text.
    expect(applyRules('<p>a<i>b</i></p>', [{ match: 'a', replace: "$'", useRegex: true }])).toBe('<p><i>b</i></p>');
  });

  test('text a rule does not change is kept byte for byte', () => {
    const body = '<p>Tom &amp; Jerry</p>';
    expect(applyRules(page(body), [{ match: 'zzz', replace: 'y' }])).toBe(page(body));
  });

  test('non-string match or replace from a restored backup does not throw', () => {
    expect(applyRules('<p>1 2</p>', [{ match: 1, replace: 'x' }, null, { match: '2', replace: 3 }])).toBe('<p>1 3</p>');
  });
});
