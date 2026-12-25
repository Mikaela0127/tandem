// keys.ts and configStore.ts against an in-memory keychain and AsyncStorage.
// The keys here are fake strings; no real key is ever used in tests.

type Item = { username: string; password: string; options: Record<string, unknown> };

const mockKeychain = {
  items: new Map<string, Item>(),
  failNext: '' as '' | 'set' | 'get' | 'reset' | 'list',
  calls: [] as string[],
};

jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
jest.mock('react-native-keychain', () => ({
  ACCESSIBLE: { WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'AccessibleWhenUnlockedThisDeviceOnly' },
  STORAGE_TYPE: { AES_GCM_NO_AUTH: 'KeystoreAESGCM_NoAuth' },
  setGenericPassword: jest.fn(async (username: string, password: string, options: Record<string, unknown>) => {
    mockKeychain.calls.push(`set ${options.service}`);
    if (mockKeychain.failNext === 'set') {
      mockKeychain.failNext = '';
      throw new Error('native failure with secret-ish text');
    }
    mockKeychain.items.set(String(options.service), { username, password, options });
    return { service: options.service, storage: 'x' };
  }),
  getGenericPassword: jest.fn(async (options: { service: string }) => {
    if (mockKeychain.failNext === 'get') {
      mockKeychain.failNext = '';
      throw new Error('locked');
    }
    const item = mockKeychain.items.get(options.service);
    return item ? { username: item.username, password: item.password, service: options.service } : false;
  }),
  resetGenericPassword: jest.fn(async (options: { service: string }) => {
    mockKeychain.calls.push(`reset ${options.service}`);
    if (mockKeychain.failNext === 'reset') {
      mockKeychain.failNext = '';
      throw new Error('reset failed');
    }
    return mockKeychain.items.delete(options.service);
  }),
  getAllGenericPasswordServices: jest.fn(async () => {
    if (mockKeychain.failNext === 'list') {
      mockKeychain.failNext = '';
      throw new Error('list failed');
    }
    return [...mockKeychain.items.keys()];
  }),
}));

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  _resetForTests,
  deleteProviderConfig,
  initTranslationKeys,
  INSTALL_MARKER_KEY,
  loadTranslationSettings,
  newConfigId,
  parseSettings,
  sanitizeConfig,
  saveProviderConfig,
  setActiveConfig,
  setTargetLang,
  TRANSLATION_SETTINGS_KEY,
} from '../../main/translation/configStore';
import {
  bindingFor,
  deleteKey,
  hasKey,
  KEY_SERVICE_PREFIX,
  listKeyConfigIds,
  normalizeKey,
  readKey,
  saveKey,
  serviceFor,
} from '../../main/translation/keys';
import { ProviderConfig, TranslationError } from '../../main/translation/providers/types';

const FAKE_KEY = 'sk-test-fake-key-0123456789abcdef';
const OTHER_FAKE_KEY = 'gsk_test_other_fake_key_987654321';
const CF_ACCOUNT = '0123456789abcdef0123456789abcdef';

const groq = (over: Partial<ProviderConfig> = {}): ProviderConfig => ({
  id: 'groq-1',
  presetId: 'groq',
  model: 'openai/gpt-oss-120b',
  ...over,
});

beforeEach(async () => {
  mockKeychain.items.clear();
  mockKeychain.failNext = '';
  mockKeychain.calls = [];
  await AsyncStorage.clear();
  _resetForTests();
});

async function expectAuthError(p: Promise<unknown>, message: string) {
  const e = await p.then(
    () => null,
    (err: unknown) => err,
  );
  expect(e).toBeInstanceOf(TranslationError);
  expect((e as TranslationError).kind).toBe('auth');
  expect((e as TranslationError).providerMessage).toBe(message);
  expect(String((e as Error).message) + String((e as TranslationError).providerMessage)).not.toContain(FAKE_KEY);
}

describe('keys.ts', () => {
  test('service names: prefix plus a checked id', () => {
    expect(serviceFor('groq-1')).toBe('tandem.translation.groq-1');
    for (const bad of ['', 'Groq', '../x', 'creds_passwd', 'a b', '-x', 'x'.repeat(65)]) {
      expect(() => serviceFor(bad)).toThrow(TranslationError);
    }
  });

  test('binding is the preset and the resolved base URL; none for on-device or a bad URL', () => {
    expect(bindingFor(groq())).toBe('v1 groq https://api.groq.com/openai/v1');
    expect(bindingFor(groq({ baseUrl: 'https://proxy.example.com/v1/' }))).toBe('v1 groq https://proxy.example.com/v1');
    expect(bindingFor({ id: 'cf', presetId: 'cloudflare', model: 'x', values: { accountId: CF_ACCOUNT } })).toBe(
      `v1 cloudflare https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT}/ai/v1`,
    );
    expect(bindingFor({ id: 'od', presetId: 'on-device', model: 'default' })).toBeNull();
    expect(bindingFor(groq({ baseUrl: 'http://api.groq.com' }))).toBeNull();
    expect(bindingFor(groq({ presetId: 'nope' }))).toBeNull();
  });

  test('normalizeKey trims and refuses control or non-ASCII characters without echoing the key', () => {
    expect(normalizeKey(`  ${FAKE_KEY}\n`)).toBe(FAKE_KEY);
    for (const bad of ['', '   ', `${FAKE_KEY}​`, `sk-a\nb`, `ключ-${FAKE_KEY}`, 'x'.repeat(4097)]) {
      let err: unknown;
      try {
        normalizeKey(bad);
      } catch (e) {
        err = e;
      }
      expect(err).toBeInstanceOf(TranslationError);
      expect(JSON.stringify(err) + String(err)).not.toContain(FAKE_KEY);
    }
  });

  test('saveKey stores with this-device-only, no-sync options and the binding as username', async () => {
    await saveKey(groq(), FAKE_KEY);
    const item = mockKeychain.items.get('tandem.translation.groq-1')!;
    expect(item.password).toBe(FAKE_KEY);
    expect(item.username).toBe('v1 groq https://api.groq.com/openai/v1');
    expect(item.options).toMatchObject({
      service: 'tandem.translation.groq-1',
      accessible: 'AccessibleWhenUnlockedThisDeviceOnly',
      storage: 'KeystoreAESGCM_NoAuth',
    });
    // react-native-keychain's iOS code treats any cloudSync value, false included, as
    // "sync to iCloud", so the option must be absent.
    expect('cloudSync' in item.options).toBe(false);
  });

  test('saveKey refuses on-device and replaces native errors with a fixed message', async () => {
    await expectAuthError(saveKey({ id: 'od', presetId: 'on-device', model: 'default' }, FAKE_KEY), 'This provider does not use a key');
    mockKeychain.failNext = 'set';
    await expectAuthError(saveKey(groq(), FAKE_KEY), 'The key could not be saved');
  });

  test('readKey returns the key only for the endpoint it was saved for', async () => {
    await saveKey(groq(), FAKE_KEY);
    expect(await readKey(groq())).toBe(FAKE_KEY);
    expect(await hasKey(groq())).toBe(true);
    // Same id, different host: refused. Neither call deletes the item: they may run
    // with a stale config, and deleting is configStore's job.
    expect(await hasKey(groq({ baseUrl: 'https://evil.example.com/v1' }))).toBe(false);
    expect(await readKey(groq({ baseUrl: 'https://evil.example.com/v1' }))).toBe('');
    expect(mockKeychain.items.size).toBe(1);
    expect(await readKey(groq())).toBe(FAKE_KEY);
  });

  test('readKey refuses after a preset change, a path change, or a URL field change', async () => {
    const cf = { id: 'cf-1', presetId: 'cloudflare', model: '@cf/zai-org/glm-4.7-flash', values: { accountId: CF_ACCOUNT } };
    await saveKey(cf, FAKE_KEY);
    expect(await readKey({ ...cf, values: { accountId: 'f'.repeat(32) } })).toBe('');
    await saveKey(groq(), FAKE_KEY);
    expect(await readKey(groq({ presetId: 'openai' }))).toBe('');
    await saveKey(groq(), FAKE_KEY);
    expect(await readKey(groq({ baseUrl: 'https://api.groq.com/openai/v2' }))).toBe('');
  });

  test('readKey: no item is an empty key; a keychain failure is a fixed auth error', async () => {
    expect(await readKey(groq())).toBe('');
    mockKeychain.failNext = 'get';
    await expectAuthError(readKey(groq()), 'The API key could not be read');
  });

  test('listKeyConfigIds only returns this app\'s translation items', async () => {
    mockKeychain.items.set('creds_passwd', { username: 'u', password: 'p', options: {} });
    mockKeychain.items.set('tandem.translation.', { username: 'u', password: 'p', options: {} });
    mockKeychain.items.set('tandem.translation.Bad ID', { username: 'u', password: 'p', options: {} });
    await saveKey(groq(), FAKE_KEY);
    expect(await listKeyConfigIds()).toEqual(['groq-1']);
    await deleteKey('groq-1');
    expect(await listKeyConfigIds()).toEqual([]);
    expect(mockKeychain.items.has('creds_passwd')).toBe(true);
  });
});

describe('configStore.ts', () => {
  test('sanitizeConfig keeps known fields of the right type only', () => {
    expect(sanitizeConfig({ id: 'x', presetId: 'groq', model: 'm', evil: 1, apiKey: FAKE_KEY })).toEqual({
      id: 'x',
      presetId: 'groq',
      model: 'm',
    });
    expect(sanitizeConfig({ id: 'X', presetId: 'groq', model: 'm' })).toBeNull();
    expect(sanitizeConfig({ id: 'x', presetId: 'groq', model: 'bad model' })).toBeNull();
    const full = sanitizeConfig({
      id: 'x',
      presetId: 'groq',
      model: 'm',
      baseUrl: ' https://a.example.com ',
      values: { a: 'b', n: 3 },
      extraHeaders: { 'X-A': 'b' },
      temperature: 0.3,
      limits: { concurrency: 2, rpm: 'x' },
      instructions: `  ${'y'.repeat(3000)}  `,
      allowCellular: true,
    })!;
    expect(full.baseUrl).toBe('https://a.example.com');
    expect(full.values).toEqual({ a: 'b' });
    expect(full.limits).toEqual({ concurrency: 2 });
    expect(full.instructions).toHaveLength(2000);
    expect(full.allowCellular).toBe(true);
  });

  test('parseSettings: missing is empty and ok; garbage is not ok', () => {
    expect(parseSettings(null)).toEqual({ settings: { version: 1, configs: [], activeId: null, target: 'zh-Hans' }, ok: true });
    expect(parseSettings('{').ok).toBe(false);
    expect(parseSettings('{"version":2,"configs":[]}').ok).toBe(false);
    const parsed = parseSettings(
      JSON.stringify({
        version: 1,
        target: 'zh-Hant',
        activeId: 'gone',
        configs: [groq(), groq(), { id: 'bad id' }],
      }),
    );
    expect(parsed.ok).toBe(true);
    expect(parsed.settings.configs).toEqual([groq()]);
    expect(parsed.settings.activeId).toBeNull();
    expect(parsed.settings.target).toBe('zh-Hant');
  });

  test('newConfigId fits the keychain id pattern', () => {
    const id = newConfigId('on-device', 1766000000000, 0.5);
    expect(id).toMatch(/^on-device-[a-z0-9]+$/);
    expect(() => serviceFor(id)).not.toThrow();
    expect(() => serviceFor(newConfigId('Weird Preset!!', 1, 0.99))).not.toThrow();
  });

  test('first launch of an install deletes leftover translation keys, not other items', async () => {
    mockKeychain.items.set('tandem.translation.old-1', { username: 'v1 groq https://x', password: 'old', options: {} });
    mockKeychain.items.set('creds_token', { username: 'ao3_token', password: 't', options: {} });
    await initTranslationKeys();
    expect([...mockKeychain.items.keys()]).toEqual(['creds_token']);
    expect(await AsyncStorage.getItem(INSTALL_MARKER_KEY)).toBe('1');
  });

  test('later launches delete keys whose configuration is gone, and keep the rest', async () => {
    await saveProviderConfig(groq(), { key: FAKE_KEY });
    mockKeychain.items.set('tandem.translation.orphan-1', { username: 'v1 groq x', password: 'o', options: {} });
    _resetForTests();
    await initTranslationKeys();
    expect([...mockKeychain.items.keys()]).toEqual(['tandem.translation.groq-1']);
  });

  test('unreadable settings: no orphan cleanup', async () => {
    await saveProviderConfig(groq(), { key: FAKE_KEY });
    await AsyncStorage.setItem(TRANSLATION_SETTINGS_KEY, '{corrupt');
    _resetForTests();
    await initTranslationKeys();
    expect(mockKeychain.items.has('tandem.translation.groq-1')).toBe(true);
  });

  test('init failure deletes nothing, blocks saving a key, and is retried', async () => {
    mockKeychain.items.set('tandem.translation.old-1', { username: 'x', password: 'old', options: {} });
    (AsyncStorage.getItem as jest.Mock).mockImplementationOnce(async () => {
      throw new Error('io');
    });
    await expect(saveProviderConfig(groq(), { key: FAKE_KEY })).rejects.toThrow('io');
    expect(mockKeychain.items.has('tandem.translation.old-1')).toBe(true);
    expect(mockKeychain.items.has('tandem.translation.groq-1')).toBe(false);
    await saveProviderConfig(groq(), { key: FAKE_KEY });
    expect(mockKeychain.items.has('tandem.translation.old-1')).toBe(false);
    expect(await readKey(groq())).toBe(FAKE_KEY);
  });

  test('saving stores the config without the key and the key in the keychain', async () => {
    const saved = await saveProviderConfig({ ...groq(), apiKey: FAKE_KEY } as ProviderConfig, { key: FAKE_KEY });
    expect(saved).toEqual(groq());
    const stored = (await AsyncStorage.getItem(TRANSLATION_SETTINGS_KEY))!;
    expect(stored).not.toContain(FAKE_KEY);
    const settings = await loadTranslationSettings();
    expect(settings.configs).toEqual([groq()]);
    expect(settings.activeId).toBe('groq-1');
    expect(await readKey(groq())).toBe(FAKE_KEY);
  });

  test('an invalid key or config changes nothing', async () => {
    await saveProviderConfig(groq(), { key: FAKE_KEY });
    const before = await AsyncStorage.getItem(TRANSLATION_SETTINGS_KEY);
    await expect(saveProviderConfig(groq({ model: 'x' }), { key: 'bad\nkey' })).rejects.toBeInstanceOf(TranslationError);
    await expect(saveProviderConfig(groq({ baseUrl: 'http://insecure.example.com' }), { key: OTHER_FAKE_KEY })).rejects.toBeInstanceOf(
      TranslationError,
    );
    expect(await AsyncStorage.getItem(TRANSLATION_SETTINGS_KEY)).toBe(before);
    expect(await readKey(groq())).toBe(FAKE_KEY);
  });

  test('editing without a key keeps it while the endpoint stays the same', async () => {
    await saveProviderConfig(groq(), { key: FAKE_KEY });
    await saveProviderConfig(groq({ model: 'qwen/qwen3.8-27b', temperature: 0.2 }), { key: '   ' });
    expect(await readKey(groq())).toBe(FAKE_KEY);
  });

  test('changing the base URL deletes the key before the new config is written', async () => {
    await saveProviderConfig(groq(), { key: FAKE_KEY });
    const order: string[] = [];
    const setItem = AsyncStorage.setItem as jest.Mock;
    const realSetItem = setItem.getMockImplementation()!;
    setItem.mockImplementationOnce(async (k: string, v: string) => {
      order.push(`write ${k} key=${mockKeychain.items.has('tandem.translation.groq-1')}`);
      return realSetItem(k, v);
    });
    await saveProviderConfig(groq({ baseUrl: 'https://proxy.example.com/v1' }));
    expect(order).toEqual([`write ${TRANSLATION_SETTINGS_KEY} key=false`]);
    expect(mockKeychain.items.size).toBe(0);
    expect(await readKey(groq({ baseUrl: 'https://proxy.example.com/v1' }))).toBe('');
  });

  test('changing the endpoint with a new key stores the new key for the new endpoint only', async () => {
    await saveProviderConfig(groq(), { key: FAKE_KEY });
    const moved = groq({ baseUrl: 'https://proxy.example.com/v1' });
    await saveProviderConfig(moved, { key: OTHER_FAKE_KEY });
    expect(await readKey(moved)).toBe(OTHER_FAKE_KEY);
    expect(await hasKey(groq())).toBe(false);
  });

  test('a read with a stale config is refused and does not delete the new key', async () => {
    const before = groq();
    await saveProviderConfig(before, { key: FAKE_KEY });
    const moved = groq({ baseUrl: 'https://proxy.example.com/v1' });
    await saveProviderConfig(moved, { key: OTHER_FAKE_KEY });
    // An adapter built before the edit still holds `before`.
    expect(await readKey(before)).toBe('');
    expect(await readKey(moved)).toBe(OTHER_FAKE_KEY);
  });

  test('saving an edited config keeps the active one unless asked', async () => {
    await saveProviderConfig(groq(), { key: FAKE_KEY });
    await saveProviderConfig(groq({ id: 'groq-2' }), { key: FAKE_KEY, makeActive: true });
    await saveProviderConfig(groq({ temperature: 0.3 }), { makeActive: false });
    expect((await loadTranslationSettings()).activeId).toBe('groq-2');
  });

  test('a failed key deletion stops the save before the config changes', async () => {
    await saveProviderConfig(groq(), { key: FAKE_KEY });
    const before = await AsyncStorage.getItem(TRANSLATION_SETTINGS_KEY);
    mockKeychain.failNext = 'reset';
    await expect(saveProviderConfig(groq({ baseUrl: 'https://proxy.example.com/v1' }))).rejects.toBeInstanceOf(TranslationError);
    expect(await AsyncStorage.getItem(TRANSLATION_SETTINGS_KEY)).toBe(before);
  });

  test('key: null removes the saved key', async () => {
    await saveProviderConfig(groq(), { key: FAKE_KEY });
    await saveProviderConfig(groq(), { key: null });
    expect(mockKeychain.items.size).toBe(0);
  });

  test('on-device: refuses a key and never keeps one', async () => {
    const od = { id: 'od-1', presetId: 'on-device', model: 'default' };
    await expect(saveProviderConfig(od, { key: FAKE_KEY })).rejects.toBeInstanceOf(TranslationError);
    mockKeychain.items.set('tandem.translation.od-1', { username: 'x', password: 'stale', options: {} });
    await saveProviderConfig(od);
    expect(mockKeychain.items.has('tandem.translation.od-1')).toBe(false);
  });

  test('deleting a config deletes its key first and clears the active id', async () => {
    await saveProviderConfig(groq(), { key: FAKE_KEY });
    await saveProviderConfig({ id: 'od-1', presetId: 'on-device', model: 'default' });
    await deleteProviderConfig('groq-1');
    const settings = await loadTranslationSettings();
    expect(settings.configs.map(c => c.id)).toEqual(['od-1']);
    expect(settings.activeId).toBeNull();
    expect(mockKeychain.items.size).toBe(0);
  });

  test('a failed key deletion keeps the config, so the key is not orphaned silently', async () => {
    await saveProviderConfig(groq(), { key: FAKE_KEY });
    mockKeychain.failNext = 'reset';
    await expect(deleteProviderConfig('groq-1')).rejects.toBeInstanceOf(TranslationError);
    expect((await loadTranslationSettings()).configs).toHaveLength(1);
  });

  test('concurrent saves are serialised and none is lost', async () => {
    await initTranslationKeys();
    await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        saveProviderConfig(groq({ id: `groq-${i}` }), { key: `${FAKE_KEY}${i}` }),
      ),
    );
    const settings = await loadTranslationSettings();
    expect(settings.configs.map(c => c.id).sort()).toEqual(Array.from({ length: 8 }, (_, i) => `groq-${i}`).sort());
    for (let i = 0; i < 8; i++) expect(await readKey(groq({ id: `groq-${i}` }))).toBe(`${FAKE_KEY}${i}`);
  });

  test('active config and target', async () => {
    await saveProviderConfig(groq(), { key: FAKE_KEY });
    await saveProviderConfig({ id: 'od-1', presetId: 'on-device', model: 'default' }, { makeActive: true });
    expect((await loadTranslationSettings()).activeId).toBe('od-1');
    await setActiveConfig('groq-1');
    await expect(setActiveConfig('nope')).rejects.toBeInstanceOf(TranslationError);
    await setTargetLang('zh-Hant');
    await expect(setTargetLang('en' as never)).rejects.toBeInstanceOf(TranslationError);
    const s = await loadTranslationSettings();
    expect(s.activeId).toBe('groq-1');
    expect(s.target).toBe('zh-Hant');
  });

  test('every service written uses the prefix', async () => {
    await saveProviderConfig(groq(), { key: FAKE_KEY });
    expect(mockKeychain.calls.every(c => c.split(' ')[1].startsWith(KEY_SERVICE_PREFIX))).toBe(true);
  });
});
