import Anthropic from '@anthropic-ai/sdk';

import {
  buildAnthropicBody,
  createAnthropicAdapter,
  errorFromAnthropic,
} from '../../main/translation/providers/anthropic';
import { buildSystemParts, buildUserMessage, TEST_SAMPLE } from '../../main/translation/prompt';
import {
  AdapterDeps,
  BatchRequest,
  Preset,
  ProviderConfig,
  Segment,
  TranslationError,
} from '../../main/translation/providers/types';

// No recognisable key prefix (sk-ant-, sk-...): http.redact's shape patterns would
// remove such a key on their own, which would hide an adapter that forgot to pass
// the key as a secret. A gateway or proxy key looks like this one.
const KEY = 'proxyKEY0123456789abcdefXYZ';

const preset = (over: Partial<Preset> = {}): Preset => ({
  id: 'claude',
  name: 'Claude',
  group: 'international',
  kind: 'anthropic',
  baseUrl: 'https://api.anthropic.com',
  auth: { header: 'x-api-key', prefix: '' },
  keyUrl: null,
  docsUrl: 'https://platform.claude.com/docs',
  limits: { concurrency: 2, rpm: 50, batchSegments: 10, batchChars: 2500 },
  models: [
    { id: 'claude-haiku-5-5', recommended: true, reasoning: 'minimal', anthropic: { effort: 'low' } },
    {
      id: 'claude-sonnet-5-5',
      reasoning: 'minimal',
      anthropic: { effort: 'low', thinking: { type: 'between_tools' } },
    },
    {
      id: 'claude-haiku-5-5-nothink',
      reasoning: 'off',
      anthropic: { effort: 'high', thinking: { type: 'disabled' } },
    },
  ],
  filtersExplicit: false,
  errors: [],
  notices: [],
  recommendOrder: 5,
  ...over,
});

const config = (over: Partial<ProviderConfig> = {}): ProviderConfig => ({
  id: 'c1',
  presetId: 'claude',
  model: 'claude-haiku-5-5',
  ...over,
});

const SEGMENTS: Segment[] = [
  { index: 7, text: 'She <i1>did not</i1> look back at the house.', hash: 'h7' },
  { index: 8, text: 'The rain kept falling on the empty street outside.', hash: 'h8' },
];
const TR7 = '她<i1>沒有</i1>回頭看那棟房子。';
const TR8 = '雨繼續落在外面空蕩蕩的街道上。';

const WORK = {
  title: 'Lanterns',
  fandoms: ['Original Work'],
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

// A Messages API reply as the API documents it.
function message(over: Record<string, unknown> = {}, text?: string) {
  return {
    id: 'msg_01XFDUDYJgAACzvnptvVoYEL',
    type: 'message',
    role: 'assistant',
    model: 'claude-haiku-5-5',
    content: [
      { type: 'thinking', thinking: '', signature: 'EqQBCgIYAhIM1gbcDa9GJwZA2b3h' },
      {
        type: 'text',
        text: text ?? `<seg id="1">${TR7}</seg>\n<seg id="2">${TR8}</seg>\n<end/>`,
      },
    ],
    stop_reason: 'end_turn',
    stop_sequence: null,
    stop_details: null,
    usage: {
      input_tokens: 152,
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 640,
      output_tokens: 88,
      service_tier: 'standard',
    },
    ...over,
  };
}

function apiError(type: string, msg: string, details?: Record<string, unknown>) {
  return {
    type: 'error',
    error: { type, message: msg, ...(details ? { details } : {}) },
    request_id: 'req_011CSHoEeqs5C35K2UUqR7Fy',
  };
}

type Call = { url: string; init: RequestInit; headers: Headers; body: any };

function mockFetch(
  responder: (call: Call) => Response | Promise<Response>,
): { fetch: typeof fetch; calls: Call[] } {
  const calls: Call[] = [];
  const fn = jest.fn(async (input: any, init: RequestInit = {}) => {
    const call: Call = {
      url: String(input),
      init,
      headers: new Headers(init.headers as HeadersInit),
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    return responder(call);
  });
  return { fetch: fn as unknown as typeof fetch, calls };
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'request-id': 'req_1', ...headers },
  });

function deps(fetchFn: typeof fetch, over: Partial<AdapterDeps> = {}): AdapterDeps & { getKey: jest.Mock } {
  return {
    fetch: fetchFn,
    getKey: jest.fn(async () => KEY),
    now: () => Date.UTC(2026, 11, 20, 12, 0, 0),
    ...over,
  } as AdapterDeps & { getKey: jest.Mock };
}

async function caught(p: Promise<unknown>): Promise<TranslationError> {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(TranslationError);
    return e as TranslationError;
  }
  throw new Error('expected a rejection');
}

// ---------------------------------------------------------------------------

describe('request', () => {
  test('exact body, endpoint and headers for Claude Haiku 5.5', async () => {
    const { fetch, calls } = mockFetch(() => json(message()));
    const adapter = createAnthropicAdapter(preset(), config(), deps(fetch));
    await adapter.translateBatch(request());

    expect(calls).toHaveLength(1);
    const call = calls[0];
    expect(call.url).toBe('https://api.anthropic.com/v1/messages');
    expect(call.init.method).toBe('POST');
    expect(call.headers.get('anthropic-version')).toBe('2026-10-21');
    expect(call.headers.get('content-type')).toBe('application/json');
    // Design 5.3 and the preset: the key goes in x-api-key. The SDK's own
    // `Authorization: Bearer` is removed, so a gateway sees one key header only.
    expect(call.headers.get('x-api-key')).toBe(KEY);
    expect(call.headers.get('authorization')).toBeNull();
    expect(call.headers.get('anthropic-dangerous-direct-browser-access')).toBeNull();
    expect(call.headers.get('x-stainless-retry-count')).toBe('0');

    const parts = buildSystemParts('zh-Hant', WORK, { hasTerms: false });
    expect(call.body).toEqual({
      model: 'claude-haiku-5-5',
      max_tokens: 4096,
      system: [
        { type: 'text', text: parts.rules },
        { type: 'text', text: parts.work, cache_control: { type: 'ephemeral' } },
      ],
      messages: [{ role: 'user', content: buildUserMessage({ segments: SEGMENTS, terms: [], previous: [] }) }],
      output_config: { effort: 'low' },
    });
    for (const k of ['temperature', 'top_p', 'top_k', 'thinking', 'fallbacks', 'stream', 'stop_sequences']) {
      expect(call.body).not.toHaveProperty(k);
    }
    // No assistant prefill: the last (only) message is the user's.
    expect(call.body.messages.map((m: any) => m.role)).toEqual(['user']);
  });

  test('Claude Sonnet 5.5 turns thinking off with between_tools and no fallbacks', async () => {
    const { fetch, calls } = mockFetch(() => json(message({ model: 'claude-sonnet-5-5' })));
    const adapter = createAnthropicAdapter(preset(), config({ model: 'claude-sonnet-5-5' }), deps(fetch));
    await adapter.translateBatch(request());
    const body = calls[0].body;
    expect(body.model).toBe('claude-sonnet-5-5');
    expect(body.thinking).toEqual({ type: 'between_tools' });
    expect(body.output_config).toEqual({ effort: 'low' });
    expect(body).not.toHaveProperty('fallbacks');
    expect(calls[0].headers.get('anthropic-beta')).toBeNull();
    expect(calls[0].url).toBe('https://api.anthropic.com/v1/messages');
  });

  test('disabled thinking and effort come from the model entry', async () => {
    const { fetch, calls } = mockFetch(() => json(message()));
    const adapter = createAnthropicAdapter(preset(), config({ model: 'claude-haiku-5-5-nothink' }), deps(fetch));
    await adapter.translateBatch(request());
    expect(calls[0].body.thinking).toEqual({ type: 'disabled' });
    expect(calls[0].body.output_config).toEqual({ effort: 'high' });
  });

  test('a model the preset does not list gets the API defaults (no effort, no thinking)', async () => {
    // e.g. claude-haiku-4-5 picked from listModels: any `effort` is a 400 there.
    const body = buildAnthropicBody('claude-haiku-4-5', undefined, request());
    expect(body).not.toHaveProperty('output_config');
    expect(body).not.toHaveProperty('thinking');
    expect(body.max_tokens).toBe(4096);

    const { fetch, calls } = mockFetch(() => json(message({ model: 'claude-haiku-4-5' })));
    await createAnthropicAdapter(preset(), config({ model: 'claude-haiku-4-5' }), deps(fetch)).translateBatch(request());
    expect(calls[0].body.model).toBe('claude-haiku-4-5');
    expect(calls[0].body).not.toHaveProperty('output_config');
    expect(calls[0].body).not.toHaveProperty('thinking');
  });

  test('a listed model whose entry names no effort gets effort low', () => {
    const body = buildAnthropicBody('claude-haiku-5-5', { id: 'claude-haiku-5-5', reasoning: 'minimal' }, request());
    expect(body.output_config).toEqual({ effort: 'low' });
    expect(body).not.toHaveProperty('thinking');
  });

  test('the body is deterministic, so the cached prefix stays identical', () => {
    const a = JSON.stringify(buildAnthropicBody('claude-haiku-5-5', preset().models[0], request()));
    const b = JSON.stringify(buildAnthropicBody('claude-haiku-5-5', preset().models[0], request()));
    expect(a).toBe(b);
    // A different batch of the same chapter changes only the user message.
    const c = buildAnthropicBody('claude-haiku-5-5', preset().models[0], request({ segments: [SEGMENTS[1]] }));
    expect(JSON.stringify(c.system)).toBe(JSON.stringify(JSON.parse(a).system));
  });

  test('a tag batch gets the tag prompt in place of the work (design 11.1)', () => {
    const body = buildAnthropicBody('claude-haiku-5-5', preset().models[0], request({ purpose: 'tags' }));
    const parts = buildSystemParts('zh-Hant', WORK, { hasTerms: false, purpose: 'tags' });
    expect(body.system).toEqual([
      { type: 'text', text: parts.rules },
      { type: 'text', text: parts.work, cache_control: { type: 'ephemeral' } },
    ]);
    expect(parts.rules).toContain('You translate tags');
  });

  test('terms, context and reader preferences reach the prompt', () => {
    const body = buildAnthropicBody(
      'claude-haiku-5-5',
      undefined,
      request({
        terms: [{ source: 'Mara', target: '瑪拉' }],
        previous: [{ source: 'He slammed the door.', translation: '他甩上門。' }],
        instructions: 'Keep honorifics.',
      }),
    );
    const system = body.system as Anthropic.TextBlockParam[];
    expect(system[0].text).toContain('Term list rules');
    expect(system[0].text).toContain("Reader's preferences:\nKeep honorifics.");
    expect(system[0].cache_control).toBeUndefined();
    expect(system[1].cache_control).toEqual({ type: 'ephemeral' });
    const user = body.messages[0].content as string;
    expect(user).toContain('<terms>\nMara => 瑪拉\n</terms>');
    expect(user).toContain('<context>');
    expect(user).toContain(`<seg id="1">${SEGMENTS[0].text}</seg>`);
  });

  test('the caller signal reaches fetch and an abort maps to aborted', async () => {
    const ac = new AbortController();
    const { fetch, calls } = mockFetch(
      call =>
        new Promise<Response>((_res, rej) => {
          call.init.signal?.addEventListener('abort', () => {
            const e = new Error('The operation was aborted');
            e.name = 'AbortError';
            rej(e);
          });
          ac.abort();
        }),
    );
    const adapter = createAnthropicAdapter(preset(), config(), deps(fetch));
    const err = await caught(adapter.translateBatch(request({ signal: ac.signal })));
    expect(err.kind).toBe('aborted');
    expect(calls[0].init.signal).toBeDefined();
  });

  test('the key is read per request, trimmed, and never kept on the adapter', async () => {
    const { fetch, calls } = mockFetch(() => json(message()));
    const d = deps(fetch, { getKey: jest.fn(async () => `  ${KEY}\n`) });
    const adapter = createAnthropicAdapter(preset(), config(), d);
    expect(d.getKey).not.toHaveBeenCalled();
    await adapter.translateBatch(request());
    const result = await adapter.translateBatch(request());
    expect(d.getKey).toHaveBeenCalledTimes(2);
    expect(calls[1].headers.get('x-api-key')).toBe(KEY);
    expect(JSON.stringify(adapter)).not.toContain(KEY);
    expect(JSON.stringify({ ...result, translations: [...result.translations] })).not.toContain(KEY);
  });

  test('a missing key is an auth error and nothing is sent', async () => {
    const { fetch, calls } = mockFetch(() => json(message()));
    const adapter = createAnthropicAdapter(preset(), config(), deps(fetch, { getKey: jest.fn(async () => '  ') }));
    const err = await caught(adapter.translateBatch(request()));
    expect(err.kind).toBe('auth');
    expect(calls).toHaveLength(0);
  });

  test.each([
    ['translateBatch', (a: ReturnType<typeof createAnthropicAdapter>) => a.translateBatch(request())],
    ['test', (a: ReturnType<typeof createAnthropicAdapter>) => a.test('zh-Hant', new AbortController().signal)],
    ['listModels', (a: ReturnType<typeof createAnthropicAdapter>) => a.listModels!(new AbortController().signal)],
  ])('%s: a keychain read that fails is auth, not network, and nothing is sent', async (_name, call) => {
    const { fetch, calls } = mockFetch(() => json(message()));
    const getKey = jest.fn(async () => {
      throw new Error('User canceled keychain');
    });
    const err = await caught(call(createAnthropicAdapter(preset(), config(), deps(fetch, { getKey }))));
    expect(err.kind).toBe('auth');
    expect(err.providerMessage).toBe('The API key could not be read');
    expect(calls).toHaveLength(0);
  });

  test('a TranslationError from getKey passes through as is', async () => {
    const { fetch, calls } = mockFetch(() => json(message()));
    const own = new TranslationError('aborted');
    const getKey = jest.fn(async () => {
      throw own;
    });
    const err = await caught(createAnthropicAdapter(preset(), config(), deps(fetch, { getKey })).translateBatch(request()));
    expect(err).toBe(own);
    expect(calls).toHaveLength(0);
  });

  test('a keychain read that fails after the caller aborted is aborted', async () => {
    const { fetch, calls } = mockFetch(() => json(message()));
    const ac = new AbortController();
    const getKey = jest.fn(async () => {
      ac.abort();
      throw new Error('interrupted');
    });
    const err = await caught(
      createAnthropicAdapter(preset(), config(), deps(fetch, { getKey })).translateBatch(request({ signal: ac.signal })),
    );
    expect(err.kind).toBe('aborted');
    expect(calls).toHaveLength(0);
  });

  test.each([
    ['an embedded line break', `${KEY}\nX-Injected: 1`],
    ['an embedded NUL', `${KEY.slice(0, 8)}\u0000${KEY.slice(8)}`],
    ['a zero-width space', `${KEY.slice(0, 8)}​${KEY.slice(8)}`],
    ['a non-ASCII letter', `${KEY}é`],
  ])('a key with %s is auth before any request', async (_what, bad) => {
    const { fetch, calls } = mockFetch(() => json(message()));
    const err = await caught(
      createAnthropicAdapter(preset(), config(), deps(fetch, { getKey: jest.fn(async () => bad) })).translateBatch(request()),
    );
    expect(err.kind).toBe('auth');
    expect(err.providerMessage).toBe('The stored key contains invalid characters');
    expect(JSON.stringify(err)).not.toContain(KEY);
    expect(calls).toHaveLength(0);
  });

  test('a preset whose auth header is Authorization sends the key that way only', async () => {
    const { fetch, calls } = mockFetch(() => json(message()));
    const p = preset({ auth: { header: 'Authorization', prefix: 'Bearer ' } });
    await createAnthropicAdapter(p, config(), deps(fetch)).translateBatch(request());
    expect(calls[0].headers.get('authorization')).toBe(`Bearer ${KEY}`);
    expect(calls[0].headers.get('x-api-key')).toBeNull();
  });

  test('a preset auth header name that is not a header name falls back to x-api-key', async () => {
    const { fetch, calls } = mockFetch(() => json(message()));
    const p = preset({ auth: { header: 'x-api-key\r\nX-Evil', prefix: '' } });
    await createAnthropicAdapter(p, config(), deps(fetch)).translateBatch(request());
    expect(calls[0].headers.get('x-api-key')).toBe(KEY);
    expect(calls[0].headers.get('authorization')).toBeNull();
    expect(calls[0].headers.get('x-evil')).toBeNull();
  });

  test('the SDK writes nothing to the console for the preset models', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map(m =>
      jest.spyOn(console, m).mockImplementation(() => undefined),
    );
    try {
      const { fetch } = mockFetch(() => json(message()));
      for (const m of preset().models) {
        await createAnthropicAdapter(preset(), config({ model: m.id }), deps(fetch)).translateBatch(request());
      }
      await caught(
        createAnthropicAdapter(
          preset(),
          config(),
          deps(mockFetch(() => json(apiError('authentication_error', 'invalid x-api-key'), 401)).fetch),
        ).translateBatch(request()),
      );
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });

  test('known SDK exception: a deprecated model id is warned about, with the id only', async () => {
    // messages.create calls console.warn for ids in its deprecated-model table,
    // whatever logLevel says. Pinned here so an SDK update that widens it is seen.
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const { fetch } = mockFetch(() => json(message({ model: 'claude-opus-4-5' })));
      await createAnthropicAdapter(preset(), config({ model: 'claude-opus-4-5' }), deps(fetch)).translateBatch(request());
      expect(warn).toHaveBeenCalledTimes(1);
      const printed = warn.mock.calls.flat().map(String).join(' ');
      expect(printed).toContain('claude-opus-4-5');
      expect(printed).not.toContain(KEY);
      expect(printed).not.toContain(SEGMENTS[0].text);
    } finally {
      warn.mockRestore();
    }
  });

  test('a base URL that is not strict https is refused before the key is read', async () => {
    const { fetch, calls } = mockFetch(() => json(message()));
    const d = deps(fetch);
    const adapter = createAnthropicAdapter(preset(), config({ baseUrl: 'http://api.anthropic.com' }), d);
    const err = await caught(adapter.translateBatch(request()));
    expect(err.kind).toBe('bad_request');
    expect(d.getKey).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
  });

  test('a base URL ending in /v1 is not doubled; a proxy path is kept', async () => {
    const { fetch, calls } = mockFetch(() => json(message()));
    await createAnthropicAdapter(preset(), config({ baseUrl: 'https://api.anthropic.com/v1/' }), deps(fetch)).translateBatch(
      request(),
    );
    await createAnthropicAdapter(preset(), config({ baseUrl: 'https://gw.example.com/anthropic' }), deps(fetch)).translateBatch(
      request(),
    );
    expect(calls[0].url).toBe('https://api.anthropic.com/v1/messages');
    expect(calls[1].url).toBe('https://gw.example.com/anthropic/v1/messages');
  });

  test('extra headers are sent, but never ones that carry a key', async () => {
    const { fetch, calls } = mockFetch(() => json(message()));
    const adapter = createAnthropicAdapter(
      preset({ extraHeaders: { 'X-Preset': 'p' } }),
      config({ extraHeaders: { 'X-Reader': 'r', 'x-api-key': 'stolen', Authorization: 'Bearer other' } }),
      deps(fetch),
    );
    await adapter.translateBatch(request());
    const h = calls[0].headers;
    expect(h.get('x-preset')).toBe('p');
    expect(h.get('x-reader')).toBe('r');
    expect(h.get('x-api-key')).toBe(KEY);
    expect(h.get('authorization')).toBeNull();
  });
});

// ---------------------------------------------------------------------------

describe('reply', () => {
  test('text blocks are joined, thinking skipped, ids mapped to segment indexes', async () => {
    const { fetch } = mockFetch(() => json(message()));
    const result = await createAnthropicAdapter(preset(), config(), deps(fetch)).translateBatch(request());
    expect(result.finish).toBe('complete');
    expect(result.model).toBe('claude-haiku-5-5');
    expect([...result.translations]).toEqual([
      [7, TR7],
      [8, TR8],
    ]);
    expect(result.usage).toEqual({
      inputTokens: 152,
      outputTokens: 88,
      cachedInputTokens: 640,
      cacheWriteTokens: 0,
    });
    expect(result.reason).toBeUndefined();
  });

  test('a reply split over several text blocks is read as one', async () => {
    const reply = message({
      content: [
        { type: 'text', text: `<seg id="2">${TR8}</seg>\n<seg id="1">${TR7.slice(0, 5)}` },
        { type: 'thinking', thinking: '', signature: 'sig' },
        { type: 'text', text: `${TR7.slice(5)}</seg>\n<end/>` },
      ],
    });
    const { fetch } = mockFetch(() => json(reply));
    const result = await createAnthropicAdapter(preset(), config(), deps(fetch)).translateBatch(request());
    expect(result.translations.get(7)).toBe(TR7);
    expect(result.translations.get(8)).toBe(TR8);
    expect(result.finish).toBe('complete');
  });

  test('cache writes are reported separately', async () => {
    const reply = message({
      usage: { input_tokens: 40, cache_creation_input_tokens: 700, cache_read_input_tokens: 0, output_tokens: 90 },
    });
    const { fetch } = mockFetch(() => json(reply));
    const result = await createAnthropicAdapter(preset(), config(), deps(fetch)).translateBatch(request());
    expect(result.usage).toEqual({ inputTokens: 40, outputTokens: 90, cachedInputTokens: 0, cacheWriteTokens: 700 });
  });

  test('null cache fields are left out of usage', async () => {
    const reply = message({
      usage: { input_tokens: 40, cache_creation_input_tokens: null, cache_read_input_tokens: null, output_tokens: 9 },
    });
    const { fetch } = mockFetch(() => json(reply));
    const result = await createAnthropicAdapter(preset(), config(), deps(fetch)).translateBatch(request());
    expect(result.usage).toEqual({ inputTokens: 40, outputTokens: 9 });
  });

  test('stop_reason max_tokens keeps what parsed and reports truncated', async () => {
    const reply = message({ stop_reason: 'max_tokens' }, `<seg id="1">${TR7}</seg>\n<seg id="2">雨繼續`);
    const { fetch } = mockFetch(() => json(reply));
    const result = await createAnthropicAdapter(preset(), config(), deps(fetch)).translateBatch(request());
    expect(result.finish).toBe('truncated');
    expect([...result.translations.keys()]).toEqual([7]);
  });

  test('a missing <end/> means truncated even on end_turn', async () => {
    const reply = message({}, `<seg id="1">${TR7}</seg>`);
    const { fetch } = mockFetch(() => json(reply));
    const result = await createAnthropicAdapter(preset(), config(), deps(fetch)).translateBatch(request());
    expect(result.finish).toBe('truncated');
    expect([...result.translations.keys()]).toEqual([7]);
  });

  test('model_context_window_exceeded is truncated', async () => {
    const { fetch } = mockFetch(() => json(message({ stop_reason: 'model_context_window_exceeded' })));
    const result = await createAnthropicAdapter(preset(), config(), deps(fetch)).translateBatch(request());
    expect(result.finish).toBe('truncated');
  });

  test('stop_reason refusal: refused with the category, partial output discarded', async () => {
    const reply = message(
      {
        stop_reason: 'refusal',
        stop_details: {
          type: 'refusal',
          category: 'general_harms',
          explanation: 'This request may violate the usage policy.',
        },
      },
      `<seg id="1">${TR7}</seg>`,
    );
    const { fetch } = mockFetch(() => json(reply));
    const result = await createAnthropicAdapter(preset(), config(), deps(fetch)).translateBatch(request());
    expect(result.finish).toBe('refused');
    expect(result.translations.size).toBe(0);
    expect(result.reason).toBe('general_harms: This request may violate the usage policy.');
    expect(result.usage?.inputTokens).toBe(152);
  });

  test('the key is redacted from a refusal reason (stop_details and refusal text)', async () => {
    const reply = message({
      stop_reason: 'refusal',
      stop_details: { type: 'refusal', category: `cat ${KEY}`, explanation: `Declined for key ${KEY}.` },
    });
    const { fetch } = mockFetch(() => json(reply));
    const result = await createAnthropicAdapter(preset(), config(), deps(fetch)).translateBatch(request());
    expect(result.finish).toBe('refused');
    expect(result.reason).toBe('cat [redacted]: Declined for key [redacted].');

    const text = `I'm sorry, but I can't translate this content. (${KEY})`;
    const { fetch: f2 } = mockFetch(() => json(message({}, text)));
    const r2 = await createAnthropicAdapter(preset(), config(), deps(f2)).translateBatch(request());
    expect(r2.finish).toBe('refused');
    expect(r2.reason).not.toContain(KEY);
    expect(r2.reason).toContain('[redacted]');
  });

  test('a refusal before any output, with null stop_details', async () => {
    const reply = message({ stop_reason: 'refusal', stop_details: null, content: [] });
    const { fetch } = mockFetch(() => json(reply));
    const result = await createAnthropicAdapter(preset(), config(), deps(fetch)).translateBatch(request());
    expect(result.finish).toBe('refused');
    expect(result.reason).toBeUndefined();
    expect(result.translations.size).toBe(0);
  });

  test.each([
    ["I'm sorry, but I can't translate this content because it contains explicit material."],
    ['抱歉，我無法翻譯這段內容。'],
  ])('refusal-shaped text without <seg> tags is refused: %s', async text => {
    const { fetch } = mockFetch(() => json(message({}, text)));
    const result = await createAnthropicAdapter(preset(), config(), deps(fetch)).translateBatch(request());
    expect(result.finish).toBe('refused');
    expect(result.reason).toBe(text);
    expect(result.translations.size).toBe(0);
  });

  test('text with no tags that is not a refusal: nothing parsed, truncated', async () => {
    const { fetch } = mockFetch(() => json(message({}, '她沒有回頭看那棟房子。雨繼續落下。')));
    const result = await createAnthropicAdapter(preset(), config(), deps(fetch)).translateBatch(request());
    expect(result.finish).toBe('truncated');
    expect(result.translations.size).toBe(0);
  });

  test('a tag batch keeps short translations and tags kept in English (design 11.1)', async () => {
    const reply = message({}, '<seg id="1">原神</seg>\n<seg id="2">Fate/Grand Order</seg>\n<end/>');
    const { fetch } = mockFetch(() => json(reply));
    const segments = [
      { index: 0, text: '原神 | Genshin Impact (Video Game)', hash: '' },
      { index: 1, text: 'Fate/Grand Order', hash: '' },
    ];
    const adapter = createAnthropicAdapter(preset(), config(), deps(fetch));
    const tags = await adapter.translateBatch(request({ segments, purpose: 'tags' }));
    expect([...tags.translations.entries()]).toEqual([
      [0, '原神'],
      [1, 'Fate/Grand Order'],
    ]);
    expect((await adapter.translateBatch(request({ segments }))).translations.size).toBe(0);
  });

  test('an echoed or empty segment is left out (validated by batch.ts)', async () => {
    const reply = message({}, `<seg id="1">${SEGMENTS[0].text}</seg>\n<seg id="2"></seg>\n<end/>`);
    const { fetch } = mockFetch(() => json(reply));
    const result = await createAnthropicAdapter(preset(), config(), deps(fetch)).translateBatch(request());
    expect(result.translations.size).toBe(0);
    expect(result.finish).toBe('complete');
  });

  test('a 200 body that is not JSON is bad_output', async () => {
    const { fetch } = mockFetch(
      () => new Response('<html>oops</html>', { status: 200, headers: { 'content-type': 'application/json' } }),
    );
    const err = await caught(createAnthropicAdapter(preset(), config(), deps(fetch)).translateBatch(request()));
    expect(err.kind).toBe('bad_output');
  });

  test('a 200 body without content is bad_output', async () => {
    const { fetch } = mockFetch(() => json({ id: 'x', type: 'message' }));
    const err = await caught(createAnthropicAdapter(preset(), config(), deps(fetch)).translateBatch(request()));
    expect(err.kind).toBe('bad_output');
  });

  test('a non-JSON text/plain 200 body is bad_output', async () => {
    const { fetch } = mockFetch(() => new Response('hello', { status: 200, headers: { 'content-type': 'text/plain' } }));
    const err = await caught(createAnthropicAdapter(preset(), config(), deps(fetch)).translateBatch(request()));
    expect(err.kind).toBe('bad_output');
  });
});

// ---------------------------------------------------------------------------

describe('errors', () => {
  async function errorFor(
    status: number,
    body: unknown,
    headers: Record<string, string> = {},
    p: Preset = preset(),
  ): Promise<TranslationError> {
    const { fetch, calls } = mockFetch(() =>
      typeof body === 'string'
        ? new Response(body, { status, headers: { 'content-type': 'text/html', ...headers } })
        : json(body, status, headers),
    );
    const err = await caught(createAnthropicAdapter(p, config(), deps(fetch)).translateBatch(request()));
    expect(calls).toHaveLength(1); // maxRetries 0: the scheduler owns retries
    return err;
  }

  test.each([
    [401, 'authentication_error', 'auth'],
    [403, 'permission_error', 'auth'],
    [402, 'billing_error', 'payment'],
    [404, 'not_found_error', 'not_found'],
    [413, 'request_too_large', 'context_length'],
    [400, 'invalid_request_error', 'bad_request'],
    [429, 'rate_limit_error', 'rate_limit'],
    [500, 'api_error', 'overloaded'],
    [504, 'timeout_error', 'overloaded'],
    [529, 'overloaded_error', 'overloaded'],
  ])('%i %s -> %s', async (status, type, kind) => {
    const err = await errorFor(status, apiError(type, 'Something went wrong.'));
    expect(err.kind).toBe(kind);
    expect(err.status).toBe(status);
    expect(err.code).toBe(type);
    expect(err.providerMessage).toContain('Something went wrong.');
  });

  test('429 honours retry-after', async () => {
    const err = await errorFor(429, apiError('rate_limit_error', 'Number of requests has exceeded your rate limit.'), {
      'retry-after': '7',
    });
    expect(err.kind).toBe('rate_limit');
    expect(err.retryAfterMs).toBe(7000);
  });

  test('429 without retry-after waits for the exhausted limit to reset', async () => {
    const now = Date.UTC(2026, 11, 20, 12, 0, 0);
    const err = await errorFor(429, apiError('rate_limit_error', 'Rate limited.'), {
      'anthropic-ratelimit-requests-remaining': '0',
      'anthropic-ratelimit-requests-reset': new Date(now + 12_000).toISOString(),
      'anthropic-ratelimit-tokens-remaining': '5000',
      'anthropic-ratelimit-tokens-reset': new Date(now + 60_000).toISOString(),
      'anthropic-ratelimit-output-tokens-remaining': '0',
      'anthropic-ratelimit-output-tokens-reset': new Date(now + 20_000).toISOString(),
    });
    expect(err.retryAfterMs).toBe(20_000);
  });

  test('429 enforced_spend_limit_reached is payment, not a rate limit', async () => {
    const err = await errorFor(
      429,
      apiError('rate_limit_error', 'You have reached your monthly spend limit.', {
        error_code: 'enforced_spend_limit_reached',
      }),
      { 'retry-after': '30' },
    );
    expect(err.kind).toBe('payment');
    expect(err.code).toBe('enforced_spend_limit_reached');
  });

  // The API's messages are for people and can change; only status, error.type and
  // error.details.error_code classify (claude-api skill, error-codes.md).
  test.each([
    ['prompt is too long: 1048577 tokens > 1048576 maximum'],
    [
      'Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.',
    ],
  ])('400 invalid_request_error is bad_request whatever its message says: %s', async msg => {
    const err = await errorFor(400, apiError('invalid_request_error', msg));
    expect(err.kind).toBe('bad_request');
    expect(err.code).toBe('invalid_request_error');
    expect(err.providerMessage).toContain(msg.slice(0, 20));
  });

  test('a proxy page that is not JSON maps by status', async () => {
    const err = await errorFor(502, '<html><body>Bad gateway</body></html>');
    expect(err.kind).toBe('overloaded');
    expect(err.status).toBe(502);
    expect(err.providerMessage).toContain('Bad gateway');
  });

  test.each([
    [502, '<html><body>Bad gateway. <a href="/billing">Billing</a></body></html>', 'overloaded'],
    [503, '<html>Service unavailable: prompt is too long</html>', 'overloaded'],
    [404, '<html>Not found. Check your credit balance.</html>', 'not_found'],
    [413, '<html>Request entity too large</html>', 'context_length'],
    [429, '<html>Too many requests (billing)</html>', 'rate_limit'],
    [408, '<html>Request timeout</html>', 'timeout'],
    [400, '<html>insufficient_balance</html>', 'bad_request'],
  ])('a non-JSON %i page is mapped by status, never by its words', async (status, page, kind) => {
    const err = await errorFor(status, page);
    expect(err.kind).toBe(kind);
  });

  test.each([
    [500, 'some_new_error', 'overloaded'],
    [409, 'conflict_error', 'bad_request'],
    [422, 'some_new_error', 'bad_request'],
    [403, 'some_new_error', 'auth'],
  ])('%i with type %s -> %s', async (status, type, kind) => {
    const err = await errorFor(status, apiError(type, 'billing problem: prompt is too long'));
    expect(err.kind).toBe(kind);
  });

  test("the preset's signals are checked first", async () => {
    const p = preset({
      errors: [{ kind: 'quota', status: 429, code: 'rate_limit_error', contains: 'daily' }],
      free: { unit: 'requests', perDay: 100, resets: 'daily-utc' },
    });
    const err = await errorFor(429, apiError('rate_limit_error', 'Your daily allowance is used up.'), {}, p);
    expect(err.kind).toBe('quota');
    expect(err.resetAt).toBe(Date.UTC(2026, 11, 21));
  });

  test('the key never appears in an error', async () => {
    const err = await errorFor(401, apiError('authentication_error', `invalid x-api-key ${KEY}`));
    expect(err.kind).toBe('auth');
    expect(err.providerMessage).not.toContain(KEY);
    expect(err.message).not.toContain(KEY);
    expect(JSON.stringify(err)).not.toContain(KEY);
  });

  test('a network failure is network, redacted', async () => {
    const { fetch } = mockFetch(() => {
      throw new TypeError(`Network request failed for ${KEY}`);
    });
    const err = await caught(createAnthropicAdapter(preset(), config(), deps(fetch)).translateBatch(request()));
    expect(err.kind).toBe('network');
    expect(err.providerMessage ?? '').not.toContain(KEY);
  });

  test('SDK errors that are not HTTP responses are never network', () => {
    const ctx = { preset: preset(), secrets: [KEY], now: 0 };
    const cred = errorFromAnthropic(new Anthropic.CredentialsError(`Could not resolve ${KEY}`), ctx);
    expect(cred.kind).toBe('auth');
    expect(cred.providerMessage).toBe('Could not resolve [redacted]');
    const own = errorFromAnthropic(new Anthropic.AnthropicError(`The value of the header is invalid: ${KEY}`), ctx);
    expect(own.kind).toBe('bad_request');
    expect(own.providerMessage).not.toContain(KEY);
    const statusless = errorFromAnthropic(new Anthropic.APIError(undefined, undefined, 'stream error', undefined), ctx);
    expect(statusless.kind).toBe('bad_request');
    // A plain fetch failure is still network.
    expect(errorFromAnthropic(new TypeError('Network request failed'), ctx).kind).toBe('network');
  });

  test('SDK connection timeout and user abort classes', () => {
    const ctx = { preset: preset(), secrets: [KEY], now: 0 };
    expect(errorFromAnthropic(new Anthropic.APIConnectionTimeoutError(), ctx).kind).toBe('timeout');
    expect(errorFromAnthropic(new Anthropic.APIUserAbortError(), ctx).kind).toBe('aborted');
    const ac = new AbortController();
    ac.abort();
    expect(errorFromAnthropic(new Error('anything'), { ...ctx, signal: ac.signal }).kind).toBe('aborted');
    const own = new TranslationError('timeout');
    expect(errorFromAnthropic(own, ctx)).toBe(own);
  });
});

// ---------------------------------------------------------------------------

describe('test() and listModels()', () => {
  test('test() translates the sample and reports time and usage', async () => {
    let t = 1000;
    const { fetch, calls } = mockFetch(() => {
      t += 850;
      return json(message({}, '<seg id="1">雨停的時候，瑪拉已經走到了那座古老的石橋。她在那裡等了一個小時，數著對岸的燈籠，直到她的哥哥終於來了。</seg>\n<end/>'));
    });
    const adapter = createAnthropicAdapter(preset(), config(), deps(fetch, { now: () => t }));
    const res = await adapter.test('zh-Hant', new AbortController().signal);
    expect(res.sample).toContain('瑪拉');
    expect(res.ms).toBe(850);
    expect(res.usage?.outputTokens).toBe(88);
    expect(calls[0].body.messages[0].content).toBe(`<seg id="1">${TEST_SAMPLE}</seg>`);
  });

  test('test() surfaces a refusal', async () => {
    const reply = message({
      stop_reason: 'refusal',
      stop_details: { type: 'refusal', category: 'general_harms', explanation: null },
      content: [],
    });
    const { fetch } = mockFetch(() => json(reply));
    const err = await caught(createAnthropicAdapter(preset(), config(), deps(fetch)).test('zh-Hans', new AbortController().signal));
    expect(err.kind).toBe('refusal');
    expect(err.providerMessage).toBe('general_harms');
  });

  test('test() with an unusable reply is bad_output', async () => {
    const { fetch } = mockFetch(() => json(message({}, 'OK')));
    const err = await caught(createAnthropicAdapter(preset(), config(), deps(fetch)).test('zh-Hans', new AbortController().signal));
    expect(err.kind).toBe('bad_output');
  });

  test('test() passes an auth error through', async () => {
    const { fetch } = mockFetch(() => json(apiError('authentication_error', 'invalid x-api-key'), 401));
    const err = await caught(createAnthropicAdapter(preset(), config(), deps(fetch)).test('zh-Hans', new AbortController().signal));
    expect(err.kind).toBe('auth');
  });

  test('listModels() reads GET /v1/models', async () => {
    const { fetch, calls } = mockFetch(() =>
      json({
        data: [
          { type: 'model', id: 'claude-haiku-5-5', display_name: 'Claude Haiku 5.5', created_at: '2026-10-01T00:00:00Z' },
          { type: 'model', id: 'claude-sonnet-5-5', display_name: 'Claude Sonnet 5.5', created_at: '2026-09-01T00:00:00Z' },
        ],
        has_more: false,
        first_id: 'claude-haiku-5-5',
        last_id: 'claude-sonnet-5-5',
      }),
    );
    const d = deps(fetch);
    const ids = await createAnthropicAdapter(preset(), config(), d).listModels!(new AbortController().signal);
    expect(ids).toEqual(['claude-haiku-5-5', 'claude-sonnet-5-5']);
    expect(calls[0].init.method).toBe('GET');
    expect(calls[0].url.startsWith('https://api.anthropic.com/v1/models')).toBe(true);
    expect(d.getKey).toHaveBeenCalledTimes(1);
  });

  function modelsPage(ids: string[], hasMore: boolean) {
    return {
      data: ids.map(id => ({ type: 'model', id, display_name: id, created_at: '2026-10-01T00:00:00Z' })),
      has_more: hasMore,
      first_id: ids[0] ?? null,
      last_id: ids[ids.length - 1] ?? null,
    };
  }

  test('listModels() follows has_more with after_id, one key read, the signal on every page', async () => {
    const ac = new AbortController();
    const { fetch, calls } = mockFetch(call =>
      json(
        call.url.includes('after_id=')
          ? modelsPage(['claude-opus-5-5'], false)
          : modelsPage(['claude-haiku-5-5', 'claude-sonnet-5-5'], true),
      ),
    );
    const d = deps(fetch);
    const ids = await createAnthropicAdapter(preset(), config(), d).listModels!(ac.signal);
    expect(ids).toEqual(['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5']);
    expect(calls).toHaveLength(2);
    expect(calls[0].url).toBe('https://api.anthropic.com/v1/models?limit=100');
    expect(calls[1].url).toBe('https://api.anthropic.com/v1/models?limit=100&after_id=claude-sonnet-5-5');
    expect(d.getKey).toHaveBeenCalledTimes(1);
    for (const c of calls) {
      expect(c.init.signal).toBeDefined();
      expect(c.headers.get('x-api-key')).toBe(KEY);
    }
  });

  test("the caller's signal reaches a later page's request in flight", async () => {
    const ac = new AbortController();
    const { fetch, calls } = mockFetch(call => {
      if (!call.url.includes('after_id=')) return json(modelsPage(['claude-haiku-5-5'], true));
      return new Promise<Response>((_res, rej) => {
        call.init.signal?.addEventListener('abort', () => {
          const e = new Error('The operation was aborted');
          e.name = 'AbortError';
          rej(e);
        });
        ac.abort();
      });
    });
    const err = await caught(createAnthropicAdapter(preset(), config(), deps(fetch)).listModels!(ac.signal));
    expect(err.kind).toBe('aborted');
    expect(calls).toHaveLength(2);
    expect(calls[1].init.signal?.aborted).toBe(true);
  });

  test('listModels() aborted between pages is aborted, and no later page is requested', async () => {
    const ac = new AbortController();
    const { fetch, calls } = mockFetch(call => {
      if (!call.url.includes('after_id=')) {
        ac.abort();
        return json(modelsPage(['claude-haiku-5-5'], true));
      }
      return json(modelsPage(['claude-opus-5-5'], false));
    });
    const err = await caught(createAnthropicAdapter(preset(), config(), deps(fetch)).listModels!(ac.signal));
    expect(err.kind).toBe('aborted');
    expect(calls).toHaveLength(1);
  });

  test('listModels() stops at 500 ids', async () => {
    let page = 0;
    const { fetch, calls } = mockFetch(() => {
      page += 1;
      const ids = Array.from({ length: 100 }, (_, i) => `model-${page}-${i}`);
      return json(modelsPage(ids, true));
    });
    const ids = await createAnthropicAdapter(preset(), config(), deps(fetch)).listModels!(new AbortController().signal);
    expect(ids).toHaveLength(500);
    expect(calls).toHaveLength(5);
  });

  // Every SDK request URL goes through `new URL(...)`, `url.searchParams` and
  // `url.search =` (client.buildURL). Jest runs Node's WHATWG URL; the app runs React
  // Native's regex polyfill. Load that polyfill (Babel, as Metro would) and check the
  // URLs the SDK builds with it.
  test("the SDK builds the same URLs with React Native's URL polyfill", async () => {
    const babel = require('@babel/core');
    const fs = require('fs');
    const path = require('path');
    const dir = path.join(path.dirname(require.resolve('react-native/package.json')), 'Libraries/Blob');
    const load = (file: string, stubs: Record<string, unknown>) => {
      const { code } = babel.transformSync(fs.readFileSync(path.join(dir, file), 'utf8'), {
        filename: path.join(dir, file),
        babelrc: false,
        configFile: false,
        presets: [require.resolve('@react-native/babel-preset')],
      });
      const mod = { exports: {} as Record<string, unknown> };
      // eslint-disable-next-line no-new-func
      new Function('exports', 'require', 'module', code)(
        mod.exports,
        (id: string) => (id in stubs ? stubs[id] : require(id)),
        mod,
      );
      return mod.exports;
    };
    const usp = load('URLSearchParams.js', {});
    const rn = load('URL.js', { './NativeBlobModule': { __esModule: true, default: null }, './URLSearchParams': usp });
    const g = globalThis as unknown as { URL: unknown; URLSearchParams: unknown };
    const saved = { URL: g.URL, URLSearchParams: g.URLSearchParams };
    g.URL = rn.URL;
    g.URLSearchParams = usp.URLSearchParams;
    try {
      const { fetch, calls } = mockFetch(call =>
        call.url.includes('/v1/models')
          ? json(
              call.url.includes('after_id=')
                ? modelsPage(['claude-opus-5-5'], false)
                : modelsPage(['claude-haiku-5-5'], true),
            )
          : json(message()),
      );
      for (const baseUrl of ['https://api.anthropic.com/v1', 'https://gw.example.com/anthropic']) {
        const adapter = createAnthropicAdapter(preset(), config({ baseUrl }), deps(fetch));
        expect((await adapter.translateBatch(request())).finish).toBe('complete');
        expect(await adapter.listModels!(new AbortController().signal)).toEqual(['claude-haiku-5-5', 'claude-opus-5-5']);
      }
      expect(calls.map(c => c.url)).toEqual([
        'https://api.anthropic.com/v1/messages',
        'https://api.anthropic.com/v1/models?limit=100',
        'https://api.anthropic.com/v1/models?limit=100&after_id=claude-haiku-5-5',
        'https://gw.example.com/anthropic/v1/messages',
        'https://gw.example.com/anthropic/v1/models?limit=100',
        'https://gw.example.com/anthropic/v1/models?limit=100&after_id=claude-haiku-5-5',
      ]);
      expect(new (g.URL as typeof URL)('https://x.example/a?b=1').searchParams.constructor).toBe(usp.URLSearchParams);
    } finally {
      g.URL = saved.URL;
      g.URLSearchParams = saved.URLSearchParams;
    }
  });

  test('listModels() maps errors', async () => {
    const { fetch } = mockFetch(() => json(apiError('authentication_error', 'invalid x-api-key'), 401));
    const err = await caught(createAnthropicAdapter(preset(), config(), deps(fetch)).listModels!(new AbortController().signal));
    expect(err.kind).toBe('auth');
  });

  test('the adapter reports its kind and model', () => {
    const { fetch } = mockFetch(() => json(message()));
    const adapter = createAnthropicAdapter(preset(), config({ model: 'claude-sonnet-5-5' }), deps(fetch));
    expect(adapter.kind).toBe('anthropic');
    expect(adapter.model).toBe('claude-sonnet-5-5');
  });
});
