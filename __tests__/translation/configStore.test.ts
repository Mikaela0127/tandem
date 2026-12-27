// configStore.ts changes when the saved settings cannot be read. The keys here are fake
// strings; no real key is ever used in tests.

const mockItems = new Map<string, { username: string; password: string }>();

jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
jest.mock('react-native-keychain', () => ({
  ACCESSIBLE: { WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'AccessibleWhenUnlockedThisDeviceOnly' },
  STORAGE_TYPE: { AES_GCM_NO_AUTH: 'KeystoreAESGCM_NoAuth' },
  setGenericPassword: jest.fn(async (username: string, password: string, options: { service: string }) => {
    mockItems.set(options.service, { username, password });
    return { service: options.service, storage: 'x' };
  }),
  getGenericPassword: jest.fn(async (options: { service: string }) => {
    const item = mockItems.get(options.service);
    return item ? { ...item, service: options.service } : false;
  }),
  resetGenericPassword: jest.fn(async (options: { service: string }) => mockItems.delete(options.service)),
  getAllGenericPasswordServices: jest.fn(async () => [...mockItems.keys()]),
}));

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  _resetForTests,
  deleteProviderConfig,
  DEVICE_ONLY_STORAGE_KEYS,
  INSTALL_MARKER_KEY,
  saveProviderConfig,
  setActiveConfig,
  setTargetLang,
  TRANSLATION_SETTINGS_KEY,
} from '../../main/translation/configStore';
import { saveKey } from '../../main/translation/keys';
import { ProviderConfig, TranslationError } from '../../main/translation/providers/types';

const FAKE_KEY = 'sk-test-fake-key-0123456789abcdef';
const groq: ProviderConfig = { id: 'groq-1', presetId: 'groq', model: 'openai/gpt-oss-120b' };

// From a newer version of the app: parseSettings cannot read it.
const NEWER = JSON.stringify({ version: 2, configs: [{ ...groq, extra: true }], activeId: 'groq-1' });

beforeEach(async () => {
  mockItems.clear();
  await AsyncStorage.clear();
  _resetForTests();
});

async function expectUnreadable(p: Promise<unknown>) {
  const e = await p.then(
    () => null,
    (err: unknown) => err,
  );
  expect(e).toBeInstanceOf(TranslationError);
  expect((e as TranslationError).kind).toBe('bad_request');
  expect((e as TranslationError).providerMessage).toBe('Saved translation settings cannot be read');
}

describe.each([
  ['a newer version', NEWER],
  ['corrupt JSON', '{"version":1,'],
  ['no configuration list', '{"version":1,"configs":{}}'],
])('settings from %s', (_name, stored) => {
  beforeEach(async () => {
    await AsyncStorage.setItem(INSTALL_MARKER_KEY, '1');
    await AsyncStorage.setItem(TRANSLATION_SETTINGS_KEY, stored);
    await saveKey(groq, FAKE_KEY);
  });

  test.each([
    ['saveProviderConfig', () => saveProviderConfig({ ...groq, id: 'groq-2' }, { key: FAKE_KEY })],
    ['saveProviderConfig with a key removal', () => saveProviderConfig(groq, { key: null })],
    ['deleteProviderConfig', () => deleteProviderConfig('groq-1')],
    ['setActiveConfig(null)', () => setActiveConfig(null)],
    ['setTargetLang', () => setTargetLang('zh-Hant')],
  ])('%s refuses and changes nothing', async (_op, run) => {
    await expectUnreadable(run());
    expect(await AsyncStorage.getItem(TRANSLATION_SETTINGS_KEY)).toBe(stored);
    expect([...mockItems.keys()]).toEqual(['tandem.translation.groq-1']);
  });
});

test('readable settings still change as before', async () => {
  await saveProviderConfig(groq, { key: FAKE_KEY });
  await setTargetLang('zh-Hant');
  await setActiveConfig(null);
  await deleteProviderConfig('groq-1');
  expect(JSON.parse((await AsyncStorage.getItem(TRANSLATION_SETTINGS_KEY)) as string)).toEqual({
    version: 1,
    configs: [],
    activeId: null,
    target: 'zh-Hant',
  });
  expect(mockItems.size).toBe(0);
});

test('backups leave out the translation settings, the install marker, the mark of a logout and the stopped chapters', () => {
  expect([...DEVICE_ONLY_STORAGE_KEYS].sort()).toEqual([
    'CookieSweepPending',
    'TranslationInstallMarker',
    'TranslationSettings',
    'TranslationStopped',
  ]);
});
