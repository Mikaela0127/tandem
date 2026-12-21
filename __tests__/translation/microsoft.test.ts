import { TEST_SAMPLE } from '../../main/translation/prompt';
import shippedPresets from '../../main/translation/presets/providers.json';
import { createMicrosoftAdapter } from '../../main/translation/providers/microsoft';
import {
  AdapterDeps,
  BatchRequest,
  Preset,
  ProviderConfig,
  Segment,
  TranslationError,
} from '../../main/translation/providers/types';

const KEY = '7f3a9c2e5b1d4f6a8c0e2b4d6f8a0c2e';

const preset = (over: Partial<Preset> = {}): Preset => ({
  id: 'microsoft',
  name: 'Microsoft Translator',
  group: 'mt',
  kind: 'microsoft',
  baseUrl: 'https://api.cognitive.microsofttranslator.com',
  auth: { header: 'Ocp-Apim-Subscription-Key', prefix: '' },
  keyUrl: null,
  docsUrl: 'https://learn.microsoft.com/azure/ai-services/translator/',
  fields: [{ name: 'region', label: 'Region', required: false, pattern: '[A-Za-z0-9-]{1,64}' }],
  limits: { concurrency: 4, rpm: 60, batchSegments: 100, batchChars: 20000 },
  models: [{ id: 'default', recommended: true, reasoning: 'off' }],
  filtersExplicit: false,
  errors: [],
  targetCodes: { 'zh-Hans': 'zh-Hans', 'zh-Hant': 'zh-Hant' },
  free: { unit: 'characters', perMonth: 2000000, resets: 'monthly' },
  notices: [],
  recommendOrder: 3,
  ...over,
});

const config = (over: Partial<ProviderConfig> = {}): ProviderConfig => ({
  id: 'c1',
  presetId: 'microsoft',
  model: 'default',
  values: { region: 'westeurope' },
  ...over,
});

type Reply = { status?: number; body: string; headers?: Record<string, string> };

function setup(
  replies: Reply[] | ((url: string, init: RequestInit) => Reply),
  key = KEY,
  p = preset(),
  c = config(),
) {
  const queue = Array.isArray(replies) ? [...replies] : null;
  // The clock moves only while a request is in flight, so test() measures 300 ms.
  let t = 5000;
  const fetch = jest.fn(async (url: string, init: RequestInit) => {
    t += 300;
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
  const getKey = jest.fn(async () => key);
  const deps: AdapterDeps = { fetch: fetch as unknown as typeof globalThis.fetch, getKey, now: () => t };
  return { adapter: createMicrosoftAdapter(p, c, deps), fetch, getKey };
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

// Real shape of a v3.0 translate reply with `from` given (no detectedLanguage).
const msReply = (texts: string[], to = 'zh-Hans') =>
  JSON.stringify(texts.map(text => ({ translations: [{ text, to }] })));

// Real shape of a v3.0 error body: six-digit code = HTTP status + three digits.
const msError = (code: number, message: string) => JSON.stringify({ error: { code, message } });

const SEGMENTS = [
  seg(4, 'She <i1>did not</i1> look back.'),
  seg(5, 'Tom &amp; Jerry ran.\nThen they stopped.'),
];

describe('Microsoft request', () => {
  test('exact request: URL, headers and body', async () => {
    const { adapter, fetch, getKey } = setup([
      { body: msReply(['她没有回头。', '汤姆 &amp; 杰瑞跑了。<br>然后他们停下了。']) },
    ]);
    const signal = new AbortController().signal;
    await adapter.translateBatch(
      request(SEGMENTS, { signal, previous: [{ source: 'Earlier.', translation: '更早。' }] }),
    );
    expect(getKey).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe(
      'https://api.cognitive.microsofttranslator.com/translate?api-version=3.0&from=en&to=zh-Hans&textType=html',
    );
    expect(init.method).toBe('POST');
    expect(init.signal).toBe(signal);
    expect(init.headers).toEqual({
      'Content-Type': 'application/json; charset=UTF-8',
      'Ocp-Apim-Subscription-Key': KEY,
      'Ocp-Apim-Subscription-Region': 'westeurope',
      'X-Tandem-Guard': '1',
    });
    // No context for machine translation (6.3): the previous segment is not sent.
    expect(JSON.parse(init.body as string)).toEqual([
      { Text: 'She did not look back.' },
      { Text: 'Tom &amp; Jerry ran.<br>Then they stopped.' },
    ]);
  });

  test('no region header for a Global resource (no region value, or a blank one)', async () => {
    const a = setup([{ body: msReply(['她没有回头。']) }], KEY, preset(), config({ values: undefined }));
    await a.adapter.translateBatch(request([SEGMENTS[0]]));
    expect(a.fetch.mock.calls[0][1].headers).not.toHaveProperty('Ocp-Apim-Subscription-Region');

    const b = setup([{ body: msReply(['她没有回头。']) }], KEY, preset(), config({ values: { region: '  ' } }));
    await b.adapter.translateBatch(request([SEGMENTS[0]]));
    expect(b.fetch.mock.calls[0][1].headers).not.toHaveProperty('Ocp-Apim-Subscription-Region');
  });

  test('a region value that could inject a header is refused before the key is read', async () => {
    const { adapter, fetch, getKey } = setup([], KEY, preset(), config({ values: { region: 'eastus\r\nX-Evil: 1' } }));
    await expect(adapter.translateBatch(request([SEGMENTS[0]]))).rejects.toMatchObject({ kind: 'bad_request' });
    expect(fetch).not.toHaveBeenCalled();
    expect(getKey).not.toHaveBeenCalled();
  });

  test('Traditional Chinese and preset target codes; the query is built as a plain string', async () => {
    const a = setup([{ body: msReply(['她沒有回頭。'], 'zh-Hant') }]);
    await a.adapter.translateBatch(request([SEGMENTS[0]], { target: 'zh-Hant' }));
    expect(a.fetch.mock.calls[0][0]).toBe(
      'https://api.cognitive.microsofttranslator.com/translate?api-version=3.0&from=en&to=zh-Hant&textType=html',
    );

    const b = setup([{ body: msReply(['她沒有回頭。'], 'zh-Hant') }], KEY, preset({ targetCodes: undefined }));
    await b.adapter.translateBatch(request([SEGMENTS[0]], { target: 'zh-Hant' }));
    expect(b.fetch.mock.calls[0][0]).toContain('&to=zh-Hant&');
  });

  test('a malformed target code is refused, never put into the query', async () => {
    const { adapter, fetch } = setup([], KEY, preset({ targetCodes: { 'zh-Hans': 'zh-Hans&to=fr' } }));
    await expect(adapter.translateBatch(request([SEGMENTS[0]]))).rejects.toMatchObject({ kind: 'bad_request' });
    expect(fetch).not.toHaveBeenCalled();
  });

  test('a regional or custom-domain base URL; a base already ending in /translate is not doubled', async () => {
    const a = setup(
      [{ body: msReply(['她没有回头。']) }],
      KEY,
      preset(),
      config({ baseUrl: 'https://my-translator.cognitiveservices.azure.com/translator/text/v3.0/' }),
    );
    await a.adapter.translateBatch(request([SEGMENTS[0]]));
    expect(a.fetch.mock.calls[0][0]).toBe(
      'https://my-translator.cognitiveservices.azure.com/translator/text/v3.0/translate?api-version=3.0&from=en&to=zh-Hans&textType=html',
    );

    const b = setup(
      [{ body: msReply(['她没有回头。']) }],
      KEY,
      preset({ baseUrl: 'https://api-eur.cognitive.microsofttranslator.com/translate' }),
    );
    await b.adapter.translateBatch(request([SEGMENTS[0]]));
    expect(b.fetch.mock.calls[0][0]).toBe(
      'https://api-eur.cognitive.microsofttranslator.com/translate?api-version=3.0&from=en&to=zh-Hans&textType=html',
    );
  });

  test('a base URL with http, a query or credentials is refused before anything is sent', async () => {
    for (const baseUrl of [
      'http://api.cognitive.microsofttranslator.com',
      'https://api.cognitive.microsofttranslator.com?x=1',
      'https://user@api.cognitive.microsofttranslator.com',
    ]) {
      const { adapter, fetch, getKey } = setup([], KEY, preset(), config({ baseUrl }));
      await expect(adapter.translateBatch(request([SEGMENTS[0]]))).rejects.toMatchObject({ kind: 'bad_request' });
      expect(fetch).not.toHaveBeenCalled();
      expect(getKey).not.toHaveBeenCalled();
    }
  });

  test('extra headers are merged but can never replace the key or region header', async () => {
    const { adapter, fetch } = setup(
      [{ body: msReply(['她没有回头。']) }],
      KEY,
      preset({ extraHeaders: { 'X-ClientTraceId': 'abc' } }),
      config({
        extraHeaders: {
          'ocp-apim-subscription-key': 'other',
          'OCP-APIM-SUBSCRIPTION-REGION': 'eastus',
          'X-Reader': 'r',
        },
      }),
    );
    await adapter.translateBatch(request([SEGMENTS[0]]));
    expect(fetch.mock.calls[0][1].headers).toEqual({
      'X-ClientTraceId': 'abc',
      'X-Reader': 'r',
      'Content-Type': 'application/json; charset=UTF-8',
      'Ocp-Apim-Subscription-Key': KEY,
      'Ocp-Apim-Subscription-Region': 'westeurope',
      'X-Tandem-Guard': '1',
    });
  });

  test('the key is read for every request and trimmed; a missing key is auth without a request', async () => {
    const a = setup(() => ({ body: msReply(['她没有回头。']) }), `\t${KEY} `);
    await a.adapter.translateBatch(request([SEGMENTS[0]]));
    await a.adapter.translateBatch(request([SEGMENTS[0]]));
    expect(a.getKey).toHaveBeenCalledTimes(2);
    expect((a.fetch.mock.calls[1][1].headers as Record<string, string>)['Ocp-Apim-Subscription-Key']).toBe(KEY);

    const b = setup([], '');
    await expect(b.adapter.translateBatch(request([SEGMENTS[0]]))).rejects.toMatchObject({ kind: 'auth' });
    expect(b.fetch).not.toHaveBeenCalled();
  });

  test('a changed key is used for the next request: nothing is cached', async () => {
    const SECOND = '0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e';
    const keys = [KEY, SECOND];
    const { adapter, fetch, getKey } = setup(() => ({ body: msReply(['她没有回头。']) }));
    getKey.mockImplementation(async () => keys.shift()!);
    await adapter.translateBatch(request([SEGMENTS[0]]));
    await adapter.translateBatch(request([SEGMENTS[0]]));
    expect((fetch.mock.calls[0][1].headers as Record<string, string>)['Ocp-Apim-Subscription-Key']).toBe(KEY);
    expect((fetch.mock.calls[1][1].headers as Record<string, string>)['Ocp-Apim-Subscription-Key']).toBe(SECOND);
  });

  test('an empty batch sends nothing', async () => {
    const { adapter, fetch, getKey } = setup([]);
    const r = await adapter.translateBatch(request([]));
    expect(r).toEqual({ translations: new Map(), finish: 'complete', model: 'default', usage: { billedChars: 0 } });
    expect(fetch).not.toHaveBeenCalled();
    expect(getKey).not.toHaveBeenCalled();
  });
});

describe('Microsoft reply', () => {
  test('maps by position to segment indexes, back in the segment format', async () => {
    const { adapter } = setup([
      { body: msReply(['她<b>没有</b>回头。', '汤姆 &amp; 杰瑞跑了。<br/>然后他们停下了。']) },
    ]);
    const r = await adapter.translateBatch(request(SEGMENTS));
    expect(r.finish).toBe('complete');
    expect(r.model).toBe('default');
    expect([...r.translations.entries()]).toEqual([
      [4, '她没有回头。'],
      [5, '汤姆 &amp; 杰瑞跑了。\n然后他们停下了。'],
    ]);
  });

  test('invalid or malformed items are left out so the caller retries them', async () => {
    const segments = [
      seg(0, 'She did not look back.'),
      seg(1, 'He walked into the room slowly.'),
      seg(2, 'They waited for a long time.'),
      seg(3, 'The door closed behind them.'),
    ];
    const body = JSON.stringify([
      { translations: [{ text: 'She did not look back.', to: 'zh-Hans' }] }, // echo
      { translations: [] }, // nothing
      { translations: [{ text: '他们等了很久。', to: 'zh-Hans' }] },
      null,
    ]);
    const { adapter } = setup([{ body }]);
    const r = await adapter.translateBatch(request(segments));
    expect([...r.translations.keys()]).toEqual([2]);
  });

  test('billed characters: X-metered-usage when sent', async () => {
    const { adapter } = setup([
      { body: msReply(['她没有回头。', '汤姆 &amp; 杰瑞跑了。<br>然后他们停下了。']), headers: { 'X-metered-usage': '61' } },
    ]);
    const r = await adapter.translateBatch(request(SEGMENTS));
    expect(r.usage).toEqual({ billedChars: 61 });
  });

  test('billed characters: the characters sent, tags included, without the header (or a malformed one)', async () => {
    const sent = 'She did not look back.'.length + 'Tom &amp; Jerry ran.<br>Then they stopped.'.length;
    const a = setup([{ body: msReply(['她没有回头。', '汤姆 &amp; 杰瑞跑了。<br>然后他们停下了。']) }]);
    expect((await a.adapter.translateBatch(request(SEGMENTS))).usage).toEqual({ billedChars: sent });

    const b = setup([
      { body: msReply(['她没有回头。', '汤姆 &amp; 杰瑞跑了。<br>然后他们停下了。']), headers: { 'X-metered-usage': 'abc' } },
    ]);
    expect((await b.adapter.translateBatch(request(SEGMENTS))).usage).toEqual({ billedChars: sent });
  });

  test('a different number of items is bad_output', async () => {
    const { adapter } = setup([{ body: msReply(['她没有回头。']) }]);
    await expect(adapter.translateBatch(request(SEGMENTS))).rejects.toMatchObject({ kind: 'bad_output' });
  });

  test('an unreadable or unexpected body is bad_output', async () => {
    const a = setup([{ body: '<html>Bad gateway</html>' }]);
    await expect(a.adapter.translateBatch(request([SEGMENTS[0]]))).rejects.toMatchObject({ kind: 'bad_output' });
    const b = setup([{ body: JSON.stringify({ translations: [{ text: '她没有回头。' }] }) }]);
    await expect(b.adapter.translateBatch(request([SEGMENTS[0]]))).rejects.toMatchObject({ kind: 'bad_output' });
  });
});

describe('Microsoft errors (empty preset errors: adapter defaults)', () => {
  const run = async (reply: Reply, p = preset()) => {
    const { adapter } = setup([reply], KEY, p);
    const err = await adapter.translateBatch(request([SEGMENTS[0]])).catch(e => e);
    expect(err).toBeInstanceOf(TranslationError);
    return err as TranslationError;
  };

  test('403001 (free tier quota used up) is quota, not auth; no known reset time for a monthly allowance', async () => {
    const err = await run({
      status: 403,
      body: msError(403001, 'The operation is not allowed because the subscription has exceeded its free quota.'),
    });
    expect(err.kind).toBe('quota');
    expect(err.status).toBe(403);
    expect(err.code).toBe('403001');
    expect(err.resetAt).toBeUndefined();
  });

  test('a daily-reset preset gets a reset time on quota', async () => {
    const err = await run(
      { status: 403, body: msError(403001, 'free quota exceeded') },
      preset({ free: { unit: 'characters', perDay: 1000, resets: 'daily-utc' } }),
    );
    expect(err.kind).toBe('quota');
    expect(err.resetAt).toBe(Date.UTC(1970, 0, 2));
  });

  test('401000 and other 401/403 codes are auth', async () => {
    expect(
      (await run({
        status: 401,
        body: msError(401000, 'The request is not authorized because credentials are missing or invalid.'),
      })).kind,
    ).toBe('auth');
    expect((await run({ status: 401, body: msError(401015, 'The credentials provided are for the Speech API.') })).kind).toBe(
      'auth',
    );
    expect((await run({ status: 403, body: msError(403000, 'The operation is not allowed.') })).kind).toBe('auth');
    expect((await run({ status: 403, body: '' })).kind).toBe('auth');
  });

  test('429000-429003 are rate_limit, with Retry-After when given', async () => {
    for (const code of [429000, 429001, 429002, 429003]) {
      const err = await run({
        status: 429,
        body: msError(code, 'The server rejected the request because the client has exceeded request limits.'),
        headers: { 'Retry-After': '12' },
      });
      expect(err.kind).toBe('rate_limit');
      expect(err.code).toBe(String(code));
      expect(err.retryAfterMs).toBe(12000);
    }
  });

  test('400xxx are bad_request (never context_length)', async () => {
    expect((await run({ status: 400, body: msError(400036, 'The target language ("To" field) is missing or invalid.') })).kind).toBe(
      'bad_request',
    );
    expect((await run({ status: 400, body: msError(400050, 'The input text is too long.') })).kind).toBe('bad_request');
    expect((await run({ status: 400, body: msError(400077, 'The maximum request size has been exceeded.') })).kind).toBe(
      'bad_request',
    );
  });

  test('408 is timeout; 500000 and 503000 are overloaded', async () => {
    expect((await run({ status: 408, body: msError(408001, 'The translation system requested is being prepared.') })).kind).toBe(
      'timeout',
    );
    expect((await run({ status: 500, body: msError(500000, 'An unexpected error occurred.') })).kind).toBe('overloaded');
    expect((await run({ status: 503, body: msError(503000, 'Service is temporarily unavailable.') })).kind).toBe(
      'overloaded',
    );
  });

  test('a 5xx gateway page with a billing link is overloaded (retried), never payment', async () => {
    const page = '<html><body>Service Unavailable. <a href="/billing">Billing</a></body></html>';
    for (const status of [500, 502, 503, 504]) {
      expect((await run({ status, body: page })).kind).toBe('overloaded');
    }
  });

  test('a preset signal is checked before the adapter defaults', async () => {
    const err = await run(
      { status: 403, body: msError(403001, 'free quota exceeded') },
      preset({ errors: [{ kind: 'payment', code: '403001' }] }),
    );
    expect(err.kind).toBe('payment');
  });

  test('the key never appears in the provider message', async () => {
    const err = await run({
      status: 401,
      body: msError(401000, `Invalid subscription key ${KEY}; header Ocp-Apim-Subscription-Key: ${KEY}`),
    });
    expect(err.providerMessage).toBeDefined();
    expect(err.providerMessage).not.toContain(KEY);
    expect(err.message).not.toContain(KEY);
  });

  test('a network failure is network, redacted; an abort is aborted', async () => {
    const netFetch = jest.fn(async () => {
      throw new TypeError(`Network request failed (${KEY})`);
    });
    const net = createMicrosoftAdapter(preset(), config(), { fetch: netFetch as any, getKey: async () => KEY });
    const e1 = await net.translateBatch(request([SEGMENTS[0]])).catch(e => e);
    expect(e1).toMatchObject({ kind: 'network' });
    expect(e1.providerMessage).not.toContain(KEY);

    const ctrl = new AbortController();
    const abortFetch = jest.fn(async () => {
      ctrl.abort();
      const e = new Error('Aborted');
      e.name = 'AbortError';
      throw e;
    });
    const ab = createMicrosoftAdapter(preset(), config(), { fetch: abortFetch as any, getKey: async () => KEY });
    await expect(ab.translateBatch(request([SEGMENTS[0]], { signal: ctrl.signal }))).rejects.toMatchObject({
      kind: 'aborted',
    });
  });
});

describe('Microsoft adapter surface', () => {
  test('kind, model, no listModels, and the key is not in results', async () => {
    const { adapter } = setup([{ body: msReply(['她没有回头。']) }]);
    expect(adapter.kind).toBe('microsoft');
    expect(adapter.model).toBe('default');
    expect(adapter.listModels).toBeUndefined();
    const r = await adapter.translateBatch(request([SEGMENTS[0]]));
    expect(JSON.stringify({ ...r, translations: [...r.translations] })).not.toContain(KEY);
  });

  test('model falls back to the preset model when the config has none', () => {
    const { adapter } = setup([], KEY, preset(), config({ model: '' }));
    expect(adapter.model).toBe('default');
  });

  test('test() translates TEST_SAMPLE and reports the time', async () => {
    const { adapter, fetch } = setup([
      {
        body: msReply(['马拉走到那座古老的石桥时，雨已经停了。她在那里等了一个小时，数着对岸的灯笼，直到她的哥哥终于来了。']),
        headers: { 'X-metered-usage': String(TEST_SAMPLE.length) },
      },
    ]);
    const signal = new AbortController().signal;
    const r = await adapter.test('zh-Hans', signal);
    expect(r.sample).toContain('石桥');
    expect(r.ms).toBe(300);
    expect(r.usage).toEqual({ billedChars: TEST_SAMPLE.length });
    const [, init] = fetch.mock.calls[0];
    expect(init.signal).toBe(signal);
    expect(JSON.parse(init.body as string)).toEqual([{ Text: TEST_SAMPLE }]);
  });

  test('test() fails as bad_output when the sample comes back untranslated', async () => {
    const { adapter } = setup([{ body: msReply([TEST_SAMPLE]) }]);
    await expect(adapter.test('zh-Hans', new AbortController().signal)).rejects.toMatchObject({ kind: 'bad_output' });
  });

  test('test() passes errors through (quota stays quota)', async () => {
    const { adapter } = setup([{ status: 403, body: msError(403001, 'free quota exceeded') }]);
    await expect(adapter.test('zh-Hant', new AbortController().signal)).rejects.toMatchObject({ kind: 'quota' });
  });
});

describe('Microsoft errors with the shipped preset', () => {
  const shipped = (shippedPresets as unknown as Preset[]).find(p => p.id === 'microsoft');

  test('the shipped preset exists and is a Microsoft preset', () => {
    expect(shipped).toBeDefined();
    expect(shipped!.kind).toBe('microsoft');
  });

  const cases: [string, Reply, string][] = [
    ['403001 free quota', { status: 403, body: msError(403001, 'The subscription has exceeded its free quota.') }, 'quota'],
    ['403000 not allowed', { status: 403, body: msError(403000, 'The operation is not allowed.') }, 'auth'],
    ['401000 bad key', { status: 401, body: msError(401000, 'Credentials are missing or invalid.') }, 'auth'],
    ['401015 wrong service', { status: 401, body: msError(401015, 'The credentials provided are for the Speech API.') }, 'auth'],
    ['429001', { status: 429, body: msError(429001, 'The server rejected the request because the client has exceeded request limits.') }, 'rate_limit'],
    ['400050 text too long', { status: 400, body: msError(400050, 'The input text is too long.') }, 'bad_request'],
    ['408001', { status: 408, body: msError(408001, 'The translation system requested is being prepared.') }, 'timeout'],
    ['503000', { status: 503, body: msError(503000, 'Service is temporarily unavailable.') }, 'overloaded'],
    ['502 HTML with billing link', { status: 502, body: '<html>Bad Gateway <a href="/billing">Billing</a></html>' }, 'overloaded'],
  ];
  test.each(cases)('%s', async (_name, reply, kind) => {
    const { adapter } = setup([reply], KEY, shipped!, config());
    const err = await adapter.translateBatch(request([SEGMENTS[0]])).catch(e => e);
    expect(err).toBeInstanceOf(TranslationError);
    expect((err as TranslationError).kind).toBe(kind);
  });
});
