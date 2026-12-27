// The papers of the reader: what stands behind the text, with the colours that go with it. Each is a
// whole theme, for the bars, sheets and panels too.
import { themes } from '../utils/themes';

const paper = (
  base,
  { background, card, control, border, text, secondary, accent, warning = base.warningTextColor, selected, switchOff },
) => ({
  ...base,
  backgroundColor: background,
  headerBackground: background,
  cardBackground: card,
  inputBackground: control,
  buttonBackground: control,
  tagBackground: control,
  controlSelected: selected,
  borderColor: border,
  textColor: text,
  tagTextColor: text,
  secondaryTextColor: secondary,
  placeholderColor: secondary,
  iconColor: secondary,
  primaryColor: accent,
  warningTextColor: warning,
  switchOff,
});

// By the names that readerSettings.js stores; 'app' is none of them.
export const papers = {
  white: paper(themes.light, {
    background: '#ffffff',
    card: '#ffffff',
    control: '#f1f3f6',
    border: '#e3e5ea',
    text: '#1b2640',
    secondary: '#5c6172',
    accent: '#8a4f00',
    selected: '#ffffff',
    switchOff: '#8a8f9d',
  }),
  cream: themes.light,
  parchment: paper(themes.light, {
    background: '#f1e3c6',
    card: '#f8eed8',
    control: '#e8d8b6',
    border: '#dccba6',
    text: '#3b2e1e',
    secondary: '#645238',
    accent: '#7a4300',
    selected: '#f8eed8',
    switchOff: '#83775f',
  }),
  green: paper(themes.light, {
    background: '#dcead5',
    card: '#e8f2e2',
    control: '#cfe0c7',
    border: '#c3d5ba',
    text: '#1f3024',
    secondary: '#4a5a4c',
    accent: '#6b4300',
    selected: '#e8f2e2',
    switchOff: '#6f7d6d',
  }),
  grey: paper(themes.dark, {
    background: '#3a3d42',
    card: '#42464c',
    control: '#474b51',
    border: '#52565d',
    text: '#e8e6e1',
    secondary: '#bdbec2',
    accent: '#f3b155',
    warning: '#ecaeae',
    selected: '#5d6168',
    switchOff: '#90949c',
  }),
  night: themes.dark,
  black: themes.black,
};

/** Which of the two choices counts now: the light theme of the app has its own paper. */
export const paperSetting = appTheme => (appTheme.name === 'light' ? 'paperLight' : 'paperDark');

/** The theme of the reader, always the same object for the same paper: the app's own by default. */
export const readerTheme = (appTheme, settings) => papers[settings[paperSetting(appTheme)]] ?? appTheme;
