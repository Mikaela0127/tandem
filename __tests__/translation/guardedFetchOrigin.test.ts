// guardedFetch's JS backstop compares the whole origin (scheme, host, effective port),
// as the native redirect guards do (review A2-1.2).

import { guardedFetch } from '../../main/translation/providers/http';
import { TranslationError } from '../../main/translation/providers/types';

const replyFrom = (url: string) => {
  const r = new Response('{}', { status: 200 });
  Object.defineProperty(r, 'url', { value: url });
  return r;
};

const fetchReplyingFrom = (url: string) => guardedFetch((async () => replyFrom(url)) as unknown as typeof fetch);

describe('guardedFetch origin check', () => {
  test.each([
    ['a downgrade to http', 'http://api.example.com/v1/chat'],
    ['another port', 'https://api.example.com:8443/v1/chat'],
    ['another host', 'https://evil.example.net/v1/chat'],
    ['another scheme', 'wss://api.example.com/v1/chat'],
    ['an unreadable URL', 'not a url'],
  ])('a reply from %s is refused', async (_name, url) => {
    await expect(fetchReplyingFrom(url)('https://api.example.com/v1/chat')).rejects.toMatchObject({ kind: 'bad_request' });
  });

  test('the request and the reply must both be https', async () => {
    await expect(fetchReplyingFrom('http://api.example.com/v1')('http://api.example.com/v1')).rejects.toBeInstanceOf(
      TranslationError,
    );
  });

  test.each([
    ['the same URL', 'https://api.example.com/v1/chat', 'https://api.example.com/v1/chat'],
    ['an explicit default port', 'https://api.example.com/v1/chat', 'https://api.example.com:443/v1/chat'],
    ['an explicit default port on the request', 'https://api.example.com:443/v1', 'https://api.example.com/v1'],
    ['another letter case', 'https://API.Example.com/v1', 'HTTPS://api.example.com/v1'],
    ['the same custom port', 'https://api.example.com:8443/v1', 'https://api.example.com:8443/other'],
    ['no reply URL', 'https://api.example.com/v1', ''],
  ])('%s is accepted', async (_name, requested, replied) => {
    await expect(fetchReplyingFrom(replied)(requested)).resolves.toBeDefined();
  });
});
