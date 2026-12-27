// Shape, depth and type tokens of the house style. Use them by role; a component
// never invents its own radius or shadow. Colours are in themes.jsx.
import { Platform, StyleSheet } from 'react-native';

export const radius = {
  surface: 16, // cards, dialogs
  panel: 14, // menus, blocks inside a card
  control: 14, // track of a segmented control
  controlInner: 11, // its selection, buttons, inputs
  inset: 10, // notices, list rows
  icon: 8, // small images
  cell: 6, // calendar cells
  pill: 999, // chips, tags
};

export const hairline = StyleSheet.hairlineWidth;

// Only the segmented selection, menus and dialogs cast a shadow.
export const controlShadow = {
  shadowColor: '#1c2436',
  shadowOffset: { width: 0, height: 1 },
  shadowOpacity: 0.12,
  shadowRadius: 4,
  // On Android 9 React Native draws a raised view over all beside it, here over the label of the option.
  elevation: Platform.Version === 28 ? 0 : 1,
};

// Dialogs, sheets and menus: the shadow, and the dimmed page behind them.
export const dialogShadow = {
  shadowColor: '#0b1020',
  shadowOffset: { width: 0, height: 8 },
  shadowOpacity: 0.22,
  shadowRadius: 24,
  elevation: 12,
};
export const backdropColor = 'rgba(11, 16, 32, 0.45)';

// Props of every system switch: <Switch {...switchColors(theme)} />.
export const switchColors = theme => ({
  trackColor: { false: theme.switchOff, true: theme.accentFill },
  thumbColor: '#ffffff',
  ios_backgroundColor: theme.switchOff,
});

// Numbers and small labels. Names and sentences keep the system sans-serif.
export const mono = {
  fontFamily: Platform.select({ ios: 'ui-monospace', default: 'monospace' }),
  fontVariant: ['tabular-nums'],
};
