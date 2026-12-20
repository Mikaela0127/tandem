import { checkConfig, createAdapter, effectiveLimits, findPreset } from '../../main/translation/providers/registry';
import { ProviderConfig, TranslationError } from '../../main/translation/providers/types';

const deps = {
  fetch: (() => Promise.reject(new Error('no network in tests'))) as unknown as typeof fetch,
  getKey: async () => 'test-key-not-real-0000',
};

const cloudflare = (over: Partial<ProviderConfig> = {}): ProviderConfig => ({
  id: 'c1',
  presetId: 'cloudflare',
  model: '@cf/zai-org/glm-4.7-flash',
  values: { accountId: '0123456789abcdef0123456789abcdef' },
  ...over,
});

describe('registry', () => {
  test('creates the adapter for each kind', () => {
    expect(createAdapter(cloudflare(), deps).kind).toBe('openai-compatible');
    expect(createAdapter({ id: 'a', presetId: 'claude', model: 'claude-haiku-5-5' }, deps).kind).toBe('anthropic');
    expect(createAdapter({ id: 'd', presetId: 'deepl', model: 'default' }, deps).kind).toBe('deepl');
    expect(createAdapter({ id: 'n', presetId: 'niutrans', model: 'default' }, deps).kind).toBe('niutrans');
    expect(createAdapter({ id: 'o', presetId: 'on-device', model: 'default' }, deps).kind).toBe('on-device');
  });

  test('On this phone needs no base URL and only checks the model id', () => {
    expect(checkConfig({ id: 'o', presetId: 'on-device', model: 'default' })).toEqual([]);
    expect(checkConfig({ id: 'o', presetId: 'on-device', model: 'high-fidelity' })).toEqual([]);
    expect(checkConfig({ id: 'o', presetId: 'on-device', model: '' }).length).toBeGreaterThan(0);
    // The native module is optional at creation: the adapter rejects calls without it.
    expect(createAdapter({ id: 'o', presetId: 'on-device', model: 'default' }, { ...deps, onDevice: null }).model).toBe('default');
  });

  test('refuses unknown presets, bad model ids, missing or unsafe fields and http', () => {
    const bad: ProviderConfig[] = [
      { id: 'x', presetId: 'nope', model: 'm' },
      cloudflare({ model: '' }),
      cloudflare({ model: 'has space' }),
      cloudflare({ values: {} }),
      cloudflare({ values: { accountId: '../../evil' } }),
      { id: 'x', presetId: 'custom', model: 'm', baseUrl: 'http://192.168.1.5:11434/v1' },
      { id: 'x', presetId: 'custom', model: 'm' },
    ];
    for (const config of bad) {
      expect(checkConfig(config).length).toBeGreaterThan(0);
      expect(() => createAdapter(config, deps)).toThrow(TranslationError);
    }
  });

  test('the reader may lower concurrency and pace, never raise them', () => {
    const preset = findPreset('groq')!;
    const lowered = effectiveLimits(preset, { id: 'g', presetId: 'groq', model: 'm', limits: { concurrency: 1, rpm: 2 } });
    expect(lowered.concurrency).toBe(1);
    expect(lowered.rpm).toBe(2);
    const raised = effectiveLimits(preset, {
      id: 'g',
      presetId: 'groq',
      model: 'm',
      limits: { concurrency: 99, rpm: 100000, batchSegments: 999, batchChars: 5 },
    });
    expect(raised.concurrency).toBe(preset.limits.concurrency);
    expect(raised.rpm).toBe(preset.limits.rpm);
    expect(raised.batchSegments).toBe(50);
    expect(raised.batchChars).toBe(200);
  });

  test("the preset's own batch defaults stay reachable", () => {
    const ms = findPreset('microsoft')!;
    const own = effectiveLimits(ms, { id: 'm', presetId: 'microsoft', model: 'default', limits: { ...ms.limits } });
    expect(own.batchSegments).toBe(ms.limits.batchSegments);
    expect(own.batchChars).toBe(ms.limits.batchChars);
    const dl = findPreset('deepl')!;
    expect(effectiveLimits(dl, { id: 'd', presetId: 'deepl', model: 'default', limits: { batchChars: dl.limits.batchChars } }).batchChars).toBe(
      dl.limits.batchChars,
    );
  });

  test('creating an adapter reads no key', async () => {
    let reads = 0;
    createAdapter(cloudflare(), { ...deps, getKey: async () => (reads++, 'k') });
    expect(reads).toBe(0);
  });
});
