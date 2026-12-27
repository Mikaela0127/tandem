// The papers of the reader: whole themes, readable everywhere, and which of them counts when.
import { papers, readerTheme } from '../main/reader/papers';
import { DEFAULTS, PAPERS } from '../main/reader/readerSettings';
import { themes } from '../main/utils/themes';

jest.mock('@react-native-async-storage/async-storage', () => ({}));

const luminance = colour =>
  [1, 3, 5]
    .map(at => parseInt(colour.slice(at, at + 2), 16) / 255)
    .map(value => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
    .reduce((sum, value, i) => sum + value * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
};

test('every stored name but "app" is a paper', () => {
  expect(Object.keys(papers)).toEqual(PAPERS.filter(name => name !== 'app'));
});

// The other three are the themes of the app.
const own = Object.entries(papers).filter(([, theme]) => !Object.values(themes).includes(theme));

test('cream, night and black are the light, dark and black theme', () => {
  expect(own.map(([name]) => name)).toEqual(['white', 'parchment', 'green', 'grey']);
  expect([papers.cream, papers.night, papers.black]).toEqual([themes.light, themes.dark, themes.black]);
});

describe.each(own)('%s', (_name, theme) => {
  test('is a whole theme, and says itself whether it is light', () => {
    expect(Object.keys(theme).sort()).toEqual(Object.keys(themes.light).sort());
    expect(Object.values(theme)).not.toContain(undefined);
    expect(themes[theme.name]).toBeDefined();
    expect(theme.name === 'light').toBe(luminance(theme.backgroundColor) > 0.5);
  });

  test('text can be read on the page, on cards and on controls; a switch that is off can be seen', () => {
    for (const under of ['backgroundColor', 'cardBackground', 'inputBackground']) {
      for (const text of [
        'textColor',
        'secondaryTextColor',
        'placeholderColor',
        'iconColor',
        'primaryColor',
        'warningTextColor',
      ]) {
        expect([under, text, contrast(theme[under], theme[text]) >= 4.5]).toEqual([under, text, true]);
      }
    }
    expect(contrast(theme.controlSelected, theme.textColor)).toBeGreaterThanOrEqual(4.5);
    // The full heart at the end of a chapter.
    expect(contrast(theme.inputBackground, theme.likedColor)).toBeGreaterThanOrEqual(3);
    expect(contrast(theme.accentFill, theme.onAccent)).toBeGreaterThanOrEqual(4.5);
    for (const under of ['backgroundColor', 'cardBackground']) {
      expect(contrast(theme[under], theme.switchOff)).toBeGreaterThanOrEqual(2.9);
    }
  });
});

test("without a choice the reader has the app's theme", () => {
  for (const theme of Object.values(themes)) expect(readerTheme(theme, DEFAULTS)).toBe(theme);
});

test('one paper for the light theme, one for the dark ones, each time the same object', () => {
  const chosen = { ...DEFAULTS, paperLight: 'parchment', paperDark: 'grey' };
  expect(readerTheme(themes.light, chosen)).toBe(papers.parchment);
  expect(readerTheme(themes.dark, chosen)).toBe(papers.grey);
  expect(readerTheme(themes.black, chosen)).toBe(papers.grey);
  // A dark paper by day is allowed, and says that it is dark.
  expect(readerTheme(themes.light, { ...chosen, paperLight: 'black' }).name).toBe('black');
});
