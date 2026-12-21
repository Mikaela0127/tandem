// redact(): a key echoed inside a JSON string, and apikey / api_key fields (review
// A1-2.3, A2-2.2). Test values only, never real keys.

import { redact } from '../../main/translation/providers/http';

describe('redact: JSON-escaped echoes of the key', () => {
  test('a key with a double quote or backslash, echoed by JSON.stringify', () => {
    for (const key of ['custom"Key0123456789', 'custom\\Key0123456789', 'a"b\\c/d0123456789']) {
      const echoed = JSON.stringify({ error: { message: `invalid key ${key}` } });
      const out = redact(echoed, [key]);
      expect(out).toContain('[redacted]');
      expect(out).not.toContain(JSON.stringify(key).slice(1, -1));
      expect(out).not.toContain('0123456789');
    }
  });

  test("a key with '/' echoed as '\\/' (PHP-style JSON)", () => {
    const key = 'custom/Key/0123456789';
    const out = redact('{"error":"bad key custom\\/Key\\/0123456789"}', [key]);
    expect(out).toBe('{"error":"bad key [redacted]"}');
  });

  test('the plain echo is still removed, and short placeholders still ignored', () => {
    const key = 'plainTestKey0123456789';
    expect(redact(`bad ${key}!`, [key])).toBe('bad [redacted]!');
    expect(redact(`bad ${key}!`, [`  ${key}  `])).toBe('bad [redacted]!');
    expect(redact('unknown model mixtral', ['x'])).toBe('unknown model mixtral');
  });
});

describe('redact: field names', () => {
  test('apikey and api_key values are removed like api-key', () => {
    expect(redact('{"apikey":"abc123"}')).toBe('{"apikey":"[redacted]"}');
    expect(redact('{"api_key": "abc123"}')).toBe('{"api_key": "[redacted]"}');
    expect(redact('apiKey=abc123 rest')).toBe('apiKey=[redacted] rest');
    expect(redact('api-key: abc123')).toBe('api-key: [redacted]');
    expect(redact('{"x-api-key":"abc123"}')).toBe('{"x-api-key":"[redacted]"}');
  });
});

describe('redact: other auth schemes, encoded keys, extra-header values', () => {
  const { redact: r, requestSecrets } = require('../../main/translation/providers/http');

  test('Authorization with a Basic or Token scheme loses its token, not just the scheme word', () => {
    expect(r('Authorization: Basic dXNlcjpwYXNzd29yZA==')).not.toContain('dXNlcjpwYXNzd29yZA');
    expect(r('authorization: Token abcdefgh12345678')).not.toContain('abcdefgh12345678');
  });

  test('a percent-encoded key in a URL is removed', () => {
    const key = 'abc:def/ghi+jkl=1234';
    expect(r(`GET /v2/x?key=${encodeURIComponent(key)} failed`, [key])).not.toContain(encodeURIComponent(key));
  });

  test('values of the reader-supplied extra headers are secrets too', () => {
    const secrets = requestSecrets('sk-the-real-key-123456', { 'CF-Access-Client-Secret': 'gateway-token-9876543' });
    expect(r('denied for gateway-token-9876543', secrets)).toBe('denied for [redacted]');
    expect(requestSecrets(undefined, undefined)).toEqual([]);
  });

  test('x-api-key with no scheme word keeps working', () => {
    expect(r('x-api-key: abcdefgh12345678 is invalid')).toBe('x-api-key: [redacted] is invalid');
  });
});

describe('redact: ordinary words are kept', () => {
  const { redact: r } = require('../../main/translation/providers/http');

  test('"Basic" in a sentence is not taken for a credential', () => {
    expect(r('Basic authentication failed for this resource')).toBe(
      'Basic authentication failed for this resource',
    );
  });
});
