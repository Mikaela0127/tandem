// What the Account page shows about the login that is stored. No request goes to AO3.
import React from 'react';
import { act, create } from 'react-test-renderer';
import LoginScreen from '../../main/screens/more/LoginScreen';
import { getCredsToken } from '../../main/storage/Credentials';
import { validateCookie } from '../../main/web/account/login';

global.IS_REACT_ACT_ENVIRONMENT = true;

let mockMac = false;
jest.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Linking: {},
  ScrollView: 'ScrollView',
  StyleSheet: { create: styles => styles },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: key => key }) }));
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({}) }));
jest.mock('../../main/app', () => ({ AppContext: require('react').createContext({ currentTheme: {} }) }));
jest.mock('../../main/components/common/AppModal', () => 'Modal');
jest.mock('../../main/components/common/BackButton', () => 'BackButton');
jest.mock('../../main/components/CustomAlert', () => 'CustomAlert');
jest.mock('../../main/storage/Credentials', () => ({ getCredsToken: jest.fn() }));
jest.mock('../../main/utils/tablet', () => ({ column: null, IS_TABLET: false, get IS_MAC() { return mockMac; } }));
jest.mock('../../main/utils/tokens', () => ({ dialogShadow: {}, hairline: 1, radius: {} }));
jest.mock('../../main/utils/windowSize', () => ({ useTextScale: () => 1 }));
jest.mock('../../main/web/account/login', () => ({ __esModule: true, default: jest.fn(), validateCookie: jest.fn() }));
jest.mock('../../main/web/account/logout', () => ({ logout: jest.fn() }));

const refused = ({ orThrow } = {}) => (orThrow ? Promise.reject(new Error('refused')) : Promise.resolve(null));
const token = async () => 'made up';
const none = async () => null;
const offline = () => Promise.reject(new Error('offline'));
const says = answer => async () => answer;

beforeEach(() => {
  jest.clearAllMocks();
  mockMac = false;
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => console.error.mockRestore());

const shows = async () => {
  let tree;
  await act(async () => {
    tree = create(<LoginScreen route={{}} />);
  });
  const canLogOut = tree.root.findAllByProps({ children: 'screen_account_logout' }).length > 0;
  const form = tree.root.findAllByType('TextInput').length > 0;
  expect(form).toBe(!canLogOut);
  act(() => tree.unmount());
  return canLogOut ? 'log out' : 'the form';
};

test.each([
  ['a login', token, says(true), 'log out'],
  ['a login that AO3 has ended', token, says(false), 'the form'],
  ['a login, and a page that tells nothing', token, says(null), 'log out'],
  ['a login, offline', token, offline, 'log out'],
  ['no login', none, says(true), 'the form'],
])('%s', async (_name, stored, page, result) => {
  getCredsToken.mockImplementation(stored);
  validateCookie.mockImplementation(page);
  for (mockMac of [false, true]) expect(await shows()).toBe(result);
  expect(validateCookie.mock.calls).toEqual(stored === none ? [] : [['made up'], ['made up']]);
});

// The cookies can still hold a login, which only this page can end.
test.each([
  ['signed in', says(true), 'log out'],
  ['signed out', says(false), 'the form'],
  ['tells nothing', says(null), 'log out'],
  ['cannot be reached', offline, 'log out'],
])('a Mac whose reader has said no to the keychain, and AO3 %s', async (_name, page, result) => {
  mockMac = true;
  getCredsToken.mockImplementation(refused);
  validateCookie.mockImplementation(page);
  expect(await shows()).toBe(result);
  expect(validateCookie.mock.calls).toEqual([[null]]);
});

test('a phone whose store cannot be read shows the form, as before', async () => {
  getCredsToken.mockImplementation(refused);
  expect(await shows()).toBe('the form');
  expect(validateCookie).not.toHaveBeenCalled();
});
