// The login: the token lies in the keychain and the session in the cookies. The secrets here are made up.
import CookieManager from '@react-native-cookies/cookies';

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
    clearAll: jest.fn(),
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
  CookieManager.clearAll.mockImplementation(async () => mockOrder.push('clear the cookies'));
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => console.error.mockRestore());

describe('a login whose token the keychain does not take', () => {
  test('on a Mac leaves nobody signed in', async () => {
    mockKeychain.refuses = true;
    await expect(load({ mac: true }).setCredsToken('made up')).rejects.toThrow('refused');
    // Both stores of iOS.
    expect(mockOrder).toEqual(['set the cookie', 'save the token', 'clear the cookies', 'clear the cookies']);
  });

  test('on a Mac whose cookies cannot be cleared says why the login failed', async () => {
    mockKeychain.refuses = true;
    const { setCredsToken } = load({ mac: true });
    CookieManager.clearAll.mockRejectedValue(new Error('cookies'));
    await expect(setCredsToken('made up')).rejects.toThrow('refused');
  });

  test('on a phone or tablet it stays as it was', async () => {
    mockKeychain.refuses = true;
    await expect(load().setCredsToken('made up')).rejects.toThrow('refused');
    expect(mockOrder).toEqual(['set the cookie', 'save the token']);
  });
});

test('a login that is kept clears no cookie', async () => {
  await load({ mac: true }).setCredsToken('made up');
  expect(mockOrder).toEqual(['set the cookie', 'save the token']);
});

test('a token that cannot be read is told apart from none, for those who ask', async () => {
  const { getCredsToken } = load();
  expect(await getCredsToken({ orThrow: true })).toBeNull();
  mockKeychain.refuses = true;
  expect(await getCredsToken()).toBeNull();
  await expect(getCredsToken({ orThrow: true })).rejects.toThrow('refused');
});

// macOS can ask about the keychain, and the reader can end the app before the answer.
test('a logout clears the cookies before it goes to the keychain', async () => {
  await load({ mac: true }).deleteCredsToken();
  expect(mockOrder).toEqual(['clear the cookies', 'clear the cookies', 'delete the token']);
});

test('a logout deletes the token also when the cookies cannot be cleared', async () => {
  const { deleteCredsToken } = load();
  CookieManager.clearAll.mockRejectedValue(new Error('cookies'));
  await expect(deleteCredsToken()).rejects.toThrow('cookies');
  expect(mockOrder).toEqual(['delete the token']);
});
