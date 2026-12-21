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
});
