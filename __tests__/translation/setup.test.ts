jest.mock('react-native-keychain', () => ({
  ACCESSIBLE: { WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'a' },
  STORAGE_TYPE: { AES_GCM_NO_AUTH: 's' },
}));

import { PRESETS } from '../../main/translation/providers/presets';
import { TranslationError } from '../../main/translation/providers/types';
import {
  adviceFor,
  customHost,
  defaultConfig,
  formatHeaderLines,
  keyRequired,
  parseHeaderLines,
  presetSections,
  runConnectionTest,
  sectionOf,
} from '../../main/translation/setup';

const FAKE_KEY = 'sk-test-fake-key-0123456789abcdef';
const preset = (id: string) => PRESETS.find(p => p.id === id)!;

test('sections follow design 4.4: on this phone, free, paid, MT, filtered, custom', () => {
  const sections = presetSections();
  expect(sections.map(s => s.id)).toEqual(['on-device', 'free', 'paid', 'mt', 'filtered', 'custom']);
  const ids = Object.fromEntries(sections.map(s => [s.id, s.presets.map(p => p.id)]));
  expect(ids['on-device']).toEqual(['on-device']);
  expect(ids.free).toEqual(['cloudflare', 'groq', 'microsoft']);
  expect(ids.filtered).toEqual(expect.arrayContaining(['zhipu', 'niutrans', 'deepseek', 'qwen']));
  expect(ids.custom).toEqual(['custom']);
  // Every preset appears exactly once.
  expect(sections.flatMap(s => s.presets).length).toBe(PRESETS.length);
  // Filtered providers never appear before an unfiltered one.
  expect(sectionOf(preset('zhipu'))).toBe('filtered');
});

test('keys are required except on this phone and custom endpoints', () => {
  expect(keyRequired(preset('on-device'))).toBe(false);
  expect(keyRequired(preset('custom'))).toBe(false);
  expect(keyRequired(preset('groq'))).toBe(true);
});

test('defaultConfig picks the recommended model', () => {
  expect(defaultConfig(preset('groq'), 'g-1')).toEqual({ id: 'g-1', presetId: 'groq', model: 'openai/gpt-oss-120b' });
  expect(defaultConfig(preset('custom'), 'c-1').model).toBe('');
});

test('customHost names the host only for custom or changed addresses', () => {
  expect(customHost(preset('groq'), { id: 'g', presetId: 'groq', model: 'm' })).toBe('');
  expect(customHost(preset('groq'), { id: 'g', presetId: 'groq', model: 'm', baseUrl: 'https://Proxy.Example.com/v1' })).toBe(
    'proxy.example.com',
  );
  expect(customHost(preset('custom'), { id: 'c', presetId: 'custom', model: 'm', baseUrl: 'https://llm.example.org' })).toBe(
    'llm.example.org',
  );
  expect(customHost(preset('custom'), { id: 'c', presetId: 'custom', model: 'm', baseUrl: 'http://x' })).toBe('');
  expect(customHost(preset('on-device'), { id: 'o', presetId: 'on-device', model: 'default', baseUrl: 'https://x.com' })).toBe('');
});

test('header lines: key-carrying and malformed headers are refused by line', () => {
  const { headers, badLines } = parseHeaderLines(
    'X-Proxy-Tag: reader\n\nAuthorization: Bearer x\nno colon\nCookie: a=b\nX-Good:  ok  \nBad Name: v\nX-Uni: 中',
  );
  expect(headers).toEqual({ 'X-Proxy-Tag': 'reader', 'X-Good': 'ok' });
  expect(badLines).toEqual([3, 4, 5, 7, 8]);
  expect(formatHeaderLines(headers)).toBe('X-Proxy-Tag: reader\nX-Good: ok');
});

test('advice maps error kinds and on-device codes; details are redacted', () => {
  expect(adviceFor(new TranslationError('auth', { status: 401 })).key).toBe('translation_advice_auth');
  expect(adviceFor(new TranslationError('auth', { providerMessage: 'No API key' }))).toEqual({ key: 'translation_advice_no_key' });
  expect(adviceFor(new TranslationError('payment')).key).toBe('translation_advice_payment');
  expect(adviceFor(new TranslationError('rate_limit')).key).toBe('translation_advice_rate_limit');
  expect(adviceFor(new TranslationError('timeout')).key).toBe('translation_advice_network');
  expect(adviceFor(new TranslationError('not_found', { code: 'on_device_not_installed' }))).toEqual({
    key: 'translation_advice_on_device_not_installed',
  });
  expect(adviceFor(new Error(FAKE_KEY))).toEqual({ key: 'translation_advice_unknown' });
  const leaky = new TranslationError('bad_request', { providerMessage: `bad key ${FAKE_KEY} and Authorization: Bearer abc` });
  const a = adviceFor(leaky, [FAKE_KEY]);
  expect(a.key).toBe('translation_advice_bad_request');
  expect(a.detail).not.toContain(FAKE_KEY);
  expect(a.detail).not.toContain('abc');
});

function fakeFetch(handler: (url: string, init: RequestInit) => { status: number; body: unknown }) {
  const calls: { url: string; init: RequestInit }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const { status, body } = handler(url, init);
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof fetch;
  return { f, calls };
}

const okReply = {
  choices: [{ index: 0, message: { role: 'assistant', content: '<seg id="1">瑪拉走到那座古老的石橋時，雨已經停了。她在那裡等了一個小時，數著對岸的燈籠，直到她的哥哥終於來了。</seg>\n<end/>' }, finish_reason: 'stop' }],
  usage: { prompt_tokens: 10, completion_tokens: 5 },
  model: 'openai/gpt-oss-120b',
};

test('connection test uses the typed key when given, else the saved one', async () => {
  const { f, calls } = fakeFetch(() => ({ status: 200, body: okReply }));
  const readSavedKey = jest.fn(async () => 'saved-fake-key-000000000');
  const config = defaultConfig(preset('groq'), 'g-1');
  await runConnectionTest({
    config,
    target: 'zh-Hans',
    signal: new AbortController().signal,
    typedKey: `  ${FAKE_KEY}  `,
    readSavedKey,
    deps: { fetch: f },
  });
  expect(readSavedKey).not.toHaveBeenCalled();
  expect((calls[0].init.headers as Record<string, string>).Authorization).toBe(`Bearer ${FAKE_KEY}`);
  expect(calls[0].url).toBe('https://api.groq.com/openai/v1/chat/completions');
  await runConnectionTest({ config, target: 'zh-Hans', signal: new AbortController().signal, readSavedKey, deps: { fetch: f } });
  expect(readSavedKey).toHaveBeenCalledTimes(1);
  expect((calls[1].init.headers as Record<string, string>).Authorization).toBe('Bearer saved-fake-key-000000000');
});

test('connection test: a 401 becomes auth advice without the key', async () => {
  const { f } = fakeFetch(() => ({ status: 401, body: { error: { message: `Invalid API Key ${FAKE_KEY}` } } }));
  const err = await runConnectionTest({
    config: defaultConfig(preset('groq'), 'g-1'),
    target: 'zh-Hans',
    signal: new AbortController().signal,
    typedKey: FAKE_KEY,
    readSavedKey: async () => '',
    deps: { fetch: f },
  }).catch(e => e);
  expect(err).toBeInstanceOf(TranslationError);
  const advice = adviceFor(err, [FAKE_KEY]);
  expect(advice.key).toBe('translation_advice_auth');
  expect(JSON.stringify(advice)).not.toContain(FAKE_KEY);
});

test('connection test refuses an invalid typed key before any request', async () => {
  const { f, calls } = fakeFetch(() => ({ status: 200, body: okReply }));
  await expect(
    runConnectionTest({
      config: defaultConfig(preset('groq'), 'g-1'),
      target: 'zh-Hans',
      signal: new AbortController().signal,
      typedKey: 'bad​key',
      readSavedKey: async () => '',
      deps: { fetch: f },
    }),
  ).rejects.toBeInstanceOf(TranslationError);
  expect(calls).toHaveLength(0);
});
