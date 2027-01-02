// What the Account page shows about the login that is stored. No request goes to AO3.
import React from 'react';
import { act, create } from 'react-test-renderer';
import LoginScreen from '../../main/screens/more/LoginScreen';
import {
  deleteCredsPasswd,
  getCredsToken,
  setCredsPasswd,
  setLastLogin,
  setUsernameOnly,
} from '../../main/storage/Credentials';
import login, { endLoginWithoutToken, keepLogin, validateCookie } from '../../main/web/account/login';
import { logoutDone } from '../../main/web/account/logout';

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
jest.mock('../../main/storage/Credentials', () => ({
  deleteCredsPasswd: jest.fn(async () => {}),
  getCredsToken: jest.fn(),
  runAll: async steps => { for (const step of steps) await step(); },
  setCredsPasswd: jest.fn(async () => {}),
  setLastLogin: jest.fn(async () => {}),
  setUsernameOnly: jest.fn(async () => {}),
}));
jest.mock('../../main/utils/tablet', () => ({ column: null, IS_TABLET: false, get IS_MAC() { return mockMac; } }));
jest.mock('../../main/utils/tokens', () => ({ dialogShadow: {}, hairline: 1, radius: {} }));
jest.mock('../../main/utils/windowSize', () => ({ useTextScale: () => 1 }));
jest.mock('../../main/web/account/login', () => ({
  __esModule: true, default: jest.fn(), endLoginWithoutToken: jest.fn(async () => {}), keepLogin: jest.fn(async () => {}), validateCookie: jest.fn(),
}));
jest.mock('../../main/web/account/logout', () => ({ logout: jest.fn(), logoutDone: jest.fn(async () => {}) }));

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

test('what is left of a login without a token is ended where there is no login, and the form is shown in any case', async () => {
  validateCookie.mockImplementation(says(true));
  getCredsToken.mockImplementation(token);
  await shows();
  expect(endLoginWithoutToken).not.toHaveBeenCalled();
  getCredsToken.mockImplementation(none);
  expect(await shows()).toBe('the form');
  expect(endLoginWithoutToken).toHaveBeenCalledTimes(1);
  endLoginWithoutToken.mockRejectedValueOnce(new Error('refused'));
  expect(await shows()).toBe('the form');
});

// AO3 can take its time over a logout, and macOS asks the reader before the rest of one at the start.
test('opened while a logout is under way, it shows what is left after that', async () => {
  let done;
  logoutDone.mockReturnValueOnce(new Promise(resolve => (done = resolve)));
  getCredsToken.mockImplementation(token);
  validateCookie.mockImplementation(says(true));
  let tree;
  await act(async () => {
    tree = create(<LoginScreen route={{}} />);
  });
  expect(tree.root.findAllByProps({ children: 'screen_account_logout' }).length).toBe(0);
  getCredsToken.mockImplementation(none);
  await act(async () => done());
  expect(tree.root.findAllByType('TextInput').length).toBe(2);
  act(() => tree.unmount());
});

describe('logging in', () => {
  // Types a name and a password, asks for the password to be kept or not, and says what the page tells then.
  const logIn = async ({ keepPassword }) => {
    let tree;
    getCredsToken.mockImplementation(none);
    await act(async () => {
      tree = create(<LoginScreen route={{}} />);
    });
    const press = label => act(async () => {
      const text = tree.root.findAllByProps({ children: label }).at(-1);
      let node = text;
      while (!node.props.onPress) node = node.parent;
      await node.props.onPress();
    });
    const [name, password] = tree.root.findAllByType('TextInput');
    act(() => {
      name.props.onChangeText('reader');
      password.props.onChangeText('made up');
    });
    if (keepPassword) await press('screen_account_remember_password');
    await press('screen_account_login');
    const { title, message } = tree.root.findByType('CustomAlert').props;
    const canLogOut = tree.root.findAllByProps({ children: 'screen_account_logout' }).length > 0;
    act(() => tree.unmount());
    return { title, message, canLogOut };
  };
  const done = { title: 'general_success', message: 'screen_account_login_success', canLogOut: true };

  beforeEach(() => login.mockResolvedValue({ token: 'token', name: 'Reader_One' }));

  test('keeps the password when the reader asks for it', async () => {
    expect(await logIn({ keepPassword: true })).toEqual(done);
    expect(keepLogin).toHaveBeenCalledWith('token');
    // With the name that AO3 goes by.
    expect(setCredsPasswd).toHaveBeenCalledWith('Reader_One', 'made up');
    expect(deleteCredsPasswd).not.toHaveBeenCalled();
  });

  test('works also when the reader then says no to the fingerprint: only the password is not kept, nor an older one', async () => {
    setCredsPasswd.mockRejectedValueOnce(new Error('cancelled'));
    expect(await logIn({ keepPassword: true })).toEqual(done);
    expect(deleteCredsPasswd).toHaveBeenCalledTimes(1);
    expect(setUsernameOnly).toHaveBeenCalledWith('Reader_One');
    expect(setLastLogin).toHaveBeenCalledTimes(1);
  });

  test('works also when nothing of the name can be kept', async () => {
    setUsernameOnly.mockRejectedValueOnce(new Error('keychain'));
    expect(await logIn({ keepPassword: false })).toEqual(done);
  });

  test('fails when the login itself cannot be kept', async () => {
    keepLogin.mockRejectedValueOnce(new Error('refused'));
    expect(await logIn({ keepPassword: true })).toEqual({
      title: 'screen_account_login_failed', message: 'screen_account_login_failed_generic', canLogOut: false,
    });
    expect(setCredsPasswd).not.toHaveBeenCalled();
  });
});
