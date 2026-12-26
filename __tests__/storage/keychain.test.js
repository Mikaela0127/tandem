// The Mac's own store has the interface of react-native-keychain. The secrets here are made up.
const load = platform => {
  const items = new Map();
  const native = {
    set: jest.fn(async (service, username, password, guarded) => {
      items.set(service, { username, password, guarded });
    }),
    get: jest.fn(async service => {
      const item = items.get(service);
      return item ? { username: item.username, password: item.password } : null;
    }),
    remove: jest.fn(async service => {
      items.delete(service);
    }),
    services: jest.fn(async () => [...items.keys()]),
  };
  const ofPackage = {
    ACCESS_CONTROL: { BIOMETRY_ANY_OR_DEVICE_PASSCODE: 'either' },
    ACCESSIBLE: { WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'here' },
    STORAGE_TYPE: { AES_GCM_NO_AUTH: 'aes' },
    setGenericPassword: jest.fn(),
    getGenericPassword: jest.fn(),
    hasGenericPassword: jest.fn(),
    resetGenericPassword: jest.fn(),
    getAllGenericPasswordServices: jest.fn(),
  };
  let keychain;
  jest.isolateModules(() => {
    jest.doMock('react-native', () => ({ Platform: platform, NativeModules: { MacKeychain: native } }));
    jest.doMock('react-native-keychain', () => ofPackage);
    keychain = require('../../main/storage/keychain');
  });
  return { keychain, native, ofPackage, items };
};
afterEach(() => {
  jest.dontMock('react-native');
  jest.dontMock('react-native-keychain');
});

const MAC = { OS: 'ios', isPad: true, isMacCatalyst: true };

describe('on a Mac', () => {
  test('saves, finds, lists and deletes as the package does', async () => {
    const { keychain, ofPackage } = load(MAC);
    expect(await keychain.getGenericPassword({ service: 'one' })).toBe(false);
    expect(await keychain.setGenericPassword('user', 'made up', { service: 'one', accessible: 'here' })).toMatchObject({
      service: 'one',
    });
    expect(await keychain.getGenericPassword({ service: 'one' })).toMatchObject({
      username: 'user',
      password: 'made up',
      service: 'one',
    });
    expect(await keychain.hasGenericPassword({ service: 'one' })).toBe(true);
    expect(await keychain.hasGenericPassword({ service: 'two' })).toBe(false);
    expect(await keychain.getAllGenericPasswordServices({ skipUIAuth: true })).toEqual(['one']);
    expect(await keychain.resetGenericPassword({ service: 'one' })).toBe(true);
    expect(await keychain.getGenericPassword({ service: 'one' })).toBe(false);
    for (const used of Object.values(ofPackage)) {
      if (typeof used === 'function') expect(used).not.toHaveBeenCalled();
    }
  });

  test('a password saved for Touch ID is kept as one, and is asked for with its reason', async () => {
    const { keychain, native, items } = load(MAC);
    await keychain.setGenericPassword('user', 'made up', {
      service: 'login',
      accessControl: keychain.ACCESS_CONTROL.BIOMETRY_ANY_OR_DEVICE_PASSCODE,
    });
    await keychain.setGenericPassword('user', 'made up', { service: 'name' });
    expect(items.get('login').guarded).toBe(true);
    expect(items.get('name').guarded).toBe(false);
    await keychain.getGenericPassword({ service: 'login', authenticationPrompt: { title: 'Sign in' } });
    expect(native.get).toHaveBeenLastCalledWith('login', 'sign in');
  });

  test('of the reads, only the list of all secrets asks macOS again after a No', async () => {
    const { keychain, native } = load(MAC);
    await keychain.hasGenericPassword({ service: 'one' });
    expect(native.services).toHaveBeenLastCalledWith(false);
    await keychain.getAllGenericPasswordServices({ skipUIAuth: true });
    expect(native.services).toHaveBeenLastCalledWith(true);
  });

  test('a refusal of the keychain reaches the caller', async () => {
    const { keychain, native } = load(MAC);
    for (const call of ['get', 'set', 'remove', 'services']) native[call].mockRejectedValue(new Error('refused'));
    await expect(keychain.getGenericPassword({ service: 'one' })).rejects.toThrow('refused');
    await expect(keychain.setGenericPassword('user', 'made up', { service: 'one' })).rejects.toThrow('refused');
    await expect(keychain.resetGenericPassword({ service: 'one' })).rejects.toThrow('refused');
    await expect(keychain.getAllGenericPasswordServices()).rejects.toThrow('refused');
    await expect(keychain.hasGenericPassword({ service: 'one' })).rejects.toThrow('refused');
  });
});

test.each([
  ['iPhone', { OS: 'ios', isPad: false }],
  ['iPad', { OS: 'ios', isPad: true, isMacCatalyst: false }],
])('an %s has the functions of the package itself', (_name, platform) => {
  const { keychain, ofPackage } = load(platform);
  for (const [name, own] of Object.entries(ofPackage)) expect(keychain[name]).toBe(own);
});
