// Every adapter, built from its shipped preset through the registry: the request
// goes out with redirects refused and no cookies, a reply from another host is not
// used, and a keychain failure reads as 'auth'.
import { PRESETS } from '../../main/translation/providers/presets';
import { createAdapter } from '../../main/translation/providers/registry';
import { BatchRequest, Preset, ProviderConfig } from '../../main/translation/providers/types';

const KEY = 'plainTestKey0123456789abcdef';

const configFor = (p: Preset): ProviderConfig => ({
  id: 'c',
  presetId: p.id,
  model: p.models.find(m => m.recommended)?.id ?? 'any-model',
  values: Object.fromEntries((p.fields ?? []).map(f => [f.name, f.name === 'accountId' ? '0123456789abcdef0123456789abcdef' : 'eastasia'])),
  ...(p.baseUrl === '' ? { baseUrl: 'https://llm.example.org/v1' } : {}),
});

const request = (): BatchRequest => ({
  segments: [{ index: 1, text: 'Hello there.', hash: 'h1' }],
  target: 'zh-Hant',
  work: { title: 'T', fandoms: [], characters: [], relationships: [] },
  terms: [],
  previous: [],
  signal: new AbortController().signal,
});

describe.each(PRESETS.map(p => [p.id, p] as const))('%s', (_id, p) => {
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
