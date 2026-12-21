// NiuTrans echoes the request's src_text in its error replies. The reader sees only
// error_code and error_msg, never the echo or the whole body (review A2-2.3). Test
// key only.

import { createNiuTransAdapter } from '../../main/translation/providers/niutrans';
import { PRESETS } from '../../main/translation/providers/presets';
import { AdapterDeps, BatchRequest, Preset, TranslationError } from '../../main/translation/providers/types';

const KEY = '0f1e2d3c4b5a69788796a5b4c3d2e1f0';
const SOURCE = 'She did not look back at the house.';

const shipped = (): Preset => {
  const p = PRESETS.find(x => x.id === 'niutrans');
  if (!p) throw new Error('niutrans preset missing');
  return p;
};

function adapterReplying(status: number, body: string) {
  const fetch = jest.fn(async () => ({
    ok: status >= 200 && status < 300,
    status,
    url: '',
    headers: { get: () => null },
    text: async () => body,
  }));
  const deps: AdapterDeps = { fetch: fetch as unknown as typeof globalThis.fetch, getKey: async () => KEY, now: () => 1000 };
  return createNiuTransAdapter(shipped(), { id: 'c1', presetId: 'niutrans', model: 'default' }, deps);
}

const request = (): BatchRequest => ({
  segments: [{ index: 0, text: SOURCE, hash: 'h0' }],
  target: 'zh-Hans',
  work: { title: '', fandoms: [], relationships: [], characters: [] },
  terms: [],
  previous: [],
  signal: new AbortController().signal,
});

const echo = (fields: Record<string, unknown>) =>
  JSON.stringify({ ...fields, from: 'en', to: 'zh', src_text: SOURCE, apikey: KEY });

async function rejection(p: Promise<unknown>): Promise<TranslationError> {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(TranslationError);
    return e as TranslationError;
  }
  throw new Error('expected a rejection');
}

describe('NiuTrans error text', () => {
  test('a non-2xx error keeps the code and message only', async () => {
    const e = await rejection(adapterReplying(400, echo({ error_code: '10003', error_msg: 'request too long' })).translateBatch(request()));
    expect(e.kind).toBe('bad_request');
    expect(e.code).toBe('10003');
    expect(e.providerMessage).toBe('10003: request too long');
  });

  test('a non-2xx moderation block keeps the code and message only', async () => {
    const r = await adapterReplying(400, echo({ error_code: '13003', error_msg: 'content filter' })).translateBatch(request());
    expect(r.finish).toBe('filtered');
    expect(r.reason).toBe('13003: content filter');
  });

  test('a non-2xx body without a NiuTrans error code is not shown', async () => {
    const e = await rejection(adapterReplying(502, JSON.stringify({ src_text: SOURCE })).translateBatch(request()));
    expect(e.kind).toBe('overloaded');
    expect(e.providerMessage).toBeUndefined();
  });

  test.each([
    ['missing', {}],
    ['empty', { error_msg: '' }],
  ])('a 2xx error with error_msg %s names the code, not the body', async (_name, extra) => {
    const e = await rejection(adapterReplying(200, echo({ error_code: '10003', ...extra })).translateBatch(request()));
    expect(e.code).toBe('10003');
    expect(e.providerMessage).toBe('NiuTrans error 10003');
  });

  test.each([
    [200, '13003'],
    [400, '13003'],
    [200, '10003'],
    [400, '10003'],
  ])('status %i code %s: neither the source text nor the key reaches the reader', async (status, code) => {
    let out: unknown;
    try {
      out = await adapterReplying(status, echo({ error_code: code })).translateBatch(request());
    } catch (e) {
      out = e;
    }
    const shown = JSON.stringify(out, (_k, v) => (v instanceof Map ? [...v] : v)) + String((out as Error).message ?? '');
    expect(shown).not.toContain('look back');
    expect(shown).not.toContain(KEY);
  });
});
