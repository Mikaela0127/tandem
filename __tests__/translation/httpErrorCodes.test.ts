// Error codes are identifiers, never free-form provider text (review A1-2.1), and an
// API that echoes the request in its errors can say what the reader sees instead.

import { errorCodes, errorFromResponse, pickErrorCode } from '../../main/translation/providers/http';
import { Preset } from '../../main/translation/providers/types';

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

const noHeaders = { get: () => null };
// A test value, not a real key; no recognisable prefix, so only the secrets list
// can remove it.
const KEY = 'proxyTestKey0123456789abcdef';

describe('errorCodes', () => {
  test('keeps identifier-shaped strings and numbers', () => {
    expect(
      errorCodes({ error: { code: 'invalid_api_key', type: 'Throttling.RateQuota', status: 'PERMISSION_DENIED' }, code: 4006 }),
    ).toEqual(['invalid_api_key', 'Throttling.RateQuota', 'PERMISSION_DENIED', '4006']);
    expect(errorCodes({ error_code: '000001' })).toEqual(['000001']);
  });

  test('drops free-form messages, over-long values and non-finite numbers', () => {
    expect(errorCodes({ error: `Unauthorized: invalid key ${KEY}` })).toEqual([]);
    expect(errorCodes({ error: { code: 'x'.repeat(65), type: 'has space' }, code: '' })).toEqual([]);
    expect(errorCodes({ code: Infinity, err_code: NaN })).toEqual([]);
    expect(errorCodes({ error: 'invalid_api_key' })).toEqual(['invalid_api_key']);
  });
});

describe('pickErrorCode', () => {
  test('the first code-shaped candidate that holds no secret', () => {
    expect(pickErrorCode([null, 'free text here', 'rate_limit_error'], [])).toBe('rate_limit_error');
    expect(pickErrorCode([KEY, 'auth_error'], [KEY])).toBe('auth_error');
    expect(pickErrorCode([429], [])).toBe('429');
    expect(pickErrorCode([undefined, {}, 'two words'], [])).toBeUndefined();
  });
});

describe('errorFromResponse', () => {
  test('a flat error string is not a code', () => {
    const e = errorFromResponse({
      preset: preset(),
      status: 401,
      bodyText: JSON.stringify({ error: `Unauthorized: invalid key ${KEY}` }),
      headers: noHeaders,
      secrets: [KEY],
      now: 0,
    });
    expect(e.kind).toBe('auth');
    expect(e.code).toBeUndefined();
    expect(JSON.stringify(e)).not.toContain(KEY);
  });

  test('a code that is the key itself is not reported', () => {
    const e = errorFromResponse({
      preset: preset(),
      status: 401,
      bodyText: JSON.stringify({ error: KEY, code: 'bad_key' }),
      headers: noHeaders,
      secrets: [KEY],
      now: 0,
    });
    expect(e.code).toBe('bad_key');
  });

  test('describe replaces the body as the message; without it the body is kept', () => {
    const bodyText = JSON.stringify({ error_code: '10003', error_msg: 'too long', src_text: 'Story text here.' });
    const args = { preset: preset(), status: 400, bodyText, headers: noHeaders, secrets: [KEY], now: 0 };
    const described = errorFromResponse({
      ...args,
      describe: body => `${(body as { error_code: string }).error_code}: ${KEY}`,
    });
    expect(described.providerMessage).toBe('10003: [redacted]');
    expect(described.code).toBe('10003');
    expect(errorFromResponse({ ...args, describe: () => undefined }).providerMessage).toBeUndefined();
    expect(errorFromResponse(args).providerMessage).toContain('Story text here.');
  });
});
