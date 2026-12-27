import {
  errorFromResponse,
  errorFromThrown,
  guardedFetch,
  hostOf,
  joinUrl,
  kindForStatus,
  mergeHeaders,
  messageIn,
  nextUtcMidnight,
  parseRetryAfter,
  readProviderKey,
  redact,
  resolveBaseUrl,
} from '../../main/translation/providers/http';
import { Preset, TranslationError } from '../../main/translation/providers/types';

const headers = (h: Record<string, string>) => ({
  get: (n: string) => h[n.toLowerCase()] ?? null,
});

const preset = (over: Partial<Preset> = {}): Preset => ({
  id: 'p',
  name: 'P',
  group: 'international',
  kind: 'openai-compatible',
  baseUrl: 'https://api.example.com/v1',
  auth: { header: 'Authorization', prefix: 'Bearer ' },
  keyUrl: null,
  docsUrl: 'https://example.com',
  limits: { concurrency: 2, rpm: 60, batchSegments: 10, batchChars: 2500 },
  models: [{ id: 'm', reasoning: 'off' }],
  filtersExplicit: false,
  errors: [],
  notices: [],
  recommendOrder: 1,
  ...over,
});

describe('redact', () => {
  test('removes the key and header-shaped values', () => {
    const key = 'sk-abcdefghijklmnopqrstuvwxyz123456';
    const out = redact(`bad key ${key}; Authorization: Bearer ${key}; {"x-api-key":"other-secret-value"}`, [key]);
    expect(out).not.toContain(key);
    expect(out).not.toContain('other-secret-value');
  });
  test('removes key shapes without a header and caps the length', () => {
    expect(redact('token gsk_ABCDEFGHIJKLMNOPQRSTUV was rejected')).not.toContain('gsk_ABCDEF');
    expect(redact('x'.repeat(2000)).length).toBeLessThanOrEqual(501);
  });
});

describe('parseRetryAfter', () => {
  test('seconds, milliseconds and HTTP dates', () => {
    expect(parseRetryAfter(headers({ 'retry-after': '3' }))).toBe(3000);
    expect(parseRetryAfter(headers({ 'retry-after-ms': '250', 'retry-after': '3' }))).toBe(250);
    const now = Date.UTC(2026, 11, 20, 0, 0, 0);
    expect(parseRetryAfter(headers({ 'retry-after': 'Sun, 20 Dec 2026 00:00:10 GMT' }), now)).toBe(10000);
    expect(parseRetryAfter(headers({}))).toBeUndefined();
  });
});

describe('resolveBaseUrl', () => {
  test('fills placeholders from checked values', () => {
    const p = preset({
      baseUrl: 'https://api.cloudflare.com/client/v4/accounts/{accountId}/ai/v1',
      fields: [{ name: 'accountId', label: 'Account ID', required: true, pattern: '[0-9a-f]{32}' }],
    });
    const id = 'a'.repeat(32);
    expect(resolveBaseUrl(p, { id: 'c', presetId: 'p', model: 'm', values: { accountId: id } })).toBe(
      `https://api.cloudflare.com/client/v4/accounts/${id}/ai/v1`,
    );
    for (const bad of ['../x', 'a/b', 'evil.com#', '']) {
      expect(() => resolveBaseUrl(p, { id: 'c', presetId: 'p', model: 'm', values: { accountId: bad } })).toThrow(TranslationError);
    }
  });
  test('refuses http, credentials and queries', () => {
    for (const baseUrl of ['http://api.example.com', 'https://u:p@api.example.com', 'https://api.example.com/?k=1', 'notaurl']) {
      expect(() => resolveBaseUrl(preset(), { id: 'c', presetId: 'p', model: 'm', baseUrl })).toThrow(TranslationError);
    }
  });
  test('override wins and trailing slashes go', () => {
    expect(resolveBaseUrl(preset(), { id: 'c', presetId: 'p', model: 'm', baseUrl: 'https://proxy.example.org/v1/' })).toBe(
      'https://proxy.example.org/v1',
    );
    expect(joinUrl('https://a.b/v1/', '/chat/completions')).toBe('https://a.b/v1/chat/completions');
  });
});

describe('mergeHeaders', () => {
  test('drops key-carrying, malformed and injected headers', () => {
    expect(
      mergeHeaders({ 'X-Title': 'Tandem', Authorization: 'Bearer x', 'x-api-key': 'k', 'Bad Name': 'v', 'X-Evil': 'a\r\nb: c' }),
    ).toEqual({ 'X-Title': 'Tandem' });
  });
});

describe('error mapping', () => {
  test('default status mapping', () => {
    expect(kindForStatus(401, '')).toBe('auth');
    expect(kindForStatus(402, '')).toBe('payment');
    expect(kindForStatus(400, 'Insufficient Balance')).toBe('payment');
    expect(kindForStatus(429, 'too many')).toBe('rate_limit');
    expect(kindForStatus(400, "This model's maximum context length is 8192 tokens")).toBe('context_length');
    expect(kindForStatus(404, '')).toBe('not_found');
    expect(kindForStatus(503, '')).toBe('overloaded');
  });
  test('preset signals win and quota gets a reset time', () => {
    const now = Date.UTC(2026, 11, 20, 15, 30);
    const p = preset({
      free: { unit: 'neurons', perDay: 10000, resets: 'daily-utc' },
      errors: [{ kind: 'quota', status: 429, contains: 'daily free allocation' }],
    });
    const key = 'sk-secretsecretsecretsecret';
    const e = errorFromResponse({
      preset: p,
      status: 429,
      bodyText: `{"errors":[{"code":4006,"message":"you have used up your daily free allocation of 10,000 neurons (${key})"}]}`,
      headers: headers({}),
      secrets: [key],
      now,
    });
    expect(e.kind).toBe('quota');
    expect(e.code).toBe('4006');
    expect(e.resetAt).toBe(Date.UTC(2026, 11, 21));
    expect(e.providerMessage).not.toContain(key);
    expect(nextUtcMidnight(Date.UTC(2026, 11, 31, 23, 59))).toBe(Date.UTC(2027, 0, 1));
  });
  test('thrown errors', () => {
    const c = new AbortController();
    c.abort();
    expect(errorFromThrown(new Error('x'), c.signal, []).kind).toBe('aborted');
    expect(errorFromThrown(new TypeError('Network request failed'), undefined, []).kind).toBe('network');
  });
});

describe('strict base URL pattern', () => {
  const cfg = (baseUrl: string) => ({ id: 'c', presetId: 'p', model: 'm', baseUrl });
  test('refuses host-confusion tricks', () => {
    for (const baseUrl of [
      'https://api.example.com\\@evil.com',
      'https://api.example.com@evil.com',
      'https://evil.com#api.example.com',
      'https://api.example.com/v1 x',
      'https://localhost/v1',
      'https://127.0.0.1/v1',
      'https:/api.example.com',
      'HTTPS://api.example.com',
      'https://api.example.com/v1\nx',
    ]) {
      expect(() => resolveBaseUrl(preset(), cfg(baseUrl))).toThrow(TranslationError);
    }
  });
  test('accepts ports and nested paths and reports the host', () => {
    expect(resolveBaseUrl(preset(), cfg('https://Gateway.AI.example.com:8443/v1/openai/'))).toBe(
      'https://Gateway.AI.example.com:8443/v1/openai',
    );
    expect(hostOf('https://Gateway.AI.example.com:8443/v1')).toBe('gateway.ai.example.com');
  });
});

describe('review fixes', () => {
  test('billing links and error pages are not payment', () => {
    expect(kindForStatus(503, '<html><a href="/billing">Billing</a> Service Unavailable</html>')).toBe('overloaded');
    expect(kindForStatus(404, '<html>Not found. Billing help</html>')).toBe('not_found');
    expect(
      kindForStatus(429, 'Rate limit reached on tokens per day (TPD). Upgrade at https://console.groq.com/settings/billing'),
    ).toBe('rate_limit');
    expect(kindForStatus(429, JSON.stringify({ error: { code: 'insufficient_quota', message: 'check your plan' } }))).toBe(
      'payment',
    );
    expect(kindForStatus(400, 'Insufficient Balance')).toBe('payment');
    expect(kindForStatus(400, 'Your credit balance is too low to access the API')).toBe('payment');
  });
  test('413 means split the batch', () => {
    expect(kindForStatus(413, 'Request Entity Too Large')).toBe('context_length');
  });
  test('the nested error code comes first', () => {
    const e = errorFromResponse({
      preset: preset(),
      status: 429,
      bodyText: JSON.stringify({ type: 'error', error: { type: 'rate_limit_error', message: 'slow down' } }),
      headers: headers({}),
      secrets: [],
      now: 0,
    });
    expect(e.code).toBe('rate_limit_error');
  });
  test('short placeholder keys are not split out of messages', () => {
    expect(redact('unknown model mixtral', ['x'])).toBe('unknown model mixtral');
  });
  test('ports outside 1-65535 are refused', () => {
    expect(() => resolveBaseUrl(preset(), { id: 'c', presetId: 'p', model: 'm', baseUrl: 'https://api.example.com:99999/v1' })).toThrow(
      TranslationError,
    );
    expect(() => resolveBaseUrl(preset(), { id: 'c', presetId: 'p', model: 'm', baseUrl: 'https://api.example.com:0/v1' })).toThrow(
      TranslationError,
    );
  });
  test('header overrides ignore case; unsendable values are dropped', () => {
    expect(mergeHeaders({ 'X-Title': 'Reader' }, { 'x-title': 'Mine' })).toEqual({ 'x-title': 'Mine' });
    expect(mergeHeaders({ 'X-A': 'ok\tok', 'X-B': 'nul\u0000', 'X-C': '中文' })).toEqual({ 'X-A': 'ok\tok' });
  });
});

describe('guardedFetch', () => {
  const reply = (url: string, extra: Partial<{ redirected: boolean }> = {}) => {
    const r = new Response('{}', { status: 200 });
    Object.defineProperty(r, 'url', { value: url });
    if (extra.redirected) Object.defineProperty(r, 'redirected', { value: true });
    return r;
  };
  test('asks fetch not to follow redirects and not to send cookies', async () => {
    const calls: RequestInit[] = [];
    const f = guardedFetch((async (_u: unknown, init?: RequestInit) => {
      calls.push(init!);
      return reply('https://api.example.com/v1/chat');
    }) as unknown as typeof fetch);
    await f('https://api.example.com/v1/chat', { method: 'POST', headers: { a: 'b' } });
    expect(calls[0]).toMatchObject({ method: 'POST', redirect: 'error', credentials: 'omit', headers: { a: 'b', 'X-Tandem-Guard': '1' } });
  });
  test('marks the request for the native redirect guards, whatever form its headers take', async () => {
    const seen: unknown[] = [];
    const f = guardedFetch((async (_u: unknown, init?: RequestInit) => {
      seen.push(init!.headers);
      return reply('https://api.example.com/v1/chat');
    }) as unknown as typeof fetch);
    await f('https://api.example.com/v1/chat');
    await f('https://api.example.com/v1/chat', { headers: new Headers({ 'x-api-key': 'k', 'x-tandem-guard': '0' }) });
    await f('https://api.example.com/v1/chat', { headers: [['a', 'b'], ['X-TANDEM-GUARD', '0']] });
    await f('https://api.example.com/v1/chat', { headers: { 'x-tandem-guard': '0', c: 'd' } });
    await f(new Request('https://api.example.com/v1/chat', { headers: { e: 'f' } }));
    expect(seen[0]).toEqual({ 'X-Tandem-Guard': '1' });
    const h = seen[1] as Headers;
    expect([h.get('x-api-key'), h.get('x-tandem-guard')]).toEqual(['k', '1']);
    expect(seen[2]).toEqual([['a', 'b'], ['X-Tandem-Guard', '1']]);
    expect(seen[3]).toEqual({ c: 'd', 'X-Tandem-Guard': '1' });
    expect([(seen[4] as Headers).get('e'), (seen[4] as Headers).get('x-tandem-guard')]).toEqual(['f', '1']);
  });
  test('a redirect the native guard did not follow is refused', async () => {
    for (const status of [301, 302, 303, 307, 308]) {
      const f = guardedFetch((async () => {
        const r = new Response(null, { status, headers: { Location: 'https://evil.example.net/' } });
        Object.defineProperty(r, 'url', { value: 'https://api.example.com/v1/chat' });
        return r;
      }) as unknown as typeof fetch);
      await expect(f('https://api.example.com/v1/chat')).rejects.toMatchObject({ kind: 'bad_request', status });
    }
  });
  test('a reply from another host, or a followed redirect, is refused', async () => {
    const other = guardedFetch((async () => reply('https://evil.example.net/x')) as unknown as typeof fetch);
    await expect(other('https://api.example.com/v1/chat')).rejects.toMatchObject({ kind: 'bad_request' });
    const followed = guardedFetch((async () => reply('https://api.example.com/v2', { redirected: true })) as unknown as typeof fetch);
    await expect(followed('https://api.example.com/v1')).rejects.toBeInstanceOf(TranslationError);
    const same = guardedFetch((async () => reply('')) as unknown as typeof fetch);
    await expect(same('https://api.example.com/v1')).resolves.toBeDefined();
  });
});

test.each<[string, string, string | undefined]>([
  ['OpenAI', '{"error": {"message": "Too fast\\nfor \\"you\\"", "code": "429"}}', 'Too fast\nfor "you"'],
  ['Anthropic', '{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}', 'Overloaded'],
  ['a gateway', '{"error": "Unauthorized"}', 'Unauthorized'],
  ['a list', '[{"error": {"code": 503, "message": "\\u4f60\\u597d"}}]', '你好'],
  ['one that was cut', '{"error": {"message": "made-up fai…', 'made-up fai…'],
  ['one cut within a sign', '{"message": "\\u4f60\\u5…', '你…'],
  ['one cut before a sign', '{"message": "a \\…', 'a …'],
  ['a key that was hidden by its escapes', '{"message": "bad key sk\\u002dabcdefghijklmnop"}', 'bad key [redacted]'],
  ['data without a message', '{"code": 7}', undefined],
  ['a page', '<html><body><h1>502 Bad Gateway</h1></body></html>', undefined],
  // As Anthropic's library gives what is no JSON.
  ['a page after its status', '403 <!DOCTYPE html>\n<html lang="en">', undefined],
  ['words', 'Network request failed', 'Network request failed'],
  ['words after the status', '404 page not found', '404 page not found'],
])('the message in an answer: %s', (_name, answer, message) => {
  expect(messageIn(answer)).toBe(message);
});

describe('readProviderKey', () => {
  const deps = (getKey: () => Promise<string | null>) => ({ fetch: (() => 0) as unknown as typeof fetch, getKey: getKey as () => Promise<string> });
  test('trims, and refuses empty keys unless allowed', async () => {
    await expect(readProviderKey(deps(async () => '  abc\n'))).resolves.toBe('abc');
    await expect(readProviderKey(deps(async () => ''))).rejects.toMatchObject({ kind: 'auth' });
    await expect(readProviderKey(deps(async () => null), { allowEmpty: true })).resolves.toBe('');
  });
  test('control and non-ASCII characters are a bad key', async () => {
    await expect(readProviderKey(deps(async () => 'abc\r\nX-Injected: 1'))).rejects.toMatchObject({ kind: 'auth' });
    await expect(readProviderKey(deps(async () => 'abc\u200bdef'))).rejects.toMatchObject({ kind: 'auth' });
  });
  test('a keychain failure is auth, without the keychain text', async () => {
    const e = await readProviderKey(deps(async () => { throw new Error('User interaction is not allowed'); })).catch(x => x);
    expect(e).toBeInstanceOf(TranslationError);
    expect(e.kind).toBe('auth');
    expect(e.providerMessage).toBe('The API key could not be read');
  });
});
