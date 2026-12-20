// Every adapter, built from its shipped preset through the registry: the request
// goes out with redirects refused and no cookies, a reply from another host is not
// used, and a keychain failure reads as 'auth'. On this phone sends nothing: it never
// calls fetch or reads a key.
import { PRESETS } from '../../main/translation/providers/presets';
import { createAdapter } from '../../main/translation/providers/registry';
import { BatchRequest, OnDeviceNative, Preset, ProviderConfig } from '../../main/translation/providers/types';

const KEY = 'plainTestKey0123456789abcdef';

const configFor = (p: Preset): ProviderConfig => ({
  id: 'c',
  presetId: p.id,
  model: p.models.find(m => m.recommended)?.id ?? 'any-model',
  values: Object.fromEntries((p.fields ?? []).map(f => [f.name, f.name === 'accountId' ? '0123456789abcdef0123456789abcdef' : 'eastasia'])),
  ...(p.baseUrl === '' && p.kind !== 'on-device' ? { baseUrl: 'https://llm.example.org/v1' } : {}),
});

const request = (): BatchRequest => ({
  segments: [{ index: 1, text: 'Hello there.', hash: 'h1' }],
  target: 'zh-Hant',
  work: { title: 'T', fandoms: [], characters: [], relationships: [] },
  terms: [],
  previous: [],
  signal: new AbortController().signal,
});

const NETWORK = PRESETS.filter(p => p.kind !== 'on-device');
const ON_DEVICE = PRESETS.filter(p => p.kind === 'on-device');

test('every preset is covered by one of the two groups', () => {
  expect(NETWORK.length + ON_DEVICE.length).toBe(PRESETS.length);
  expect(ON_DEVICE.map(p => p.id)).toEqual(['on-device']);
});

describe.each(ON_DEVICE.map(p => [p.id, p] as const))('%s', (_id, p) => {
  test('never calls fetch or reads a key, in translateBatch or test', async () => {
    const fetchMock = jest.fn();
    const getKey = jest.fn(async () => KEY);
    const native: OnDeviceNative = {
      getInfo: jest.fn(async () => ({ engine: 'apple' as const, highFidelity: false })),
      getStatus: jest.fn(async () => 'installed' as const),
      prepare: jest.fn(async () => undefined),
      // A Chinese reply about a third of the source's length, so validation passes.
      translate: jest.fn(async (_requestId: string, texts: string[]) => texts.map(t => '中'.repeat(Math.max(4, Math.ceil(t.length / 3))))),
      cancel: jest.fn(async () => undefined),
      deleteModel: jest.fn(async () => undefined),
    };
    const adapter = createAdapter(configFor(p), { fetch: fetchMock as unknown as typeof fetch, getKey, onDevice: native });
    const result = await adapter.translateBatch(request());
    expect(result.translations.get(1)).toBe('中中中中');
    await adapter.test('zh-Hans', new AbortController().signal);
    expect(native.translate).toHaveBeenCalledTimes(2);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(getKey).not.toHaveBeenCalled();
  });

  test('without the native module it rejects as unsupported, still without fetch or a key', async () => {
    const fetchMock = jest.fn();
    const getKey = jest.fn(async () => KEY);
    const adapter = createAdapter(configFor(p), { fetch: fetchMock as unknown as typeof fetch, getKey });
    const e = await adapter.translateBatch(request()).catch(x => x);
    expect(e).toMatchObject({ kind: 'bad_request', code: 'on_device_unsupported' });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(getKey).not.toHaveBeenCalled();
  });
});

describe.each(NETWORK.map(p => [p.id, p] as const))('%s', (_id, p) => {
  test('sends with redirect "error" and credentials "omit"; refuses a reply from another host', async () => {
    const inits: RequestInit[] = [];
    const fetchMock = (async (_u: unknown, init?: RequestInit) => {
      inits.push(init ?? {});
      const r = new Response('{"error":{"message":"moved"}}', { status: 200, headers: { 'content-type': 'application/json' } });
      Object.defineProperty(r, 'url', { value: 'https://somewhere-else.example.net/landing' });
      return r;
    }) as unknown as typeof fetch;
    const adapter = createAdapter(configFor(p), { fetch: fetchMock, getKey: async () => KEY });
    const e = await adapter.translateBatch(request()).catch(x => x);
    expect(inits.length).toBeGreaterThan(0);
    for (const init of inits) {
      expect(init.redirect).toBe('error');
      expect(init.credentials).toBe('omit');
    }
    expect(e).toMatchObject({ kind: 'bad_request', providerMessage: expect.stringMatching(/redirected/) });
  });

  test('a keychain failure is auth and sends nothing', async () => {
    let sent = 0;
    const adapter = createAdapter(configFor(p), {
      fetch: (async () => (sent++, new Response('{}'))) as unknown as typeof fetch,
      getKey: async () => {
        throw new Error('User interaction is not allowed');
      },
    });
    const e = await adapter.translateBatch(request()).catch(x => x);
    expect(e).toMatchObject({ kind: 'auth', providerMessage: 'The API key could not be read' });
    expect(sent).toBe(0);
  });
});
