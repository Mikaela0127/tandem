// The login: the token lies in the keychain and the session in the cookies. The secrets here are made up.
import CookieManager from '@react-native-cookies/cookies';
import { Platform } from 'react-native';

const mockOrder = [];
const mockKeychain = { refuses: false };
jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
jest.mock('i18next', () => ({ t: key => key }));
jest.mock('../../main/storage/keychain', () => {
  const step = name =>
    jest.fn(async () => {
      mockOrder.push(name);
      if (mockKeychain.refuses) throw new Error('refused');
      return false;
    });
  return {
    ACCESS_CONTROL: {},
    getGenericPassword: step('read'),
    setGenericPassword: step('save the token'),
    resetGenericPassword: step('delete the token'),
  };
});
jest.mock('@react-native-cookies/cookies', () => ({
  __esModule: true,
  default: {
    set: jest.fn(async () => mockOrder.push('set the cookie')),
    clearAll: jest.fn(async () => mockOrder.push('clear the cookies')),
    flush: jest.fn(async () => {}),
  },
}));

// Whether this is a Mac is read once, when the app starts.
const load = ({ mac = false } = {}) => {
  let credentials;
  jest.isolateModules(() => {
    jest.doMock('../../main/utils/tablet', () => ({ IS_MAC: mac }));
    credentials = require('../../main/storage/Credentials');
  });
  return credentials;
};

beforeEach(() => {
  jest.clearAllMocks();
  mockOrder.length = 0;
  mockKeychain.refuses = false;
  Platform.OS = 'ios';
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => console.error.mockRestore());

// macOS can ask about the keychain, and the reader can end the app before the answer.
test('a logout clears the cookies before it goes to the keychain', async () => {
  await load({ mac: true }).deleteCredsToken();
  expect(mockOrder).toEqual(['clear the cookies', 'clear the cookies', 'delete the token']);
});

test('a logout deletes the token also when the cookies cannot be cleared', async () => {
  const { deleteCredsToken } = load();
  require('@react-native-cookies/cookies').default.clearAll.mockRejectedValue(new Error('cookies'));
  await expect(deleteCredsToken()).rejects.toThrow('cookies');
  expect(mockOrder).toEqual(['delete the token']);
});
