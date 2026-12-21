import { TEST_SAMPLE } from '../../main/translation/prompt';
import shippedPresets from '../../main/translation/presets/providers.json';
import { createDeepLAdapter } from '../../main/translation/providers/deepl';
import {
  AdapterDeps,
  BatchRequest,
  Preset,
  ProviderConfig,
  Segment,
  TranslationError,
} from '../../main/translation/providers/types';

const PAID_KEY = 'f63c02c5-f056-4e0b-a1f4-2b3c4d5e6f70';
const FREE_KEY = 'f63c02c5-f056-4e0b-a1f4-2b3c4d5e6f70:fx';

const preset = (over: Partial<Preset> = {}): Preset => ({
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
  free: { unit: 'characters', resets: 'monthly' },
  notices: [],
  recommendOrder: 9,
  ...over,
});

const config = (over: Partial<ProviderConfig> = {}): ProviderConfig => ({
  id: 'c1',
  presetId: 'deepl',
  model: 'default',
  ...over,
});

type Reply = { status?: number; body: string; headers?: Record<string, string> };

function mockFetch(replies: Reply[] | ((url: string, init: RequestInit) => Reply)) {
  const queue = Array.isArray(replies) ? [...replies] : null;
  return jest.fn(async (url: string, init: RequestInit) => {
    const r = queue ? queue.shift()! : (replies as (u: string, i: RequestInit) => Reply)(url, init);
    const status = r.status ?? 200;
    const h = Object.fromEntries(Object.entries(r.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: { get: (n: string) => h[n.toLowerCase()] ?? null },
      text: async () => r.body,
    } as unknown as Response;
  });
}

function setup(replies: Reply[] | ((url: string, init: RequestInit) => Reply), key = PAID_KEY, p = preset(), c = config()) {
  // The clock moves only while a request is in flight, so test() measures 250 ms.
  let t = 1000;
  const inner = mockFetch(replies);
  const fetch = jest.fn(async (url: string, init: RequestInit) => {
    t += 250;
    return inner(url, init);
  });
  const getKey = jest.fn(async () => key);
  const deps: AdapterDeps = { fetch: fetch as unknown as typeof globalThis.fetch, getKey, now: () => t };
  return { adapter: createDeepLAdapter(p, c, deps), fetch, getKey };
}

const seg = (index: number, text: string): Segment => ({ index, text, hash: `h${index}` });

function request(segments: Segment[], over: Partial<BatchRequest> = {}): BatchRequest {
  return {
    segments,
    target: 'zh-Hans',
    work: { title: 'T', fandoms: [], relationships: [], characters: [] },
    terms: [],
    previous: [],
    signal: new AbortController().signal,
    ...over,
  };
}

const deeplReply = (texts: string[]) =>
  JSON.stringify({ translations: texts.map(text => ({ detected_source_language: 'EN', text })) });

const SEGMENTS = [
  seg(4, 'She <i1>did not</i1> look back.'),
  seg(5, 'Tom &amp; Jerry ran.\nThen they stopped.'),
];

describe('DeepL request', () => {
  test('exact request for a paid key', async () => {
    const { adapter, fetch, getKey } = setup([{ body: deeplReply(['她没有回头。', '汤姆 &amp; 杰瑞跑了。<br>然后他们停下了。']) }]);
    const signal = new AbortController().signal;
    await adapter.translateBatch(
      request(SEGMENTS, {
        signal,
        previous: [
          { source: 'Earlier text.', translation: '更早。' },
          { source: 'The <i1>night</i1> was cold &amp; dark.', translation: '夜很冷。' },
        ],
      }),
    );
    expect(getKey).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('https://api.deepl.com/v2/translate');
    expect(init.method).toBe('POST');
    expect(init.signal).toBe(signal);
    expect(init.headers).toEqual({
      'Content-Type': 'application/json',
      Authorization: `DeepL-Auth-Key ${PAID_KEY}`,
      'X-Tandem-Guard': '1',
    });
    expect(JSON.parse(init.body as string)).toEqual({
      text: ['She did not look back.', 'Tom &amp; Jerry ran.<br>Then they stopped.'],
      source_lang: 'EN',
      target_lang: 'ZH-HANS',
      tag_handling: 'html',
      context: 'The night was cold & dark.',
    });
  });

  test('a key ending in :fx goes to the free host', async () => {
    const { adapter, fetch } = setup([{ body: deeplReply(['她没有回头。']) }], FREE_KEY);
    await adapter.translateBatch(request([SEGMENTS[0]]));
    expect(fetch.mock.calls[0][0]).toBe('https://api-free.deepl.com/v2/translate');
    expect((fetch.mock.calls[0][1].headers as Record<string, string>).Authorization).toBe(`DeepL-Auth-Key ${FREE_KEY}`);
  });

  test('a free-host base URL with a paid key moves to the paid host; /v2 and full paths are kept', async () => {
    const paidOnFree = setup([{ body: deeplReply(['她没有回头。']) }], PAID_KEY, preset({ baseUrl: 'https://api-free.deepl.com/v2' }));
    await paidOnFree.adapter.translateBatch(request([SEGMENTS[0]]));
    expect(paidOnFree.fetch.mock.calls[0][0]).toBe('https://api.deepl.com/v2/translate');

    const full = setup([{ body: deeplReply(['她没有回头。']) }], FREE_KEY, preset({ baseUrl: 'https://api.deepl.com/v2/translate' }));
    await full.adapter.translateBatch(request([SEGMENTS[0]]));
    expect(full.fetch.mock.calls[0][0]).toBe('https://api-free.deepl.com/v2/translate');
  });

  test('an overridden base URL on another host is used as is, never swapped', async () => {
    const { adapter, fetch } = setup(
      [{ body: deeplReply(['她没有回头。']) }],
      FREE_KEY,
      preset(),
      config({ baseUrl: 'https://deepl-proxy.example.org/api' }),
    );
    await adapter.translateBatch(request([SEGMENTS[0]]));
    expect(fetch.mock.calls[0][0]).toBe('https://deepl-proxy.example.org/api/v2/translate');
  });

  test('an invalid base URL is refused before the key is read or anything is sent', async () => {
    const { adapter, fetch, getKey } = setup([], PAID_KEY, preset(), config({ baseUrl: 'http://api.deepl.com' }));
    await expect(adapter.translateBatch(request([SEGMENTS[0]]))).rejects.toMatchObject({ kind: 'bad_request' });
    expect(fetch).not.toHaveBeenCalled();
    expect(getKey).not.toHaveBeenCalled();
    const userinfo = setup([], PAID_KEY, preset(), config({ baseUrl: 'https://api.deepl.com@evil.example.com' }));
    await expect(userinfo.adapter.translateBatch(request([SEGMENTS[0]]))).rejects.toMatchObject({ kind: 'bad_request' });
    expect(userinfo.fetch).not.toHaveBeenCalled();
  });

  test('Traditional Chinese, preset code overrides and the defaults without targetCodes', async () => {
    const a = setup([{ body: deeplReply(['她沒有回頭。']) }]);
    await a.adapter.translateBatch(request([SEGMENTS[0]], { target: 'zh-Hant' }));
    expect(JSON.parse(a.fetch.mock.calls[0][1].body as string).target_lang).toBe('ZH-HANT');

    const b = setup([{ body: deeplReply(['她沒有回頭。']) }], PAID_KEY, preset({ targetCodes: undefined }));
    await b.adapter.translateBatch(request([SEGMENTS[0]], { target: 'zh-Hant' }));
    expect(JSON.parse(b.fetch.mock.calls[0][1].body as string).target_lang).toBe('ZH-HANT');

    const c = setup([{ body: deeplReply(['她没有回头。']) }], PAID_KEY, preset({ targetCodes: { 'zh-Hans': 'ZH' } }));
    await c.adapter.translateBatch(request([SEGMENTS[0]]));
    expect(JSON.parse(c.fetch.mock.calls[0][1].body as string).target_lang).toBe('ZH');
  });

  test('no context field without a previous segment', async () => {
    const { adapter, fetch } = setup([{ body: deeplReply(['她没有回头。']) }]);
    await adapter.translateBatch(request([SEGMENTS[0]]));
    expect(JSON.parse(fetch.mock.calls[0][1].body as string)).not.toHaveProperty('context');
  });

  test('extra headers are merged but can never replace the key header', async () => {
    const { adapter, fetch } = setup(
      [{ body: deeplReply(['她没有回头。']) }],
      PAID_KEY,
      preset({ extraHeaders: { 'X-Preset': 'p' } }),
      config({ extraHeaders: { authorization: 'Bearer other', 'X-Reader': 'r' } }),
    );
    await adapter.translateBatch(request([SEGMENTS[0]]));
    expect(fetch.mock.calls[0][1].headers).toEqual({
      'X-Preset': 'p',
      'X-Reader': 'r',
      'Content-Type': 'application/json',
      Authorization: `DeepL-Auth-Key ${PAID_KEY}`,
      'X-Tandem-Guard': '1',
    });
  });

  test('the key is read for every request and trimmed', async () => {
    const { adapter, fetch, getKey } = setup(() => ({ body: deeplReply(['她没有回头。']) }), `  ${PAID_KEY}\n`);
    await adapter.translateBatch(request([SEGMENTS[0]]));
    await adapter.translateBatch(request([SEGMENTS[0]]));
    expect(getKey).toHaveBeenCalledTimes(2);
    expect((fetch.mock.calls[1][1].headers as Record<string, string>).Authorization).toBe(`DeepL-Auth-Key ${PAID_KEY}`);
  });

  test('a changed key is used for the next request: nothing is cached', async () => {
    const SECOND = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
    const keys = [PAID_KEY, SECOND];
    const { adapter, fetch, getKey } = setup(() => ({ body: deeplReply(['她没有回头。']) }));
    getKey.mockImplementation(async () => keys.shift()!);
    await adapter.translateBatch(request([SEGMENTS[0]]));
    await adapter.translateBatch(request([SEGMENTS[0]]));
    expect((fetch.mock.calls[0][1].headers as Record<string, string>).Authorization).toBe(`DeepL-Auth-Key ${PAID_KEY}`);
    expect((fetch.mock.calls[1][1].headers as Record<string, string>).Authorization).toBe(`DeepL-Auth-Key ${SECOND}`);
  });

  test('a missing key fails as auth without a request', async () => {
    const { adapter, fetch } = setup([], '');
    await expect(adapter.translateBatch(request([SEGMENTS[0]]))).rejects.toMatchObject({ kind: 'auth' });
    expect(fetch).not.toHaveBeenCalled();
  });

  test('an empty batch sends nothing', async () => {
    const { adapter, fetch, getKey } = setup([]);
    const r = await adapter.translateBatch(request([]));
    expect(r.translations.size).toBe(0);
    expect(r.finish).toBe('complete');
    expect(fetch).not.toHaveBeenCalled();
    expect(getKey).not.toHaveBeenCalled();
  });
});

describe('DeepL reply', () => {
  test('maps by position to segment indexes, back in the segment format', async () => {
    const { adapter } = setup([{ body: deeplReply(['她<em>没有</em>回头。', '汤姆 &amp; 杰瑞跑了。<br>然后他们停下了。']) }]);
    const r = await adapter.translateBatch(request(SEGMENTS));
    expect(r.finish).toBe('complete');
    expect(r.model).toBe('default');
    expect([...r.translations.entries()]).toEqual([
      [4, '她没有回头。'],
      [5, '汤姆 &amp; 杰瑞跑了。\n然后他们停下了。'],
    ]);
  });

  test('invalid translations are left out so the caller retries them', async () => {
    const segments = [
      seg(0, 'She did not look back.'),
      seg(1, 'He walked into the room slowly.'),
      seg(2, 'They waited for a long time.'),
    ];
    const { adapter } = setup([{ body: deeplReply(['She did not look back.', '', '他们等了很久。']) }]);
    const r = await adapter.translateBatch(request(segments));
    expect([...r.translations.keys()]).toEqual([2]);
  });

  test('billed characters are source code points without markers or tags', async () => {
    const { adapter } = setup([{ body: deeplReply(['她没有回头。', '汤姆 &amp; 杰瑞跑了。<br>然后他们停下了。']) }]);
    const r = await adapter.translateBatch(request(SEGMENTS));
    // 'She did not look back.' = 22; 'Tom & Jerry ran.Then they stopped.' = 34
    expect(r.usage).toEqual({ billedChars: 22 + 34 });
  });

  test('an item without a text string is left out, the others kept', async () => {
    const body = JSON.stringify({ translations: [{ detected_source_language: 'EN' }, { text: '汤姆 &amp; 杰瑞跑了。<br>然后他们停下了。' }] });
    const { adapter } = setup([{ body }]);
    const r = await adapter.translateBatch(request(SEGMENTS));
    expect([...r.translations.keys()]).toEqual([5]);
  });

  test('context is the last previous segment only, as plain text', async () => {
    const { adapter, fetch } = setup([{ body: deeplReply(['她没有回头。']) }]);
    await adapter.translateBatch(
      request([SEGMENTS[0]], { previous: [{ source: 'First &lt;one&gt;.', translation: '一。' }, { source: 'Line <b1>a</b1>\nline b', translation: '' }] }),
    );
    expect(JSON.parse(fetch.mock.calls[0][1].body as string).context).toBe('Line a\nline b');
  });

  test('a different number of translations is bad_output', async () => {
    const { adapter } = setup([{ body: deeplReply(['她没有回头。']) }]);
    await expect(adapter.translateBatch(request(SEGMENTS))).rejects.toMatchObject({ kind: 'bad_output' });
  });

  test('an unreadable or unexpected body is bad_output', async () => {
    const a = setup([{ body: 'not json' }]);
    await expect(a.adapter.translateBatch(request([SEGMENTS[0]]))).rejects.toMatchObject({ kind: 'bad_output' });
    const b = setup([{ body: JSON.stringify({ message: 'ok' }) }]);
    await expect(b.adapter.translateBatch(request([SEGMENTS[0]]))).rejects.toMatchObject({ kind: 'bad_output' });
  });
});

describe('DeepL errors (empty preset errors: adapter defaults)', () => {
  const run = async (reply: Reply, p = preset()) => {
    const { adapter } = setup([reply], PAID_KEY, p);
    const err = await adapter.translateBatch(request([SEGMENTS[0]])).catch(e => e);
    expect(err).toBeInstanceOf(TranslationError);
    return err as TranslationError;
  };

  test('456 quota exceeded is quota, with no reset time (the free allowance never resets)', async () => {
    const err = await run({ status: 456, body: JSON.stringify({ message: 'Quota exceeded' }) });
    expect(err.kind).toBe('quota');
    expect(err.status).toBe(456);
    expect(err.resetAt).toBeUndefined();
  });

  test('403 is auth', async () => {
    const err = await run({ status: 403, body: JSON.stringify({ message: 'Authorization failure, check auth_key' }) });
    expect(err.kind).toBe('auth');
  });

  test('413 is context_length (the caller splits instead of retrying)', async () => {
    expect((await run({ status: 413, body: JSON.stringify({ message: 'Request Entity Too Large' }) })).kind).toBe(
      'context_length',
    );
  });

  test('429 is rate_limit with Retry-After', async () => {
    const err = await run({
      status: 429,
      body: JSON.stringify({ message: 'Too many requests' }),
      headers: { 'Retry-After': '7' },
    });
    expect(err.kind).toBe('rate_limit');
    expect(err.retryAfterMs).toBe(7000);
  });

  test('529, 500 and 503 are overloaded', async () => {
    expect((await run({ status: 529, body: JSON.stringify({ message: 'Too many requests, DeepL servers are currently experiencing high load' }) })).kind).toBe('overloaded');
    expect((await run({ status: 500, body: '' })).kind).toBe('overloaded');
    expect((await run({ status: 503, body: 'Service Unavailable' })).kind).toBe('overloaded');
  });

  test('529 honours Retry-After; 401 is auth', async () => {
    const err = await run({ status: 529, body: '{"message":"Too many requests"}', headers: { 'Retry-After': '3' } });
    expect(err.kind).toBe('overloaded');
    expect(err.retryAfterMs).toBe(3000);
    expect((await run({ status: 401, body: '' })).kind).toBe('auth');
  });

  test('400 is bad_request and 404 not_found', async () => {
    expect((await run({ status: 400, body: JSON.stringify({ message: "Value for 'target_lang' not supported." }) })).kind).toBe('bad_request');
    expect((await run({ status: 404, body: 'Not found' })).kind).toBe('not_found');
  });

  test('a 400 that names the context parameter is bad_request, never context_length', async () => {
    const err = await run({
      status: 400,
      body: JSON.stringify({ message: 'Value for context is too long: maximum context exceeded' }),
    });
    expect(err.kind).toBe('bad_request');
  });

  test('a 5xx gateway page with a billing link is overloaded (retried), never payment', async () => {
    const page = '<html><body>Service Unavailable. <a href="/billing">Billing</a></body></html>';
    for (const status of [500, 502, 503, 504]) {
      expect((await run({ status, body: page })).kind).toBe('overloaded');
    }
  });

  test('a preset signal is checked before the adapter defaults', async () => {
    const err = await run(
      { status: 456, body: JSON.stringify({ message: 'Cost control limit reached' }) },
      preset({ errors: [{ kind: 'payment', status: 456, contains: 'cost control' }] }),
    );
    expect(err.kind).toBe('payment');
  });

  test('the key never appears in the provider message', async () => {
    const err = await run({ status: 403, body: JSON.stringify({ message: `Invalid key ${PAID_KEY}` }) });
    expect(err.providerMessage).toBeDefined();
    expect(err.providerMessage).not.toContain(PAID_KEY);
    expect(err.message).not.toContain(PAID_KEY);
  });

  test('a network failure is network, redacted; an abort is aborted', async () => {
    const netFetch = jest.fn(async () => {
      throw new TypeError(`Network request failed for ${PAID_KEY}`);
    });
    const net = createDeepLAdapter(preset(), config(), { fetch: netFetch as any, getKey: async () => PAID_KEY });
    const e1 = await net.translateBatch(request([SEGMENTS[0]])).catch(e => e);
    expect(e1).toMatchObject({ kind: 'network' });
    expect(e1.providerMessage).not.toContain(PAID_KEY);

    const ctrl = new AbortController();
    const abortFetch = jest.fn(async () => {
      ctrl.abort();
      const e = new Error('Aborted');
      e.name = 'AbortError';
      throw e;
    });
    const ab = createDeepLAdapter(preset(), config(), { fetch: abortFetch as any, getKey: async () => PAID_KEY });
    await expect(ab.translateBatch(request([SEGMENTS[0]], { signal: ctrl.signal }))).rejects.toMatchObject({
      kind: 'aborted',
    });
  });
});

describe('DeepL adapter surface', () => {
  test('kind, model, no listModels, and the key is not in results', async () => {
    const { adapter } = setup([{ body: deeplReply(['她没有回头。']) }]);
    expect(adapter.kind).toBe('deepl');
    expect(adapter.model).toBe('default');
    expect(adapter.listModels).toBeUndefined();
    const r = await adapter.translateBatch(request([SEGMENTS[0]]));
    expect(JSON.stringify({ ...r, translations: [...r.translations] })).not.toContain(PAID_KEY);
  });

  test('test() translates TEST_SAMPLE and reports the time', async () => {
    const { adapter, fetch } = setup([
      { body: deeplReply(['马拉走到那座古老的石桥时，雨已经停了。她在那里等了一个小时，数着对岸的灯笼，直到她的哥哥终于来了。']) },
    ]);
    const signal = new AbortController().signal;
    const r = await adapter.test('zh-Hans', signal);
    expect(r.sample).toContain('石桥');
    expect(r.ms).toBe(250);
    expect(r.usage?.billedChars).toBe(Array.from(TEST_SAMPLE).length);
    const [, init] = fetch.mock.calls[0];
    expect(init.signal).toBe(signal);
    expect(JSON.parse(init.body as string).text).toEqual([TEST_SAMPLE]);
  });

  test('test() fails as bad_output when the sample is not translated', async () => {
    const { adapter } = setup([{ body: deeplReply([TEST_SAMPLE]) }]);
    await expect(adapter.test('zh-Hans', new AbortController().signal)).rejects.toMatchObject({ kind: 'bad_output' });
  });

  test('test() passes errors through', async () => {
    const { adapter } = setup([{ status: 403, body: '{"message":"Forbidden"}' }]);
    await expect(adapter.test('zh-Hant', new AbortController().signal)).rejects.toMatchObject({ kind: 'auth' });
  });
});

describe('DeepL errors with the shipped preset', () => {
  const shipped = (shippedPresets as unknown as Preset[]).find(p => p.id === 'deepl');

  test('the shipped preset exists and is a DeepL preset', () => {
    expect(shipped).toBeDefined();
    expect(shipped!.kind).toBe('deepl');
  });

  const cases: [string, Reply, string][] = [
    ['456 quota', { status: 456, body: JSON.stringify({ message: 'Quota exceeded' }) }, 'quota'],
    ['403 bad key', { status: 403, body: JSON.stringify({ message: 'Authorization failure, check auth_key' }) }, 'auth'],
    ['401', { status: 401, body: '' }, 'auth'],
    ['413 too large', { status: 413, body: JSON.stringify({ message: 'Request Entity Too Large' }) }, 'context_length'],
    ['400 naming context', { status: 400, body: JSON.stringify({ message: 'maximum context exceeded' }) }, 'bad_request'],
    ['429', { status: 429, body: JSON.stringify({ message: 'Too many requests' }) }, 'rate_limit'],
    ['529', { status: 529, body: JSON.stringify({ message: 'Too many requests, high load' }) }, 'overloaded'],
    ['503 HTML with billing link', { status: 503, body: '<html>Service Unavailable <a href="/billing">Billing</a></html>' }, 'overloaded'],
    ['502 HTML', { status: 502, body: '<html>Bad Gateway</html>' }, 'overloaded'],
  ];
  test.each(cases)('%s', async (_name, reply, kind) => {
    const { adapter } = setup([reply], PAID_KEY, shipped!, config());
    const err = await adapter.translateBatch(request([SEGMENTS[0]])).catch(e => e);
    expect(err).toBeInstanceOf(TranslationError);
    expect((err as TranslationError).kind).toBe(kind);
  });
});
