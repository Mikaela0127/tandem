// What stands in place of the whole app when drawing a page has failed.
import React from 'react';
import { act, create } from 'react-test-renderer';
import { BackHandler, Platform } from 'react-native';
import { JSErrorScreen } from '../../main/screens/JSErrorScreen';

global.IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('react-native', () => ({
  BackHandler: { exitApp: jest.fn() },
  Button: 'Button',
  Linking: {},
  Platform: { OS: 'ios', select: options => options.default },
  ScrollView: 'ScrollView',
  StyleSheet: { create: styles => styles, hairlineWidth: 1 },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));
jest.mock('@react-native-clipboard/clipboard', () => ({ setString: jest.fn() }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: key => key }) }));
jest.mock('../../main/app', () => ({ AppContext: require('react').createContext({ currentTheme: {} }), navigationRef: {} }));

const Broken = () => { throw new Error('broken'); };

afterEach(() => jest.restoreAllMocks());

// React Native's exitApp does nothing on an iPhone, an iPad or a Mac.
test.each([['ios', 0], ['android', 1]])('offers to close the app only where that works: %s', (os, times) => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  Platform.OS = os;
  let page;
  act(() => { page = create(<JSErrorScreen><Broken /></JSErrorScreen>); });
  const close = page.root.findAllByProps({ title: 'screen_js_error_close' });
  expect(close).toHaveLength(times);
  close.forEach(button => button.props.onClick());
  expect(BackHandler.exitApp).toHaveBeenCalledTimes(times);
  expect(page.root.findAllByProps({ title: 'screen_js_error_recover' })).toHaveLength(1);
  act(() => page.unmount());
});
