import { choiceFor, isAutomatic, schemeFor, themeFor, themeOption } from '../../main/utils/themeChoice';
import { themes } from '../../main/utils/themes';

describe('theme choice', () => {
  it('follows the phone when automatic', () => {
    expect(themeFor('system', 'light')).toBe(themes.light);
    expect(themeFor('system', 'dark')).toBe(themes.dark);
    expect(themeFor('system_black', 'light')).toBe(themes.light);
    expect(themeFor('system_black', 'dark')).toBe(themes.black);
  });

  it('gives the system controls the same mode', () => {
    expect(['system', 'system_black', 'light', 'dark', 'black'].map(schemeFor)).toEqual([
      'unspecified', 'unspecified', 'light', 'dark', 'dark',
    ]);
  });

  it('keeps a fixed theme in both modes', () => {
    for (const name of ['light', 'dark', 'black']) {
      expect(themeFor(name, 'light')).toBe(themes[name]);
      expect(themeFor(name, 'dark')).toBe(themes[name]);
      expect(themeOption(name)).toBe(name);
      expect(isAutomatic(name)).toBe(false);
    }
  });

  it('falls back to light for a missing or unknown setting', () => {
    for (const choice of [undefined, null, '', 'sepia']) {
      expect(themeFor(choice, 'dark')).toBe(themes.light);
      expect(themeOption(choice)).toBe('light');
    }
  });

  it('keeps black at night for whoever used black', () => {
    expect(choiceFor('system', 'black')).toBe('system_black');
    expect(choiceFor('system', 'dark')).toBe('system');
    expect(choiceFor('system', 'light')).toBe('system');
  });

  it('keeps the night theme when automatic is picked again', () => {
    expect(choiceFor('system', 'system_black')).toBe('system_black');
    expect(choiceFor('light', 'system_black')).toBe('light');
    expect(themeOption('system_black')).toBe('system');
  });
});
