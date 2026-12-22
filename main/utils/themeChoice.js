// The theme setting is a choice, not always a theme: "Automatic" follows the phone. It is
// stored with what it uses in dark mode, `system` (dark) or `system_black` (black).
import { themes } from './themes';

export const AUTOMATIC = 'system';
export const AUTOMATIC_BLACK = 'system_black';

export const isAutomatic = choice => choice === AUTOMATIC || choice === AUTOMATIC_BLACK;

/** The theme to draw with. `scheme` is the phone's, from useColorScheme(). */
export function themeFor(choice, scheme) {
  if (isAutomatic(choice)) {
    if (scheme !== 'dark') return themes.light;
    return choice === AUTOMATIC_BLACK ? themes.black : themes.dark;
  }
  return themes[choice] ?? themes.light;
}

/** What the system's own controls should use: 'unspecified' follows the phone. */
export const schemeFor = choice =>
  isAutomatic(choice) ? 'unspecified' : themeFor(choice) === themes.light ? 'light' : 'dark';

/** The option of the theme control that shows as selected. */
export const themeOption = choice => (isAutomatic(choice) ? AUTOMATIC : themes[choice] ? choice : 'light');

/** The choice to store when an option is picked. Whoever uses black keeps it at night. */
export function choiceFor(option, current) {
  if (option !== AUTOMATIC) return option;
  if (isAutomatic(current)) return current;
  return current === 'black' ? AUTOMATIC_BLACK : AUTOMATIC;
}

/** Options of the theme control, for `Segmented`. */
export const themeOptions = t => [
  { value: AUTOMATIC, label: t('screen_preferences_label_theme_system') },
  { value: 'light', label: t('screen_preferences_label_theme_light') },
  { value: 'dark', label: t('screen_preferences_label_theme_dark') },
  { value: 'black', label: t('screen_preferences_label_theme_black') },
];
