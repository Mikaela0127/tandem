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
    setFromResponse: jest.fn(async () => mockOrder.push('set the cookie')),
    clearAll: jest.fn(),
    flush: jest.fn(async () => {}),
  },
}));

const { deleteCredsToken, getCredsPasswd, getCredsToken, getUsername, setCredsToken } = require('../../main/storage/Credentials');
const { getGenericPassword } = require('../../main/storage/keychain');

beforeEach(() => {
  jest.clearAllMocks();
  mockOrder.length = 0;
  mockKeychain.refuses = false;
  CookieManager.clearAll.mockImplementation(async () => mockOrder.push('clear the cookies'));
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => console.error.mockRestore());

describe('a login whose token the keychain does not take', () => {
  test('leaves nobody signed in', async () => {
    mockKeychain.refuses = true;
    await expect(setCredsToken('made up')).rejects.toThrow('refused');
    // Both stores of iOS.
    expect(mockOrder).toEqual(['set the cookie', 'save the token', 'clear the cookies', 'clear the cookies']);
  });

  test('says why it failed also when the cookies cannot be cleared', async () => {
    mockKeychain.refuses = true;
    CookieManager.clearAll.mockRejectedValue(new Error('cookies'));
    await expect(setCredsToken('made up')).rejects.toThrow('refused');
  });
});

test('a login that is kept clears no cookie', async () => {
  await setCredsToken('made up');
  expect(mockOrder).toEqual(['set the cookie', 'save the token']);
});

test('a token that cannot be read is told apart from none, for those who ask', async () => {
  expect(await getCredsToken({ orThrow: true })).toBeNull();
  mockKeychain.refuses = true;
  expect(await getCredsToken()).toBeNull();
  await expect(getCredsToken({ orThrow: true })).rejects.toThrow('refused');
});

// The name can be an e-mail address, as earlier versions kept what was typed.
test('neither the name nor a secret is written to the log', async () => {
  const log = jest.spyOn(console, 'log').mockImplementation(() => {});
  getGenericPassword.mockResolvedValue({ username: 'reader@example.org', password: 'made up' });
  expect(await getUsername()).toBe('reader@example.org');
  expect((await getCredsPasswd()).password).toBe('made up');
  expect(await getCredsToken()).toBe('made up');
  expect(log.mock.calls.flat().join()).not.toMatch(/reader@|made up/);
  log.mockRestore();
});

// macOS can ask about the keychain, and the reader can end the app before the answer.
test('a logout clears the cookies before it goes to the keychain', async () => {
  await deleteCredsToken();
  expect(mockOrder).toEqual(['clear the cookies', 'clear the cookies', 'delete the token']);
});

test('a logout deletes the token also when the cookies cannot be cleared', async () => {
  CookieManager.clearAll.mockRejectedValue(new Error('cookies'));
  await expect(deleteCredsToken()).rejects.toThrow('cookies');
  expect(mockOrder).toEqual(['delete the token']);
});
