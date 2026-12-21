// DeepL's host switch (free ':fx' keys to api-free.deepl.com) keeps an explicit port
// from the base URL (review A1-1.1 a). Test keys only.

import { createDeepLAdapter } from '../../main/translation/providers/deepl';
import { AdapterDeps, Preset, ProviderConfig } from '../../main/translation/providers/types';

const PAID_KEY = 'f63c02c5-f056-4e0b-a1f4-2b3c4d5e6f70';
const FREE_KEY = `${PAID_KEY}:fx`;

const preset: Preset = {
  id: 'deepl',
  name: 'DeepL',
  group: 'mt',
  kind: 'deepl',
  baseUrl: 'https://api.deepl.com',
  auth: { header: 'Authorization', prefix: 'DeepL-Auth-Key ' },
  keyUrl: null,
  docsUrl: 'https://developers.deepl.com/docs',
  limits: { concurrency: 2, rpm: 60, batchSegments: 50, batchChars: 30000 },
  models: [{ id: 'default', recommended: true, reasoning: 'off' }],
  filtersExplicit: false,
  errors: [],
  targetCodes: { 'zh-Hans': 'ZH-HANS', 'zh-Hant': 'ZH-HANT' },
  notices: [],
  recommendOrder: 9,
};

async function urlFor(baseUrl: string, key: string): Promise<string> {
  const urls: string[] = [];
  const fetch = jest.fn(async (url: string) => {
    urls.push(url);
    return {
      ok: true,
      status: 200,
      url: '',
      headers: { get: () => null },
      text: async () => JSON.stringify({ translations: [{ text: '她回頭了。' }] }),
    } as unknown as Response;
  });
  const deps: AdapterDeps = { fetch: fetch as unknown as typeof globalThis.fetch, getKey: async () => key };
  const config: ProviderConfig = { id: 'c1', presetId: 'deepl', model: 'default', baseUrl };
  await createDeepLAdapter(preset, config, deps).translateBatch({
    segments: [{ index: 0, text: 'She looked back.', hash: 'h0' }],
    target: 'zh-Hant',
    work: { title: 'T', fandoms: [], relationships: [], characters: [] },
    terms: [],
    previous: [],
    signal: new AbortController().signal,
  });
  return urls[0];
}

describe('DeepL endpoint', () => {
  test('a port on a DeepL host is kept when the host is switched', async () => {
    expect(await urlFor('https://api.deepl.com:8443/v2', FREE_KEY)).toBe('https://api-free.deepl.com:8443/v2/translate');
    expect(await urlFor('https://api-free.deepl.com:8443', PAID_KEY)).toBe('https://api.deepl.com:8443/v2/translate');
  });

  test('without a port the host switch is unchanged', async () => {
    expect(await urlFor('https://api.deepl.com/v2', FREE_KEY)).toBe('https://api-free.deepl.com/v2/translate');
    expect(await urlFor('https://api-free.deepl.com/v2/translate', PAID_KEY)).toBe('https://api.deepl.com/v2/translate');
  });
});
