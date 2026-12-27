// The app's short notices: all kinds look alike and are read out, also the one about a pause of AO3.
import React from 'react';
import { act, create } from 'react-test-renderer';
import CustomToast from '../../main/components/common/CustomToast';

jest.mock('react-native', () => ({
  AccessibilityInfo: {},
  Platform: { OS: 'android', select: options => options.default },
  StyleSheet: { create: styles => styles, hairlineWidth: 1 },
}));
jest.mock('react-native-safe-area-context', () => ({ initialWindowMetrics: null }));
jest.mock('../../main/utils/tablet', () => ({ IS_TABLET: false }));
jest.mock('react-native-toast-message', () => ({
  __esModule: true,
  default: 'Toast',
  BaseToast: 'BaseToast',
  ErrorToast: 'ErrorToast',
  InfoToast: 'InfoToast',
}));

global.IS_REACT_ACT_ENVIRONMENT = true;

const THEME = {
  cardBackground: '#111', textColor: '#eee', secondaryTextColor: '#aaa', borderColor: '#333',
  primaryColor: 'blue', successColor: 'green', warningTextColor: 'red',
};

test.each([['success', 'green'], ['error', 'red'], ['info', 'blue']])('%s: in the theme, whole and read out', (kind, edge) => {
  let tree;
  act(() => { tree = create(<CustomToast currentTheme={THEME} />); });
  const { props } = tree.root.findByType('Toast').props.config[kind]({ text1: 'A pause', text2: 'About 5 minutes' });
  expect(props).toMatchObject({
    text1: 'A pause',
    text2: 'About 5 minutes',
    text2NumberOfLines: 3,
    text2Style: { color: '#aaa', fontSize: 14 },
    touchableContainerProps: { accessibilityRole: 'alert', accessibilityLiveRegion: 'polite' },
  });
  expect(props.style).toMatchObject({ backgroundColor: '#111', borderLeftColor: edge });
  act(() => tree.unmount());
});
