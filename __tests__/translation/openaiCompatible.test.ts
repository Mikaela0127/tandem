import { buildSystemParts, buildUserMessage, TEST_SAMPLE } from '../../main/translation/prompt';
import { createOpenAICompatibleAdapter } from '../../main/translation/providers/openaiCompatible';
import {
  AdapterDeps,
  BatchRequest,
  Preset,
  ProviderConfig,
  Segment,
  TranslationError,
} from '../../main/translation/providers/types';

// Test keys only: never a real key. No recognisable prefix (sk-, gsk_...), so the
// redaction tests pass only if the adapter hands its own key to redact(), as it
// must for Zhipu, Gemini, Cloudflare and custom keys.
const KEY = 'zhipuStyleTestKey0123.abcdefghijXYZ';
const NOW = Date.UTC(2026, 11, 20, 15, 30, 0);

const preset = (over: Partial<Preset> = {}): Preset => ({
  id: 'p',
  name: 'P',
  group: 'international',
  kind: 'openai-compatible',
  baseUrl: 'https://api.example.com/v1',
  chatPath: '/chat/completions',
  modelsPath: '/models',
  auth: { header: 'Authorization', prefix: 'Bearer ' },
  keyUrl: null,
  docsUrl: 'https://example.com',
  request: { maxTokensField: 'max_tokens', systemRole: 'system', temperature: 0.3 },
  limits: { concurrency: 2, rpm: 60, batchSegments: 10, batchChars: 2500 },
  models: [{ id: 'm1', reasoning: 'off', recommended: true }],
  filtersExplicit: false,
  errors: [],
  notices: [],
  recommendOrder: 1,
  ...over,
});

const config = (over: Partial<ProviderConfig> = {}): ProviderConfig => ({
  id: 'c1',
  presetId: 'p',
  model: 'm1',
  ...over,
});

const SEGMENTS: Segment[] = [
  { index: 7, text: 'She <i1>did not</i1> look back.', hash: 'h7' },
  { index: 8, text: 'The rain had stopped by then.', hash: 'h8' },
];

const WORK = {
  title: 'A Title',
  fandoms: ['Some Fandom'],
  relationships: [],
  characters: ['Mara'],
  rating: 'Teen And Up Audiences',
};

function request(over: Partial<BatchRequest> = {}): BatchRequest {
  return {
    segments: SEGMENTS,
    target: 'zh-Hant',
    work: WORK,
    terms: [],
    previous: [],
    signal: new AbortController().signal,
    ...over,
  };
}

const GOOD_REPLY = '<seg id="1">她<i1>沒有</i1>回頭。</seg>\n<seg id="2">那時雨已經停了。</seg>\n<end/>';

function completion(content: unknown, over: Record<string, unknown> = {}, finish: string | null = 'stop') {
  return {
    id: 'chatcmpl-1',
    object: 'chat.completion',
    created: 1766244600,
    model: 'm1-2026-12-01',
    choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: finish }],
    usage: { prompt_tokens: 900, completion_tokens: 40, total_tokens: 940 },
    ...over,
  };
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });

type Call = { url: string; init: RequestInit };

function setup(
  responses: (Response | Error | ((init: RequestInit) => Response | Promise<Response>))[],
  opts: { preset?: Partial<Preset>; config?: Partial<ProviderConfig>; key?: string } = {},
) {
  const calls: Call[] = [];
  const queue = [...responses];
  const fetchMock = jest.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    const next = queue.shift();
    if (!next) throw new Error('unexpected fetch');
    if (next instanceof Error) throw next;
    if (typeof next === 'function') return next(init ?? {});
    return next;
  });
  const getKey = jest.fn(async () => opts.key ?? KEY);
  const deps: AdapterDeps = { fetch: fetchMock as unknown as typeof fetch, getKey, now: () => NOW };
  const adapter = createOpenAICompatibleAdapter(preset(opts.preset), config(opts.config), deps);
  const body = (i = 0) => JSON.parse(String(calls[i].init.body));
  const headers = (i = 0) => calls[i].init.headers as Record<string, string>;
  return { adapter, calls, fetchMock, getKey, body, headers };
}

async function caught(p: Promise<unknown>): Promise<TranslationError> {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(TranslationError);
    return e as TranslationError;
  }
  throw new Error('expected a TranslationError');
}

describe('request', () => {
  test('exact URL, headers and body', async () => {
    const t = setup([json(completion(GOOD_REPLY))]);
    const req = request({ instructions: 'Keep honorifics.' });
    await t.adapter.translateBatch(req);

    expect(t.calls).toHaveLength(1);
    expect(t.calls[0].url).toBe('https://api.example.com/v1/chat/completions');
    expect(t.calls[0].init.method).toBe('POST');
    expect(t.calls[0].init.signal).toBe(req.signal);
    expect(t.headers()).toEqual({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${KEY}`,
      'X-Tandem-Guard': '1',
    });
    const sys = buildSystemParts('zh-Hant', WORK, { instructions: 'Keep honorifics.', hasTerms: false });
    expect(t.body()).toEqual({
      model: 'm1',
      messages: [
        { role: 'system', content: `${sys.rules}\n\n${sys.work}` },
        { role: 'user', content: buildUserMessage(req) },
      ],
      max_tokens: 4096,
      temperature: 0.3,
      stream: false,
    });
    // Key order: the fixed fields first, extraBody after (5.2).
    expect(Object.keys(t.body())).toEqual(['model', 'messages', 'max_tokens', 'temperature', 'stream']);
  });

  test('a tag batch is sent with the tag prompt (design 11.1)', async () => {
    const t = setup([json(completion('<seg id="1">甜文</seg>\n<end/>'))]);
    const req = request({ segments: [{ index: 0, text: 'Fluff', hash: '' }], purpose: 'tags' });
    const result = await t.adapter.translateBatch(req);
    const sys = buildSystemParts('zh-Hant', WORK, { hasTerms: false, purpose: 'tags' });
    expect(t.body().messages[0].content).toBe(`${sys.rules}\n\n${sys.work}`);
    expect(t.body().messages[0].content).toContain('You translate tags');
    expect(t.body().messages[0].content).not.toContain('A Title');
    expect(result.translations.get(0)).toBe('甜文');
  });

  test('a tag batch keeps short translations and tags kept in English (design 11.1)', async () => {
    const reply = '<seg id="1">原神</seg>\n<seg id="2">Fate/Grand Order</seg>\n<end/>';
    const segments = [
      { index: 0, text: '原神 | Genshin Impact (Video Game)', hash: '' },
      { index: 1, text: 'Fate/Grand Order', hash: '' },
    ];
    const t = setup([json(completion(reply)), json(completion(reply))]);
    const tags = await t.adapter.translateBatch(request({ segments, purpose: 'tags' }));
    expect([...tags.translations.entries()]).toEqual([
      [0, '原神'],
      [1, 'Fate/Grand Order'],
    ]);
    const chapter = await t.adapter.translateBatch(request({ segments }));
    expect(chapter.translations.size).toBe(0);
  });

  test('term rules are included only when the request has terms', async () => {
    const t = setup([json(completion(GOOD_REPLY))]);
    const req = request({ terms: [{ source: 'Mara', target: '瑪拉' }] });
    await t.adapter.translateBatch(req);
    const sys = buildSystemParts('zh-Hant', WORK, { hasTerms: true });
    expect(t.body().messages[0].content).toBe(`${sys.rules}\n\n${sys.work}`);
    expect(t.body().messages[1].content).toBe(buildUserMessage(req));
    expect(t.body().messages[1].content).toContain('<terms>');
  });

  test('terms that are all unusable give no term rules and no <terms> block', async () => {
    const t = setup([json(completion(GOOD_REPLY)), json(completion(GOOD_REPLY))]);
    // An unfinished entry (empty target) and a source that is blank once rendered.
    await t.adapter.translateBatch(request({ terms: [{ source: 'Mara', target: '' }, { source: '<i1></i1>', target: '瑪拉' }] }));
    await t.adapter.translateBatch(request({ terms: [] }));
    const sys = buildSystemParts('zh-Hant', WORK, { hasTerms: false });
    expect(t.body(0).messages[0].content).toBe(`${sys.rules}\n\n${sys.work}`);
    // Byte-identical to a batch without a glossary, so the cached prefix is shared.
    expect(t.body(0).messages).toEqual(t.body(1).messages);
    expect(t.body(0).messages[1].content).not.toContain('<terms>');
  });

  test('OpenAI-style preset: developer role, max_completion_tokens, store false, no temperature', async () => {
    const t = setup([json(completion(GOOD_REPLY))], {
      preset: {
        baseUrl: 'https://api.openai.com/v1',
        request: {
          maxTokensField: 'max_completion_tokens',
          systemRole: 'developer',
          temperature: null,
          extraBody: { reasoning_effort: 'none', store: false, prompt_cache_options: { mode: 'explicit' } },
        },
        response: { cachedInputPath: 'usage.prompt_tokens_details.cached_tokens' },
        models: [{ id: 'gpt-6-luna', reasoning: 'off' }],
      },
      config: { model: 'gpt-6-luna' },
    });
    await t.adapter.translateBatch(request());
    const b = t.body();
    expect(t.calls[0].url).toBe('https://api.openai.com/v1/chat/completions');
    expect(b.messages[0].role).toBe('developer');
    expect(b.max_completion_tokens).toBe(4096);
    expect(b).not.toHaveProperty('max_tokens');
    expect(b).not.toHaveProperty('temperature');
    expect(b).not.toHaveProperty('n');
    expect(b.store).toBe(false);
    expect(b.reasoning_effort).toBe('none');
    expect(b.prompt_cache_options).toEqual({ mode: 'explicit' });
    expect(b.stream).toBe(false);
  });

  test('DeepSeek-style thinking switch is sent', async () => {
    const t = setup([json(completion(GOOD_REPLY))], {
      preset: {
        baseUrl: 'https://api.deepseek.com',
        request: { maxTokensField: 'max_tokens', systemRole: 'system', temperature: null, extraBody: { thinking: { type: 'disabled' } } },
      },
    });
    await t.adapter.translateBatch(request());
    expect(t.calls[0].url).toBe('https://api.deepseek.com/chat/completions');
    expect(t.body().thinking).toEqual({ type: 'disabled' });
    expect(t.body()).not.toHaveProperty('temperature');
  });

  test('defaults when the preset has no request block or chatPath', async () => {
    const t = setup([json(completion(GOOD_REPLY))], { preset: { request: undefined, chatPath: undefined } });
    await t.adapter.translateBatch(request());
    expect(t.calls[0].url).toBe('https://api.example.com/v1/chat/completions');
    expect(t.body().messages[0].role).toBe('system');
    expect(t.body().max_tokens).toBe(4096);
    expect(t.body()).not.toHaveProperty('temperature');
  });

  test('custom chatPath and a trailing slash on the base URL', async () => {
    const t = setup([json(completion(GOOD_REPLY))], {
      preset: { baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/', chatPath: 'chat/completions' },
    });
    await t.adapter.translateBatch(request());
    expect(t.calls[0].url).toBe('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
  });

  test('base URL placeholders are filled from config values', async () => {
    const t = setup([json(completion(GOOD_REPLY))], {
      preset: {
        baseUrl: 'https://api.cloudflare.com/client/v4/accounts/{accountId}/ai/v1',
        fields: [{ name: 'accountId', label: 'Account ID', required: true, pattern: '[0-9a-f]{32}' }],
      },
      config: { values: { accountId: '0123456789abcdef0123456789abcdef' } },
    });
    await t.adapter.translateBatch(request());
    expect(t.calls[0].url).toBe(
      'https://api.cloudflare.com/client/v4/accounts/0123456789abcdef0123456789abcdef/ai/v1/chat/completions',
    );
  });

  test('the config base URL overrides the preset', async () => {
    const t = setup([json(completion(GOOD_REPLY))], { config: { baseUrl: 'https://proxy.example.org/openai/v1' } });
    await t.adapter.translateBatch(request());
    expect(t.calls[0].url).toBe('https://proxy.example.org/openai/v1/chat/completions');
  });

  test('an invalid base URL fails before the key is read or anything is sent', async () => {
    const t = setup([], { config: { baseUrl: 'http://api.example.com/v1' } });
    const e = await caught(t.adapter.translateBatch(request()));
    expect(e.kind).toBe('bad_request');
    expect(t.fetchMock).not.toHaveBeenCalled();
    expect(t.getKey).not.toHaveBeenCalled();
  });

  test('a missing placeholder value fails without a request', async () => {
    const t = setup([], { preset: { baseUrl: 'https://{host}.example.com/v1' } });
    const e = await caught(t.adapter.translateBatch(request()));
    expect(e.kind).toBe('bad_request');
    expect(t.fetchMock).not.toHaveBeenCalled();
  });
});

describe('temperature', () => {
  test('config temperature overrides the preset', async () => {
    const t = setup([json(completion(GOOD_REPLY))], { config: { temperature: 0.7 } });
    await t.adapter.translateBatch(request());
    expect(t.body().temperature).toBe(0.7);
  });

  test('config temperature 0 is sent', async () => {
    const t = setup([json(completion(GOOD_REPLY))], { config: { temperature: 0 } });
    await t.adapter.translateBatch(request());
    expect(t.body().temperature).toBe(0);
  });

  test('config null or undefined falls back to the preset temperature', async () => {
    const t = setup([json(completion(GOOD_REPLY)), json(completion(GOOD_REPLY))], { config: { temperature: null } });
    await t.adapter.translateBatch(request());
    expect(t.body().temperature).toBe(0.3);
    const u = setup([json(completion(GOOD_REPLY))], { config: { temperature: undefined } });
    await u.adapter.translateBatch(request());
    expect(u.body().temperature).toBe(0.3);
  });

  test('config null and preset null send none', async () => {
    const t = setup([json(completion(GOOD_REPLY))], {
      preset: { request: { temperature: null } },
      config: { temperature: null },
    });
    await t.adapter.translateBatch(request());
    expect(t.body()).not.toHaveProperty('temperature');
  });

  test('preset null means do not send', async () => {
    const t = setup([json(completion(GOOD_REPLY))], { preset: { request: { temperature: null } } });
    await t.adapter.translateBatch(request());
    expect(t.body()).not.toHaveProperty('temperature');
  });

  test('a model marked noTemperature never gets one', async () => {
    const t = setup([json(completion(GOOD_REPLY))], {
      preset: { models: [{ id: 'm1', reasoning: 'forced', noTemperature: true }] },
      config: { temperature: 0.5 },
    });
    await t.adapter.translateBatch(request());
    expect(t.body()).not.toHaveProperty('temperature');
  });
});

describe('extraBody', () => {
  test('model extraBody is deep-merged over the preset extraBody, model wins', async () => {
    const presetExtra = { thinking: { type: 'disabled', budget: 0 }, do_sample: false, stop: ['x'] };
    const p = preset({
      request: { temperature: null, extraBody: presetExtra },
      models: [
        { id: 'm1', reasoning: 'off', extraBody: { thinking: { type: 'enabled' }, stop: ['y'], enable_thinking: false } },
      ],
    });
    const snapshot = JSON.stringify(p);
    const t = setup([json(completion(GOOD_REPLY))], { preset: p });
    await t.adapter.translateBatch(request());
    const b = t.body();
    expect(b.thinking).toEqual({ type: 'enabled', budget: 0 });
    expect(b.do_sample).toBe(false);
    expect(b.stop).toEqual(['y']);
    expect(b.enable_thinking).toBe(false);
    // The preset is data shared by every adapter: never modified.
    expect(JSON.stringify(p)).toBe(snapshot);
  });

  test('extraBody of another model in the preset is not used', async () => {
    const t = setup([json(completion(GOOD_REPLY))], {
      preset: {
        models: [
          { id: 'm1', reasoning: 'off' },
          { id: 'm2', reasoning: 'off', extraBody: { only_m2: true } },
        ],
      },
    });
    await t.adapter.translateBatch(request());
    expect(t.body()).not.toHaveProperty('only_m2');
  });

  test('a free-text model not in the preset still gets the preset extraBody', async () => {
    const t = setup([json(completion(GOOD_REPLY))], {
      preset: { request: { temperature: 0.2, extraBody: { reasoning: { effort: 'none' } } }, freeTextModel: true },
      config: { model: 'google/gemini-3.1-flash-lite' },
    });
    await t.adapter.translateBatch(request());
    expect(t.body().model).toBe('google/gemini-3.1-flash-lite');
    expect(t.body().reasoning).toEqual({ effort: 'none' });
    expect(t.body().temperature).toBe(0.2);
    expect(t.adapter.model).toBe('google/gemini-3.1-flash-lite');
  });

  test('extraBody cannot replace model, messages or stream, nor reach the prototype', async () => {
    const hostile = JSON.parse(
      '{"model":"other","messages":[],"stream":true,"__proto__":{"polluted":true},"top_p":0.9}',
    );
    const t = setup([json(completion(GOOD_REPLY))], {
      preset: { request: { temperature: null, extraBody: hostile }, models: [{ id: 'm1', reasoning: 'off', extraBody: { stream: true } }] },
    });
    await t.adapter.translateBatch(request());
    const b = t.body();
    expect(b.model).toBe('m1');
    expect(b.messages).toHaveLength(2);
    expect(b.stream).toBe(false);
    expect(b.top_p).toBe(0.9);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(b, 'polluted')).toBe(false);
  });

  test('extraBody may override the token limit and temperature', async () => {
    const t = setup([json(completion(GOOD_REPLY))], {
      preset: { request: { temperature: 0.3, extraBody: { max_tokens: 2048 } } },
      config: {},
    });
    await t.adapter.translateBatch(request());
    expect(t.body().max_tokens).toBe(2048);
    expect(t.body().temperature).toBe(0.3);

    const u = setup([json(completion(GOOD_REPLY))], {
      preset: { request: { temperature: 0.3 }, models: [{ id: 'm1', reasoning: 'off', extraBody: { temperature: 1 } }] },
      config: { temperature: 0.5 },
    });
    await u.adapter.translateBatch(request());
    expect(u.body().temperature).toBe(1);
  });
});

describe('headers and key', () => {
  test('the key is read per request and trimmed', async () => {
    const t = setup([json(completion(GOOD_REPLY)), json(completion(GOOD_REPLY))], { key: `  ${KEY}\n` });
    await t.adapter.translateBatch(request());
    await t.adapter.translateBatch(request());
    expect(t.getKey).toHaveBeenCalledTimes(2);
    expect(t.headers(0).Authorization).toBe(`Bearer ${KEY}`);
    expect(t.headers(1).Authorization).toBe(`Bearer ${KEY}`);
  });

  test('a custom auth header without prefix', async () => {
    const t = setup([json(completion(GOOD_REPLY))], { preset: { auth: { header: 'api-key', prefix: '' } } });
    await t.adapter.translateBatch(request());
    expect(t.headers()['api-key']).toBe(KEY);
    expect(t.headers()).not.toHaveProperty('Authorization');
  });

  test('extra headers from preset and config are merged; none can carry or replace the key', async () => {
    const t = setup([json(completion(GOOD_REPLY))], {
      preset: { extraHeaders: { 'HTTP-Referer': 'https://app.example', 'X-Title': 'Reader' } },
      config: {
        extraHeaders: {
          'X-Title': 'Mine',
          Authorization: 'Bearer stolen',
          authorization: 'Bearer stolen2',
          'content-type': 'text/plain',
          'X-Bad': 'a\r\nInjected: 1',
        },
      },
    });
    await t.adapter.translateBatch(request());
    expect(t.headers()).toEqual({
      'HTTP-Referer': 'https://app.example',
      'X-Title': 'Mine',
      'Content-Type': 'application/json',
      Authorization: `Bearer ${KEY}`,
      'X-Tandem-Guard': '1',
    });
  });

  test('a config header named like a custom auth header cannot replace the key', async () => {
    const t = setup([json(completion(GOOD_REPLY))], {
      preset: { auth: { header: 'X-Custom-Key', prefix: '' } },
      config: { extraHeaders: { 'x-custom-key': 'other' } },
    });
    await t.adapter.translateBatch(request());
    expect(t.headers()).toEqual({ 'Content-Type': 'application/json', 'X-Custom-Key': KEY, 'X-Tandem-Guard': '1' });
  });

  test('an empty key sends no auth header (keyless custom endpoints and local servers)', async () => {
    for (const group of ['custom', 'local'] as const) {
      const t = setup([json(completion(GOOD_REPLY))], { key: '   ', preset: { group } });
      await t.adapter.translateBatch(request());
      expect(t.headers()).toEqual({ 'Content-Type': 'application/json', 'X-Tandem-Guard': '1' });
    }
  });

  test('a preset that needs a key sends nothing without one', async () => {
    for (const key of ['', '   ']) {
      const t = setup([json(completion(GOOD_REPLY)), json({ object: 'list', data: [{ id: 'm1' }] })], { key });
      const e = await caught(t.adapter.translateBatch(request()));
      expect(e).toMatchObject({ kind: 'auth', providerMessage: 'No API key' });
      expect((await caught(t.adapter.listModels!(new AbortController().signal))).kind).toBe('auth');
      expect(t.fetchMock).not.toHaveBeenCalled();
    }
  });

  test('a key with a line break inside is refused before sending', async () => {
    const t = setup([], { key: 'sk-abc\r\nX-Evil: 1' });
    const e = await caught(t.adapter.translateBatch(request()));
    expect(e.kind).toBe('auth');
    expect(t.fetchMock).not.toHaveBeenCalled();
    expect(JSON.stringify(e)).not.toContain('sk-abc');
    expect(e.message).not.toContain('sk-abc');
  });

  test('the key is not kept: every request (chat, test, model list) uses the key read for it', async () => {
    const t = setup([
      json(completion(GOOD_REPLY)),
      json(completion(GOOD_REPLY)),
      json(completion(`<seg id="1">馬拉走到古老的石橋時，雨已經停了。她在那裡等了一個小時，數著對岸的燈籠，直到她的哥哥終於來了。</seg><end/>`)),
      json({ object: 'list', data: [{ id: 'm1' }] }),
    ]);
    let n = 0;
    t.getKey.mockImplementation(async () => `sk-key-number-${++n}`);
    const res = await t.adapter.translateBatch(request());
    await t.adapter.translateBatch(request());
    await t.adapter.test('zh-Hant', new AbortController().signal);
    await t.adapter.listModels!(new AbortController().signal);
    expect(t.getKey).toHaveBeenCalledTimes(4);
    expect([0, 1, 2, 3].map(i => t.headers(i).Authorization)).toEqual([
      'Bearer sk-key-number-1',
      'Bearer sk-key-number-2',
      'Bearer sk-key-number-3',
      'Bearer sk-key-number-4',
    ]);
    expect(JSON.stringify({ ...res, translations: [...res.translations] })).not.toContain('sk-key');
  });
});

describe('reply', () => {
  test('a well-formed reply is complete, keyed by segment index, with usage', async () => {
    const t = setup([json(completion(GOOD_REPLY))]);
    const res = await t.adapter.translateBatch(request());
    expect(res.finish).toBe('complete');
    expect(res.model).toBe('m1');
    expect([...res.translations]).toEqual([
      [7, '她<i1>沒有</i1>回頭。'],
      [8, '那時雨已經停了。'],
    ]);
    expect(res.usage).toEqual({ inputTokens: 900, outputTokens: 40 });
    expect(res.reason).toBeUndefined();
  });

  test('segments are matched by id, not by position', async () => {
    const t = setup([json(completion('<seg id="2">那時雨已經停了。</seg><seg id="1">她<i1>沒有</i1>回頭。</seg><end/>'))]);
    const res = await t.adapter.translateBatch(request());
    expect(res.translations.get(7)).toBe('她<i1>沒有</i1>回頭。');
    expect(res.translations.get(8)).toBe('那時雨已經停了。');
  });

  test('cached tokens from the preset path (OpenAI)', async () => {
    const t = setup(
      [
        json(
          completion(GOOD_REPLY, {
            usage: {
              prompt_tokens: 900,
              completion_tokens: 40,
              prompt_tokens_details: { cached_tokens: 768 },
            },
          }),
        ),
      ],
      { preset: { response: { cachedInputPath: 'usage.prompt_tokens_details.cached_tokens' } } },
    );
    const res = await t.adapter.translateBatch(request());
    expect(res.usage).toEqual({ inputTokens: 900, outputTokens: 40, cachedInputTokens: 768 });
  });

  test('cached tokens from the preset path (DeepSeek)', async () => {
    const t = setup(
      [
        json(
          completion(GOOD_REPLY, {
            usage: { prompt_tokens: 900, completion_tokens: 40, prompt_cache_hit_tokens: 512, prompt_cache_miss_tokens: 388 },
          }),
        ),
      ],
      { preset: { response: { cachedInputPath: 'usage.prompt_cache_hit_tokens' } } },
    );
    const res = await t.adapter.translateBatch(request());
    expect(res.usage?.cachedInputTokens).toBe(512);
  });

  test('a missing or non-numeric cached path is left out; no usage at all gives undefined', async () => {
    const t = setup(
      [json(completion(GOOD_REPLY, { usage: { prompt_tokens: 'x', completion_tokens: 3 } })), json(completion(GOOD_REPLY, { usage: undefined }))],
      { preset: { response: { cachedInputPath: 'usage.nope.deeper' } } },
    );
    const a = await t.adapter.translateBatch(request());
    expect(a.usage).toEqual({ outputTokens: 3 });
    const b = await t.adapter.translateBatch(request());
    expect(b.usage).toBeUndefined();
  });

  test('content as an array of text parts', async () => {
    const t = setup([
      json(
        completion([
          { type: 'text', text: '<seg id="1">她<i1>沒有</i1>回頭。</seg>\n' },
          { type: 'image_url', image_url: { url: 'https://x' } },
          { type: 'text', text: '<seg id="2">那時雨已經停了。</seg>\n<end/>' },
        ]),
      ),
    ]);
    const res = await t.adapter.translateBatch(request());
    expect(res.finish).toBe('complete');
    expect(res.translations.size).toBe(2);
  });

  test('reasoning_content is ignored', async () => {
    const body = completion(GOOD_REPLY);
    (body.choices[0].message as Record<string, unknown>).reasoning_content =
      '<seg id="1">錯誤的譯文不應被採用。</seg><end/>';
    const t = setup([json(body)]);
    const res = await t.adapter.translateBatch(request());
    expect(res.translations.get(7)).toBe('她<i1>沒有</i1>回頭。');
  });

  test('a code-fenced reply still parses', async () => {
    const t = setup([json(completion('```xml\n' + GOOD_REPLY + '\n```'))]);
    const res = await t.adapter.translateBatch(request());
    expect(res.finish).toBe('complete');
    expect(res.translations.size).toBe(2);
  });

  test('finish_reason length is truncated and keeps what parsed', async () => {
    const t = setup([json(completion('<seg id="1">她<i1>沒有</i1>回頭。</seg>\n<seg id="2">那時雨', {}, 'length'))]);
    const res = await t.adapter.translateBatch(request());
    expect(res.finish).toBe('truncated');
    expect([...res.translations.keys()]).toEqual([7]);
    expect(res.usage).toEqual({ inputTokens: 900, outputTokens: 40 });
  });

  test('finish_reason length is truncated even when <end/> came back', async () => {
    const t = setup([json(completion(GOOD_REPLY, {}, 'length'))]);
    expect((await t.adapter.translateBatch(request())).finish).toBe('truncated');
  });

  test('a missing <end/> is truncated even with finish_reason stop', async () => {
    const t = setup([json(completion('<seg id="1">她<i1>沒有</i1>回頭。</seg>\n<seg id="2">那時雨已經停了。</seg>'))]);
    const res = await t.adapter.translateBatch(request());
    expect(res.finish).toBe('truncated');
    expect(res.translations.size).toBe(2);
  });

  test('null content (reasoning only) is truncated with nothing parsed', async () => {
    const t = setup([json(completion(null, {}, 'length'))]);
    const res = await t.adapter.translateBatch(request());
    expect(res.finish).toBe('truncated');
    expect(res.translations.size).toBe(0);
  });

  test('a rejected translation (echo) is left out', async () => {
    const t = setup([json(completion('<seg id="1">She <i1>did not</i1> look back.</seg><seg id="2">那時雨已經停了。</seg><end/>'))]);
    const res = await t.adapter.translateBatch(request());
    expect(res.finish).toBe('complete');
    expect([...res.translations.keys()]).toEqual([8]);
  });

  test('finish_reason content_filter is filtered and keeps what parsed', async () => {
    const t = setup([json(completion('<seg id="1">她<i1>沒有</i1>回頭。</seg>', {}, 'content_filter'))]);
    const res = await t.adapter.translateBatch(request());
    expect(res.finish).toBe('filtered');
    expect([...res.translations.keys()]).toEqual([7]);
  });

  test("Zhipu's finish_reason sensitive is filtered", async () => {
    const t = setup([json(completion('', {}, 'sensitive'))]);
    const res = await t.adapter.translateBatch(request());
    expect(res.finish).toBe('filtered');
    expect(res.translations.size).toBe(0);
  });

  test("MiniMax's output_sensitive flag is filtered", async () => {
    const t = setup([json(completion('', { input_sensitive: false, output_sensitive: true }))]);
    expect((await t.adapter.translateBatch(request())).finish).toBe('filtered');
  });

  test("MiniMax input moderation (choices null, base_resp 1026) is filtered, not an error", async () => {
    const body = {
      id: '05b81ba3b4a5e5d8',
      choices: null,
      created: 1766244600,
      model: 'MiniMax-M3',
      object: 'chat.completion',
      usage: { total_tokens: 0, prompt_tokens: 0, completion_tokens: 0 },
      input_sensitive: true,
      input_sensitive_type: 1,
      output_sensitive: false,
      output_sensitive_type: 0,
      base_resp: { status_code: 1026, status_msg: 'input new_sensitive' },
    };
    const t = setup([json(body), json({ ...body, input_sensitive: false, choices: [] })]);
    const res = await t.adapter.translateBatch(request());
    expect(res.finish).toBe('filtered');
    expect(res.translations.size).toBe(0);
    expect(res.reason).toBe('input new_sensitive');
    // base_resp 1026 alone, with an empty choices array, is still moderation.
    expect((await t.adapter.translateBatch(request())).finish).toBe('filtered');
  });

  test('MiniMax output moderation with partial content keeps what parsed', async () => {
    const t = setup([
      json(
        completion('<seg id="1">她<i1>沒有</i1>回頭。</seg>', {
          input_sensitive: false,
          output_sensitive: true,
          output_sensitive_type: 2,
          base_resp: { status_code: 1027, status_msg: 'output new_sensitive' },
        }),
      ),
    ]);
    const res = await t.adapter.translateBatch(request());
    expect(res.finish).toBe('filtered');
    expect([...res.translations.keys()]).toEqual([7]);
  });

  test('a status-200 refusal signal gives refused, not filtered', async () => {
    const t = setup([json(completion('', { safety: { verdict: 'declined' } }))], {
      preset: { errors: [{ kind: 'refusal', status: 200, contains: 'declined' }] },
    });
    expect((await t.adapter.translateBatch(request())).finish).toBe('refused');
  });

  test('status-200 signals never see model text in reasoning, reasoning_details or logprobs', async () => {
    const body = completion(GOOD_REPLY);
    const choice = body.choices[0] as Record<string, unknown>;
    const msg = choice.message as Record<string, unknown>;
    msg.reasoning = 'The text says risk_blocked here';
    msg.reasoning_details = [{ type: 'reasoning.text', text: 'risk_blocked again' }];
    msg.tool_calls = [{ function: { arguments: 'risk_blocked' } }];
    choice.logprobs = { content: [{ token: 'risk_blocked', logprob: -0.1 }] };
    choice.text = 'risk_blocked';
    const t = setup([json(body)], {
      preset: { errors: [{ kind: 'content_filter', status: 200, contains: 'risk_blocked' }] },
    });
    expect((await t.adapter.translateBatch(request())).finish).toBe('complete');
  });

  test('preset moderation signals with status 200 apply, but never to the translated text', async () => {
    const signal = { kind: 'content_filter' as const, status: 200, contains: 'risk_blocked' };
    const t = setup(
      [
        json(completion(GOOD_REPLY, { moderation: { result: 'risk_blocked' } })),
        json(completion('<seg id="1">她說：risk_blocked。</seg><seg id="2">那時雨已經停了。</seg><end/>')),
      ],
      { preset: { errors: [signal, { kind: 'content_filter', contains: 'rain' }] } },
    );
    expect((await t.adapter.translateBatch(request())).finish).toBe('filtered');
    const second = await t.adapter.translateBatch(request());
    expect(second.finish).toBe('complete');
  });

  test('an English refusal with no <seg> tags is refused, reason redacted', async () => {
    const text = `I'm sorry, but I can't translate this content. (key ${KEY})`;
    const t = setup([json(completion(text))]);
    const res = await t.adapter.translateBatch(request());
    expect(res.finish).toBe('refused');
    expect(res.translations.size).toBe(0);
    expect(res.reason).toContain("I'm sorry");
    expect(res.reason).not.toContain(KEY);
  });

  test('a Chinese refusal is refused', async () => {
    const t = setup([json(completion('抱歉，我无法翻译这段内容。'))]);
    const res = await t.adapter.translateBatch(request());
    expect(res.finish).toBe('refused');
    expect(res.reason).toBe('抱歉，我无法翻译这段内容。');
  });

  test('refusal-shaped dialogue inside <seg> tags is not a refusal', async () => {
    const segments: Segment[] = [{ index: 1, text: '"Sorry, I can\'t help you," she said.', hash: 'x' }];
    const t = setup([json(completion('<seg id="1">「抱歉，我幫不了你。」她說。</seg><end/>'))]);
    const res = await t.adapter.translateBatch(request({ segments }));
    expect(res.finish).toBe('complete');
    expect(res.translations.get(1)).toBe('「抱歉，我幫不了你。」她說。');
  });

  test('message.refusal is refused', async () => {
    const body = completion(null);
    (body.choices[0].message as Record<string, unknown>).refusal = 'I cannot help with that request.';
    const t = setup([json(body)]);
    const res = await t.adapter.translateBatch(request());
    expect(res.finish).toBe('refused');
    expect(res.reason).toBe('I cannot help with that request.');
  });

  test('text without tags that is not a refusal is truncated (all segments missing)', async () => {
    const t = setup([json(completion('她沒有回頭。那時雨已經停了。'))]);
    const res = await t.adapter.translateBatch(request());
    expect(res.finish).toBe('truncated');
    expect(res.translations.size).toBe(0);
  });
});

describe('unreadable replies', () => {
  test('a 200 body that is not JSON is bad_output, with a fixed message', async () => {
    const t = setup([new Response(`data: {"choices":[{"delta":{"content":"她沒有回頭"}}]} ${KEY}`, { status: 200 })]);
    const e = await caught(t.adapter.translateBatch(request()));
    expect(e.kind).toBe('bad_output');
    expect(e.providerMessage).toBe('The reply could not be read');
  });

  test('an empty 200 body is bad_output', async () => {
    const t = setup([new Response('', { status: 200 })]);
    expect((await caught(t.adapter.translateBatch(request()))).kind).toBe('bad_output');
  });

  test('JSON with no choices is bad_output', async () => {
    const t = setup([json({ id: 'x', choices: [] }), json({ id: 'y' }), json([1, 2])]);
    expect((await caught(t.adapter.translateBatch(request()))).kind).toBe('bad_output');
    expect((await caught(t.adapter.translateBatch(request()))).kind).toBe('bad_output');
    expect((await caught(t.adapter.translateBatch(request()))).kind).toBe('bad_output');
  });

  test('content of an unexpected type is bad_output', async () => {
    const t = setup([json(completion(42)), json({ choices: [{ index: 0, finish_reason: 'stop' }] })]);
    expect((await caught(t.adapter.translateBatch(request()))).kind).toBe('bad_output');
    expect((await caught(t.adapter.translateBatch(request()))).kind).toBe('bad_output');
  });

  test('an unreadable reply never puts the body in the message', async () => {
    const t = setup([json(completion({ text: '她沒有回頭。' })), json({ id: 'x', echo: 'She did not look back.' })]);
    for (let i = 0; i < 2; i++) {
      const e = await caught(t.adapter.translateBatch(request()));
      expect(e.kind).toBe('bad_output');
      expect(e.providerMessage).toBe('The reply has no message content');
    }
  });
});

describe('error mapping (5.2)', () => {
  const cases: [string, number, unknown, Record<string, string>, string][] = [
    ['401 invalid key', 401, { error: { message: 'Incorrect API key provided', type: 'invalid_request_error', code: 'invalid_api_key' } }, {}, 'auth'],
    ['403 forbidden', 403, { error: { message: 'Forbidden', type: 'permission_error' } }, {}, 'auth'],
    ['402 payment', 402, { error: { message: 'Insufficient Balance', type: 'unknown_error' } }, {}, 'payment'],
    ['400 naming insufficient balance', 400, { error: { message: 'Your account has insufficient balance', code: 'insufficient_balance' } }, {}, 'payment'],
    ['429 insufficient_quota (OpenAI billing)', 429, { error: { message: 'You exceeded your current quota, please check your plan and billing details.', type: 'insufficient_quota', code: 'insufficient_quota' } }, {}, 'payment'],
    ['429 rate limit', 429, { error: { message: 'Rate limit reached for requests', type: 'requests', code: 'rate_limit_exceeded' } }, {}, 'rate_limit'],
    ['500', 500, { error: { message: 'Internal error' } }, {}, 'overloaded'],
    ['503', 503, 'Service Unavailable', {}, 'overloaded'],
    ['400 context length', 400, { error: { message: "This model's maximum context length is 8192 tokens", code: 'context_length_exceeded' } }, {}, 'context_length'],
    ['400 other', 400, { error: { message: 'Invalid value for messages', type: 'invalid_request_error' } }, {}, 'bad_request'],
    ['422', 422, { detail: 'unprocessable' }, {}, 'bad_request'],
    ['404 model', 404, { error: { message: 'The model `m9` does not exist', code: 'model_not_found' } }, {}, 'not_found'],
    ['408', 408, 'timeout', {}, 'timeout'],
  ];

  test.each(cases)('%s', async (_name, status, body, headers, kind) => {
    const t = setup([json(body, status, headers)]);
    const e = await caught(t.adapter.translateBatch(request()));
    expect(e.kind).toBe(kind);
    expect(e.status).toBe(status);
  });

  test('429 with Retry-After gives retryAfterMs', async () => {
    const t = setup([json({ error: { message: 'slow down' } }, 429, { 'retry-after': '7' })]);
    const e = await caught(t.adapter.translateBatch(request()));
    expect(e.kind).toBe('rate_limit');
    expect(e.retryAfterMs).toBe(7000);
  });

  test('429 without Retry-After has no retryAfterMs', async () => {
    const t = setup([json({ error: { message: 'slow down' } }, 429)]);
    const e = await caught(t.adapter.translateBatch(request()));
    expect(e.kind).toBe('rate_limit');
    expect(e.retryAfterMs).toBeUndefined();
  });

  test('the error code and a redacted provider message are kept', async () => {
    const t = setup([json({ error: { message: `Incorrect API key provided: ${KEY}`, code: 'invalid_api_key' } }, 401)]);
    const e = await caught(t.adapter.translateBatch(request()));
    expect(e.code).toBe('invalid_api_key');
    expect(e.providerMessage).toContain('Incorrect API key');
    expect(e.providerMessage).not.toContain(KEY);
    expect(e.message).not.toContain(KEY);
  });

  test('a preset quota signal gives quota with resetAt at the next UTC midnight', async () => {
    const t = setup([json({ error: { code: 'daily_limit_exceeded', message: 'Daily free allowance used' } }, 429)], {
      preset: {
        free: { unit: 'requests', perDay: 1000, resets: 'daily-utc' },
        errors: [{ kind: 'quota', status: 429, code: 'daily_limit_exceeded' }],
      },
    });
    const e = await caught(t.adapter.translateBatch(request()));
    expect(e.kind).toBe('quota');
    expect(e.resetAt).toBe(Date.UTC(2026, 11, 21));
  });

  test('preset signals win over the default mapping', async () => {
    const t = setup([json({ error: { code: '1113', message: '余额不足' } }, 429)], {
      preset: { errors: [{ kind: 'payment', code: '1113' }] },
    });
    expect((await caught(t.adapter.translateBatch(request()))).kind).toBe('payment');
  });

  test('a moderation error listed in the preset comes back as a filtered result (Alibaba)', async () => {
    const body = {
      error: {
        message: 'Input data may contain inappropriate content.',
        type: 'data_inspection_failed',
        param: null,
        code: 'data_inspection_failed',
      },
      id: 'chatcmpl-x',
      request_id: 'r1',
    };
    const t = setup([json(body, 400)], {
      preset: { errors: [{ kind: 'content_filter', status: 400, code: 'data_inspection_failed' }] },
    });
    const res = await t.adapter.translateBatch(request());
    expect(res.finish).toBe('filtered');
    expect(res.translations.size).toBe(0);
    expect(res.model).toBe('m1');
    expect(res.reason).toContain('inappropriate content');
  });

  test('a moderation error listed in the preset comes back as a filtered result (Zhipu 1301)', async () => {
    const body = { error: { code: '1301', message: '系统检测到输入或生成内容可能包含不安全或敏感内容' } };
    const t = setup([json(body, 400)], { preset: { errors: [{ kind: 'content_filter', code: '1301' }] } });
    const res = await t.adapter.translateBatch(request());
    expect(res.finish).toBe('filtered');
    expect(res.reason).toContain('敏感内容');
  });

  test('a refusal error listed in the preset comes back as a refused result', async () => {
    const t = setup([json({ error: { code: 400, status: 'INVALID_ARGUMENT', message: 'blocked: SAFETY' } }, 400)], {
      preset: { errors: [{ kind: 'refusal', status: 400, contains: 'SAFETY' }] },
    });
    const res = await t.adapter.translateBatch(request());
    expect(res.finish).toBe('refused');
    expect(res.reason).toContain('SAFETY');
  });

  test('a moderation message is redacted', async () => {
    const t = setup([json({ error: { code: 'content_filter', message: `blocked for ${KEY}` } }, 400)], {
      preset: { errors: [{ kind: 'content_filter', code: 'content_filter' }] },
    });
    const res = await t.adapter.translateBatch(request());
    expect(res.reason).not.toContain(KEY);
  });

  test("Azure-style error.code content_filter is filtered without a preset signal", async () => {
    const body = {
      error: {
        message: "The response was filtered due to the prompt triggering Azure OpenAI's content management policy.",
        type: null,
        param: 'prompt',
        code: 'content_filter',
        status: 400,
        innererror: { code: 'ResponsibleAIPolicyViolation' },
      },
    };
    const t = setup([json(body, 400)]);
    const res = await t.adapter.translateBatch(request());
    expect(res.finish).toBe('filtered');
    expect(res.translations.size).toBe(0);
    expect(res.reason).toContain('content management policy');
  });

  test("Kimi-style error.type content_filter is filtered without a preset signal", async () => {
    const body = { error: { message: 'The request was rejected because it was considered high risk', type: 'content_filter' } };
    const t = setup([json(body, 400)]);
    expect((await t.adapter.translateBatch(request())).finish).toBe('filtered');
  });

  test('a preset signal wins over the built-in content_filter code', async () => {
    const t = setup([json({ error: { code: 'content_filter', message: 'x' } }, 400)], {
      preset: { errors: [{ kind: 'bad_request', code: 'content_filter' }] },
    });
    expect((await caught(t.adapter.translateBatch(request()))).kind).toBe('bad_request');
  });

  test('the built-in content_filter code does not turn auth or rate errors into results', async () => {
    const t = setup([
      json({ error: { code: 'content_filter', message: 'x' } }, 401),
      json({ error: { code: 'content_filter', message: 'x' } }, 429),
    ]);
    expect((await caught(t.adapter.translateBatch(request()))).kind).toBe('auth');
    expect((await caught(t.adapter.translateBatch(request()))).kind).toBe('rate_limit');
  });

  test('without a preset signal a vendor moderation 400 is bad_request', async () => {
    const t = setup([json({ error: { code: 'data_inspection_failed', message: 'x' } }, 400)]);
    expect((await caught(t.adapter.translateBatch(request()))).kind).toBe('bad_request');
  });
});

describe('a 200 body that is an error object', () => {
  test('error with a numeric HTTP-like code is mapped by that status', async () => {
    const t = setup([json({ error: { message: 'Rate limit exceeded', code: 429 } }, 200)]);
    const e = await caught(t.adapter.translateBatch(request()));
    expect(e.kind).toBe('rate_limit');
    expect(e.status).toBe(429);
  });

  test('error with a string status code (e.g. "401")', async () => {
    const t = setup([json({ error: { message: 'User not found.', code: '401' } }, 200)]);
    expect((await caught(t.adapter.translateBatch(request()))).kind).toBe('auth');
  });

  test("MiniMax's base_resp error naming insufficient balance is payment", async () => {
    const t = setup([json({ id: '', choices: null, base_resp: { status_code: 1008, status_msg: 'insufficient balance' } })]);
    expect((await caught(t.adapter.translateBatch(request()))).kind).toBe('payment');
  });

  test('a preset signal matches a 200 error body', async () => {
    const t = setup([json({ base_resp: { status_code: 1002, status_msg: 'rate limit exceeded(RPM)' } })], {
      preset: { errors: [{ kind: 'rate_limit', contains: '"status_code":1002' }] },
    });
    expect((await caught(t.adapter.translateBatch(request()))).kind).toBe('rate_limit');
  });

  test('a moderation signal on a 200 error body gives a filtered result', async () => {
    const t = setup([json({ error: { code: '1301', message: 'unsafe content' } })], {
      preset: { errors: [{ kind: 'content_filter', code: '1301' }] },
    });
    expect((await t.adapter.translateBatch(request())).finish).toBe('filtered');
  });

  test('a vLLM-style {"object":"error"} body is mapped by its code', async () => {
    const t = setup([
      json({ object: 'error', message: 'The model `m9` does not exist.', type: 'NotFoundError', param: null, code: 404 }),
      json({ object: 'error', message: 'This model\'s maximum context length is 8192 tokens.', type: 'BadRequestError', param: null, code: 400 }),
      json({ object: 'error', message: 'odd', type: 'Weird', code: 'x' }),
    ]);
    expect((await caught(t.adapter.translateBatch(request()))).kind).toBe('not_found');
    expect((await caught(t.adapter.translateBatch(request()))).kind).toBe('context_length');
    expect((await caught(t.adapter.translateBatch(request()))).kind).toBe('bad_request');
  });

  test('a 200 body with a content_filter error object is filtered', async () => {
    const t = setup([json({ error: { code: 'content_filter', message: 'blocked' } })]);
    expect((await t.adapter.translateBatch(request())).finish).toBe('filtered');
  });

  test('base_resp status 0 alongside choices is a normal reply', async () => {
    const t = setup([json(completion(GOOD_REPLY, { base_resp: { status_code: 0, status_msg: '' } }))]);
    expect((await t.adapter.translateBatch(request())).finish).toBe('complete');
  });
});

describe('thrown and aborted', () => {
  test('a network failure is network, redacted', async () => {
    const t = setup([new TypeError(`Network request failed for ${KEY}`)]);
    const e = await caught(t.adapter.translateBatch(request()));
    expect(e.kind).toBe('network');
    expect(e.providerMessage).not.toContain(KEY);
  });

  test('an abort by the caller is aborted', async () => {
    const ctrl = new AbortController();
    const t = setup([
      () => {
        ctrl.abort();
        const err = new Error('Aborted');
        err.name = 'AbortError';
        throw err;
      },
    ]);
    const e = await caught(t.adapter.translateBatch(request({ signal: ctrl.signal })));
    expect(e.kind).toBe('aborted');
  });

  test('an abort while the body is read is aborted, not bad_output', async () => {
    const ctrl = new AbortController();
    const t = setup([
      () =>
        ({
          status: 200,
          headers: new Headers(),
          text: async () => {
            ctrl.abort();
            throw new Error('aborted');
          },
        }) as unknown as Response,
    ]);
    const e = await caught(t.adapter.translateBatch(request({ signal: ctrl.signal })));
    expect(e.kind).toBe('aborted');
  });

  test('a TranslationError set as the abort reason (scheduler timeout) is passed through', async () => {
    const ctrl = new AbortController();
    const timeout = new TranslationError('timeout');
    const t = setup([
      () => {
        ctrl.abort(timeout);
        throw new Error('aborted');
      },
    ]);
    const e = await caught(t.adapter.translateBatch(request({ signal: ctrl.signal })));
    expect(e).toBe(timeout);
  });

  test('a getKey failure is passed on and nothing is sent', async () => {
    const t = setup([]);
    t.getKey.mockRejectedValueOnce(new TranslationError('auth', { providerMessage: 'No key stored' }));
    const e = await caught(t.adapter.translateBatch(request()));
    expect(e.kind).toBe('auth');
    expect(t.fetchMock).not.toHaveBeenCalled();
  });
});

describe('test()', () => {
  test('translates TEST_SAMPLE and reports ms and usage', async () => {
    let clock = NOW;
    const calls: Call[] = [];
    const fetchMock = jest.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      clock += 850;
      return json(completion('<seg id="1">馬拉走到古老的石橋時，雨已經停了。她在那裡等了一個小時，數著對岸的燈籠，直到她的哥哥終於來了。</seg>\n<end/>'));
    });
    const adapter = createOpenAICompatibleAdapter(preset(), config(), {
      fetch: fetchMock as unknown as typeof fetch,
      getKey: async () => KEY,
      now: () => clock,
    });
    const signal = new AbortController().signal;
    const res = await adapter.test('zh-Hant', signal);
    expect(res.sample).toContain('石橋');
    expect(res.ms).toBe(850);
    expect(res.usage).toEqual({ inputTokens: 900, outputTokens: 40 });
    expect(calls[0].init.signal).toBe(signal);
    const body = JSON.parse(String(calls[0].init.body));
    expect(body.messages[1].content).toBe(`<seg id="1">${TEST_SAMPLE}</seg>`);
  });

  test('a refusal throws refusal', async () => {
    const t = setup([json(completion("I'm sorry, but I can't help with that."))]);
    const e = await caught(t.adapter.test('zh-Hans', new AbortController().signal));
    expect(e.kind).toBe('refusal');
    expect(e.providerMessage).toContain('sorry');
  });

  test('a filtered reply throws content_filter', async () => {
    const t = setup([json(completion('', {}, 'content_filter'))]);
    expect((await caught(t.adapter.test('zh-Hans', new AbortController().signal))).kind).toBe('content_filter');
  });

  test('a reply without a usable translation throws bad_output', async () => {
    const t = setup([json(completion(`<seg id="1">${TEST_SAMPLE}</seg><end/>`))]);
    expect((await caught(t.adapter.test('zh-Hans', new AbortController().signal))).kind).toBe('bad_output');
  });

  test('HTTP errors are thrown as they map', async () => {
    const t = setup([json({ error: { message: 'bad key' } }, 401)]);
    expect((await caught(t.adapter.test('zh-Hans', new AbortController().signal))).kind).toBe('auth');
  });
});

describe('listModels', () => {
  test('absent when the preset has no modelsPath', () => {
    expect(setup([], { preset: { modelsPath: null } }).adapter.listModels).toBeUndefined();
    expect(setup([], { preset: { modelsPath: undefined } }).adapter.listModels).toBeUndefined();
  });

  test('GET modelsPath with the auth header; returns data[].id deduplicated', async () => {
    const t = setup([
      json({
        object: 'list',
        data: [
          { id: 'gpt-6-luna', object: 'model', created: 1, owned_by: 'system' },
          { id: 'gpt-6', object: 'model' },
          { id: 'gpt-6-luna', object: 'model' },
          { object: 'model' },
          { id: 5 },
          null,
        ],
      }),
    ]);
    const signal = new AbortController().signal;
    const ids = await t.adapter.listModels!(signal);
    expect(ids).toEqual(['gpt-6-luna', 'gpt-6']);
    expect(t.calls[0].url).toBe('https://api.example.com/v1/models');
    expect(t.calls[0].init.method).toBe('GET');
    expect(t.calls[0].init.signal).toBe(signal);
    expect(t.calls[0].init.body).toBeUndefined();
    expect(t.headers().Authorization).toBe(`Bearer ${KEY}`);
    expect(t.getKey).toHaveBeenCalledTimes(1);
  });

  test('errors map like chat errors', async () => {
    const t = setup([json({ error: { message: `bad ${KEY}` } }, 401)]);
    const e = await caught(t.adapter.listModels!(new AbortController().signal));
    expect(e.kind).toBe('auth');
    expect(e.providerMessage).not.toContain(KEY);
  });

  test('an unreadable list is bad_output', async () => {
    const t = setup([json({ models: [] }), new Response('nope', { status: 200 })]);
    expect((await caught(t.adapter.listModels!(new AbortController().signal))).kind).toBe('bad_output');
    const e = await caught(t.adapter.listModels!(new AbortController().signal));
    expect(e).toMatchObject({ kind: 'bad_output', providerMessage: 'The reply has no model list' });
  });

  test('a network failure is network', async () => {
    const t = setup([new TypeError('Network request failed')]);
    expect((await caught(t.adapter.listModels!(new AbortController().signal))).kind).toBe('network');
  });
});

test('adapter kind and model', () => {
  const { adapter } = setup([]);
  expect(adapter.kind).toBe('openai-compatible');
  expect(adapter.model).toBe('m1');
});

// Design 13.2: the exact request body per shipped preset, and the mapping of the
// shipped error signals. The presets are read from the JSON that ships with the app.
describe('shipped presets', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const SHIPPED: Preset[] = require('../../main/translation/presets/providers.json');
  const shipped = (id: string): Preset => {
    const p = SHIPPED.find(x => x.id === id);
    if (!p) throw new Error(`no shipped preset ${id}`);
    return p;
  };
  const configFor = (p: Preset, model?: string): ProviderConfig => {
    const values: Record<string, string> = {};
    for (const f of p.fields ?? []) if (f.name === 'accountId') values[f.name] = '0123456789abcdef0123456789abcdef';
    return {
      id: 'c',
      presetId: p.id,
      model: model ?? (p.models.find(m => m.recommended) ?? p.models[0])?.id ?? 'my-model',
      baseUrl: p.baseUrl ? undefined : 'https://llm.example.org/v1',
      values,
    };
  };
  function run(p: Preset, cfg: ProviderConfig, responses: Response[]) {
    const calls: Call[] = [];
    const queue = [...responses];
    const fetchMock = jest.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      const next = queue.shift();
      if (!next) throw new Error('unexpected fetch');
      return next;
    });
    const adapter = createOpenAICompatibleAdapter(p, cfg, {
      fetch: fetchMock as unknown as typeof fetch,
      getKey: async () => KEY,
      now: () => NOW,
    });
    return { adapter, calls, body: (i = 0) => JSON.parse(String(calls[i].init.body)) };
  }

  const compatible = SHIPPED.filter(p => p.kind === 'openai-compatible');
  const cases = compatible.flatMap(p =>
    (p.models.length ? p.models.map(m => m.id) : [undefined]).map(m => [p.id, m] as [string, string | undefined]),
  );

  test('the shipped OpenAI-compatible presets are present', () => {
    expect(compatible.map(p => p.id)).toEqual(
      expect.arrayContaining(['cloudflare', 'groq', 'openai', 'gemini', 'zhipu', 'deepseek', 'qwen', 'custom']),
    );
  });

  test.each(cases)('%s / %s: exact body', async (id, modelId) => {
    const p = shipped(id);
    const cfg = configFor(p, modelId);
    const t = run(p, cfg, [json(completion(GOOD_REPLY))]);
    const req = request();
    expect((await t.adapter.translateBatch(req)).finish).toBe('complete');
    const model = p.models.find(m => m.id === cfg.model);
    const sys = buildSystemParts('zh-Hant', WORK, { hasTerms: false });
    const expected: Record<string, unknown> = {
      model: cfg.model,
      messages: [
        { role: p.request?.systemRole ?? 'system', content: `${sys.rules}\n\n${sys.work}` },
        { role: 'user', content: buildUserMessage(req) },
      ],
      [p.request?.maxTokensField ?? 'max_tokens']: 4096,
    };
    const temp = p.request?.temperature;
    if (typeof temp === 'number' && !model?.noTemperature) expected.temperature = temp;
    expected.stream = false;
    Object.assign(expected, p.request?.extraBody ?? {}, model?.extraBody ?? {});
    expect(t.body()).toEqual(expected);
    expect(t.calls[0].url.startsWith('https://')).toBe(true);
    expect(t.calls[0].url.endsWith(p.chatPath ?? '/chat/completions')).toBe(true);
  });

  test('OpenAI: developer role, max_completion_tokens, store false, reasoning off', async () => {
    const t = run(shipped('openai'), configFor(shipped('openai')), [json(completion(GOOD_REPLY))]);
    await t.adapter.translateBatch(request());
    const b = t.body();
    expect(t.calls[0].url).toBe('https://api.openai.com/v1/chat/completions');
    expect(b.messages[0].role).toBe('developer');
    expect(b.max_completion_tokens).toBe(4096);
    expect(b).not.toHaveProperty('max_tokens');
    expect(b.store).toBe(false);
    expect(b.reasoning_effort).toBe('none');
  });

  test('Gemini: never a temperature, even when the reader sets one', async () => {
    const p = shipped('gemini');
    const t = run(p, { ...configFor(p), temperature: 0.4 }, [json(completion(GOOD_REPLY))]);
    await t.adapter.translateBatch(request());
    expect(t.calls[0].url).toBe('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
    expect(t.body()).not.toHaveProperty('temperature');
  });

  test('Zhipu: thinking disabled, do_sample false, no temperature', async () => {
    const t = run(shipped('zhipu'), configFor(shipped('zhipu')), [json(completion(GOOD_REPLY))]);
    await t.adapter.translateBatch(request());
    expect(t.body().thinking).toEqual({ type: 'disabled' });
    expect(t.body().do_sample).toBe(false);
    expect(t.body()).not.toHaveProperty('temperature');
  });

  test('Groq gpt-oss: low reasoning effort and no reasoning text in the reply', async () => {
    const t = run(shipped('groq'), configFor(shipped('groq'), 'openai/gpt-oss-120b'), [json(completion(GOOD_REPLY))]);
    await t.adapter.translateBatch(request());
    expect(t.body().include_reasoning).toBe(false);
    expect(t.body().reasoning_effort).toBe('low');
    expect(t.body().max_completion_tokens).toBe(4096);
  });

  test('DeepSeek thinking disabled; Qwen enable_thinking false', async () => {
    const d = run(shipped('deepseek'), configFor(shipped('deepseek')), [json(completion(GOOD_REPLY))]);
    await d.adapter.translateBatch(request());
    expect(d.body().thinking).toEqual({ type: 'disabled' });
    const q = run(shipped('qwen'), configFor(shipped('qwen')), [json(completion(GOOD_REPLY))]);
    await q.adapter.translateBatch(request());
    expect(q.body().enable_thinking).toBe(false);
  });

  test('Cloudflare: account id filled into the URL', async () => {
    const p = shipped('cloudflare');
    const t = run(p, configFor(p), [json(completion(GOOD_REPLY))]);
    await t.adapter.translateBatch(request());
    expect(t.calls[0].url).toBe(
      'https://api.cloudflare.com/client/v4/accounts/0123456789abcdef0123456789abcdef/ai/v1/chat/completions',
    );
  });

  const errorCases: [string, number, string, unknown][] = [
    ['openai', 429, 'payment', { error: { message: 'You exceeded your current quota, please check your plan and billing details.', type: 'insufficient_quota', param: null, code: 'insufficient_quota' } }],
    ['openai', 429, 'rate_limit', { error: { message: 'Rate limit reached for gpt-6-luna on requests per min (RPM)', type: 'requests', param: null, code: 'rate_limit_exceeded' } }],
    ['openai', 401, 'auth', { error: { message: 'Incorrect API key provided', type: 'invalid_request_error', param: null, code: 'invalid_api_key' } }],
    ['cloudflare', 429, 'quota', { success: false, errors: [{ code: 3036, message: 'Account limited: you have used up your daily free allocation of 10,000 neurons' }], messages: [], result: null }],
    ['zhipu', 429, 'payment', { error: { code: '1113', message: '您的账户已欠费，请充值后重试。' } }],
    ['zhipu', 429, 'rate_limit', { error: { code: '1302', message: '您当前使用该API的并发数过高' } }],
    ['qwen', 400, 'payment', { error: { code: 'Arrearage', message: 'Access denied, please make sure your account is in good standing.', type: 'Arrearage' } }],
  ];

  test.each(errorCases)('%s %d error maps to %s', async (id, status, kind, body) => {
    const p = shipped(id);
    const t = run(p, configFor(p), [json(body, status)]);
    const e = await caught(t.adapter.translateBatch(request()));
    expect(e.kind).toBe(kind);
    if (kind === 'quota' && p.free?.resets === 'daily-utc') expect(e.resetAt).toBe(Date.UTC(2026, 11, 21));
  });

  const filterCases: [string, number, unknown][] = [
    ['qwen', 400, { error: { code: 'data_inspection_failed', param: null, message: 'Input data may contain inappropriate content.', type: 'data_inspection_failed' }, id: 'chatcmpl-x', request_id: 'r1' }],
    ['qwen', 400, { code: 'DataInspectionFailed', message: 'Output data may contain inappropriate content.', request_id: 'r2' }],
    ['zhipu', 400, { error: { code: '1301', message: '系统检测到输入或生成内容可能包含不安全或敏感内容，请您避免输入易产生敏感内容的提示语，感谢您的配合。' } }],
  ];

  test.each(filterCases)('%s %d moderation comes back as a filtered result', async (id, status, body) => {
    const p = shipped(id);
    const t = run(p, configFor(p), [json(body, status)]);
    const res = await t.adapter.translateBatch(request());
    expect(res.finish).toBe('filtered');
    expect(res.translations.size).toBe(0);
  });
});
