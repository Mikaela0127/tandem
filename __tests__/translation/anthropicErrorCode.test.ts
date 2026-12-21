// The Anthropic path reports only identifier-shaped error codes, never free-form
// provider text (review A1-2.1). Test key only.

import Anthropic from '@anthropic-ai/sdk';

import { errorFromAnthropic } from '../../main/translation/providers/anthropic';
import { Preset } from '../../main/translation/providers/types';

const KEY = 'proxyKEY0123456789abcdefXYZ';

const preset: Preset = {
  id: 'claude',
  name: 'Claude',
  group: 'international',
  kind: 'anthropic',
  baseUrl: 'https://api.anthropic.com',
  auth: { header: 'x-api-key', prefix: '' },
  keyUrl: null,
  docsUrl: 'https://platform.claude.com/docs',
  limits: { concurrency: 2, rpm: 50, batchSegments: 10, batchChars: 2500 },
  models: [{ id: 'claude-haiku-5-5', reasoning: 'minimal' }],
  filtersExplicit: false,
  errors: [],
  notices: [],
  recommendOrder: 5,
};

const ctx = { preset, secrets: [KEY], now: 0 };
const headers = new Headers({ 'content-type': 'application/json' });
const apiError = (status: number, body: unknown) => Anthropic.APIError.generate(status, body as object, undefined, headers);

describe('errorFromAnthropic code', () => {
  test('a flat error string from a gateway is not a code', () => {
    const e = errorFromAnthropic(apiError(401, { error: `Unauthorized: invalid key ${KEY}` }), ctx);
    expect(e.kind).toBe('auth');
    expect(e.code).toBeUndefined();
    expect(JSON.stringify(e)).not.toContain(KEY);
  });

  test('a free-form details.error_code falls back to the error type', () => {
    const e = errorFromAnthropic(
      apiError(400, {
        type: 'error',
        error: { type: 'invalid_request_error', message: 'bad', details: { error_code: `key ${KEY} is wrong` } },
      }),
      ctx,
    );
    expect(e.code).toBe('invalid_request_error');
  });

  test('identifier codes are kept, details.error_code first', () => {
    const e = errorFromAnthropic(
      apiError(429, {
        type: 'error',
        error: { type: 'rate_limit_error', message: 'cap', details: { error_code: 'enforced_spend_limit_reached' } },
      }),
      ctx,
    );
    expect(e.kind).toBe('payment');
    expect(e.code).toBe('enforced_spend_limit_reached');
    expect(errorFromAnthropic(apiError(529, { type: 'error', error: { type: 'overloaded_error', message: 'busy' } }), ctx).code).toBe(
      'overloaded_error',
    );
  });
});
