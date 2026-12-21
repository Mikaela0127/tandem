import { TEST_SAMPLE } from '../../main/translation/prompt';
import {
  createNiuTransAdapter,
  NIUTRANS_DEFAULT_SIGNALS,
  NIUTRANS_MAX_REQUEST_BYTES,
  splitLongLine,
} from '../../main/translation/providers/niutrans';
import { PRESETS } from '../../main/translation/providers/presets';
import {
  AdapterDeps,
  BatchRequest,
  Preset,
  ProviderConfig,
  Segment,
  TranslationError,
} from '../../main/translation/providers/types';

const KEY = '0f1e2d3c4b5a69788796a5b4c3d2e1f0';
const ENDPOINT = 'https://api.niutrans.com/NiuTransServer/translation';

const shipped = (): Preset => {
  const p = PRESETS.find(x => x.id === 'niutrans');
  if (!p) throw new Error('niutrans preset missing');
  return p;
};

const config = (over: Partial<ProviderConfig> = {}): ProviderConfig => ({
  id: 'c1',
  presetId: 'niutrans',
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

function setup(
  replies: Reply[] | ((url: string, init: RequestInit) => Reply),
  opts: { key?: string; preset?: Preset; config?: ProviderConfig } = {},
) {
  const fetch = mockFetch(replies);
  const getKey = jest.fn(async () => opts.key ?? KEY);
  const deps: AdapterDeps = { fetch: fetch as unknown as typeof globalThis.fetch, getKey, now: () => 1000 };
  const adapter = createNiuTransAdapter(opts.preset ?? shipped(), opts.config ?? config(), deps);
  return { adapter, fetch, getKey };
}

const seg = (index: number, text: string): Segment => ({ index, text, hash: `h${index}` });

const request = (segments: Segment[], over: Partial<BatchRequest> = {}): BatchRequest => ({
  segments,
  target: 'zh-Hans',
  work: { title: '', fandoms: [], relationships: [], characters: [] },
  terms: [],
  previous: [],
  signal: new AbortController().signal,
  ...over,
});

const ok = (tgt: string, from = 'en', to = 'zh'): Reply => ({ body: JSON.stringify({ from, to, tgt_text: tgt }) });
const fail = (code: string, msg: string, status = 200): Reply => ({
  status,
  body: JSON.stringify({ error_code: code, error_msg: msg, from: 'en', to: 'zh', src_text: 'x' }),
});
const sentBody = (fetch: jest.Mock, call = 0) => JSON.parse(fetch.mock.calls[call][1].body as string);

async function rejection(p: Promise<unknown>): Promise<TranslationError> {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(TranslationError);
    return e as TranslationError;
  }
  throw new Error('expected a rejection');
}

describe('NiuTrans request', () => {
  it('POSTs JSON {from, to, apikey, src_text} to the documented endpoint with the caller signal', async () => {
    const { adapter, fetch } = setup([ok('她没有回头看。')]);
    const ctrl = new AbortController();
    await adapter.translateBatch(request([seg(4, 'She did not look back.')], { signal: ctrl.signal }));
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe(ENDPOINT);
    expect(init.method).toBe('POST');
    expect(init.signal).toBe(ctrl.signal);
    expect(init.headers).toEqual({ 'Content-Type': 'application/json', 'X-Tandem-Guard': '1' });
    expect(sentBody(fetch)).toEqual({ from: 'en', to: 'zh', apikey: KEY, src_text: 'She did not look back.' });
  });

  it('sends the key only in the body: no auth header, not in the URL', async () => {
    const { adapter, fetch } = setup([ok('她没有回头看。')]);
    await adapter.translateBatch(request([seg(0, 'She did not look back.')]));
    const [url, init] = fetch.mock.calls[0];
    expect(url).not.toContain(KEY);
    expect(JSON.stringify(init.headers)).not.toContain(KEY);
  });

  it('reads the key per request and trims it', async () => {
    const { adapter, fetch, getKey } = setup([ok('她没有回头看。'), ok('她没有回头看。')], { key: `  ${KEY}\n` });
    await adapter.translateBatch(request([seg(0, 'She did not look back.')]));
    await adapter.translateBatch(request([seg(0, 'She did not look back.')]));
    expect(getKey).toHaveBeenCalledTimes(2);
    expect(sentBody(fetch, 1).apikey).toBe(KEY);
  });

  it('uses cht for Traditional Chinese', async () => {
    const { adapter, fetch } = setup([ok('她沒有回頭看。', 'en', 'cht')]);
    const r = await adapter.translateBatch(request([seg(0, 'She did not look back.')], { target: 'zh-Hant' }));
    expect(sentBody(fetch).to).toBe('cht');
    expect(r.translations.get(0)).toBe('她沒有回頭看。');
  });

  it('falls back to its own target codes when the preset has none', async () => {
    const p = { ...shipped(), targetCodes: undefined };
    const { adapter, fetch } = setup([ok('她沒有回頭看。')], { preset: p });
    await adapter.translateBatch(request([seg(0, 'She did not look back.')], { target: 'zh-Hant' }));
    expect(sentBody(fetch).to).toBe('cht');
  });

  it('sends plain text: markers stripped, entities decoded', async () => {
    const { adapter, fetch } = setup([ok('她<i>没有</i>回头看 & 离开。')]);
    const r = await adapter.translateBatch(request([seg(0, 'She <i1>did not</i1> look back &amp; left &lt;now&gt;.')]));
    expect(sentBody(fetch).src_text).toBe('She did not look back & left <now>.');
    // The reply is plain text: '<' '>' '&' come back escaped, never as markup.
    expect(r.translations.get(0)).toBe('她&lt;i&gt;没有&lt;/i&gt;回头看 &amp; 离开。');
  });

  it('accepts an overridden base URL that already names the path', async () => {
    const { adapter, fetch } = setup([ok('她没有回头看。')], { config: config({ baseUrl: `${ENDPOINT}/` }) });
    await adapter.translateBatch(request([seg(0, 'She did not look back.')]));
    expect(fetch.mock.calls[0][0]).toBe(ENDPOINT);
  });

  it('refuses a non-https base URL before reading the key', async () => {
    const { adapter, fetch, getKey } = setup([], { config: config({ baseUrl: 'http://api.niutrans.com' }) });
    const e = await rejection(adapter.translateBatch(request([seg(0, 'She did not look back.')])));
    expect(e.kind).toBe('bad_request');
    expect(getKey).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('sends nothing for segments without text', async () => {
    const { adapter, fetch, getKey } = setup([]);
    const r = await adapter.translateBatch(request([seg(0, ' \n '), seg(1, '<i1></i1>')]));
    expect(r).toEqual({ translations: new Map(), finish: 'complete', model: 'default', usage: { billedChars: 0 } });
    expect(fetch).not.toHaveBeenCalled();
    expect(getKey).not.toHaveBeenCalled();
  });

  it('a missing key is an auth error and nothing is sent', async () => {
    const { adapter, fetch } = setup([], { key: '   ' });
    const e = await rejection(adapter.translateBatch(request([seg(0, 'She did not look back.')])));
    expect(e.kind).toBe('auth');
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('NiuTrans reply mapping', () => {
  it('maps several segments by line, keeping line breaks and empty lines inside a segment', async () => {
    const { adapter, fetch } = setup([ok('他笑了。\n“你来了。”\n“我来了。”\n门关上了。')]);
    const r = await adapter.translateBatch(
      request([seg(3, 'He smiled.'), seg(7, '"You came."\n\n"I came."'), seg(9, 'The door closed.')]),
    );
    expect(sentBody(fetch).src_text).toBe('He smiled.\n"You came."\n"I came."\nThe door closed.');
    expect(r.finish).toBe('complete');
    expect([...r.translations.entries()]).toEqual([
      [3, '他笑了。'],
      [7, '“你来了。”\n\n“我来了。”'],
      [9, '门关上了。'],
    ]);
  });

  it('skips segments with no text but still maps the others', async () => {
    const { adapter, fetch } = setup([ok('他笑了。\n门关上了。')]);
    const r = await adapter.translateBatch(request([seg(1, 'He smiled.'), seg(2, '  '), seg(3, 'The door closed.')]));
    expect(sentBody(fetch).src_text).toBe('He smiled.\nThe door closed.');
    expect([...r.translations.keys()]).toEqual([1, 3]);
  });

  it('tolerates one trailing newline and CRLF', async () => {
    const { adapter } = setup([ok('他笑了。\r\n门关上了。\n')]);
    const r = await adapter.translateBatch(request([seg(1, 'He smiled.'), seg(2, 'The door closed.')]));
    expect(r.translations.get(1)).toBe('他笑了。');
    expect(r.translations.get(2)).toBe('门关上了。');
  });

  it('never assigns by guesswork when line counts differ for several segments', async () => {
    const { adapter } = setup([ok('他笑了，门关上了。')]);
    const r = await adapter.translateBatch(request([seg(1, 'He smiled.'), seg(2, 'The door closed.')]));
    expect(r.finish).toBe('complete');
    expect(r.translations.size).toBe(0);
    expect(r.usage).toEqual({ billedChars: 'He smiled.'.length + 'The door closed.'.length });
  });

  it('keeps a single segment whose lines were merged', async () => {
    const { adapter } = setup([ok('“你来了。”“我来了。”')]);
    const r = await adapter.translateBatch(request([seg(5, '"You came."\n"I came."')]));
    expect(r.translations.get(5)).toBe('“你来了。”“我来了。”');
  });

  it('rejects translations that fail the 6.2 checks (echo, no Han, wrong length)', async () => {
    const { adapter } = setup([ok('She did not look back at all.\nShe did not look back.\n好')]);
    const r = await adapter.translateBatch(
      request([seg(1, 'She did not look back at all.'), seg(2, 'She did not look back.'), seg(3, 'The long and winding road went on and on for miles and miles.')]),
    );
    expect(r.translations.size).toBe(0);
  });

  it('reports source characters as billed', async () => {
    const { adapter } = setup([ok('他笑了。\n“你来了。”')]);
    const r = await adapter.translateBatch(request([seg(1, 'He <b1>smiled</b1>.'), seg(2, '&quot;You came.&quot;')]));
    expect(r.usage).toEqual({ billedChars: 'He smiled.'.length + '"You came."'.length });
  });

  it('a reply without tgt_text is bad_output', async () => {
    const { adapter } = setup([{ body: JSON.stringify({ from: 'en', to: 'zh' }) }]);
    expect((await rejection(adapter.translateBatch(request([seg(0, 'Hello there, friend.')])))).kind).toBe('bad_output');
  });

  it('a body that is not JSON is bad_output', async () => {
    const { adapter } = setup([{ body: '<html>gateway</html>' }]);
    expect((await rejection(adapter.translateBatch(request([seg(0, 'Hello there, friend.')])))).kind).toBe('bad_output');
  });

  it('model is the configured one', () => {
    const { adapter } = setup([]);
    expect(adapter.kind).toBe('niutrans');
    expect(adapter.model).toBe('default');
    expect(adapter.listModels).toBeUndefined();
  });
});

describe('NiuTrans errors', () => {
  const one = () => request([seg(0, 'She did not look back.')]);

  it.each([
    ['13001', 'quota'],
    ['13002', 'auth'],
    ['10001', 'rate_limit'],
    ['10000', 'bad_request'],
    ['10003', 'bad_request'],
    ['13007', 'bad_request'],
    ['13008', 'timeout'],
    ['14001', 'overloaded'],
    ['000000', 'bad_request'],
    ['99999', 'bad_request'],
  ])('error_code %s in a 200 body is %s', async (code, kind) => {
    const { adapter } = setup([fail(code, 'message')]);
    const e = await rejection(adapter.translateBatch(one()));
    expect(e.kind).toBe(kind);
    expect(e.code).toBe(code);
    expect(e.providerMessage).toBe(`${code}: message`);
  });

  it('the same codes work with an empty preset errors list (adapter defaults)', async () => {
    const { adapter } = setup([fail('13001', '字符流量不足或者没有访问权限')], { preset: { ...shipped(), errors: [] } });
    expect((await rejection(adapter.translateBatch(one()))).kind).toBe('quota');
  });

  it('preset signals are checked before the defaults', async () => {
    const p = { ...shipped(), errors: [{ kind: 'payment' as const, code: '13001' }] };
    const { adapter } = setup([fail('13001', 'x')], { preset: p });
    expect((await rejection(adapter.translateBatch(one()))).kind).toBe('payment');
  });

  it('content filtering comes back as a filtered result, not an error', async () => {
    const { adapter } = setup([fail('13003', '内容过滤异常')]);
    const r = await adapter.translateBatch(one());
    expect(r.finish).toBe('filtered');
    expect(r.translations.size).toBe(0);
    expect(r.reason).toBe('13003: 内容过滤异常');
  });

  it('content filtering in a non-2xx reply is also a filtered result', async () => {
    const { adapter } = setup([fail('13003', 'content filter', 400)]);
    const r = await adapter.translateBatch(one());
    expect(r.finish).toBe('filtered');
  });

  it('non-2xx replies map through the codes, then the status', async () => {
    const a = setup([fail('13002', 'apikey empty', 401)]);
    expect((await rejection(a.adapter.translateBatch(one()))).kind).toBe('auth');
    const b = setup([{ status: 502, body: 'Bad Gateway' }]);
    expect((await rejection(b.adapter.translateBatch(one()))).kind).toBe('overloaded');
    const c = setup([{ status: 429, body: '', headers: { 'Retry-After': '3' } }]);
    const e = await rejection(c.adapter.translateBatch(one()));
    expect(e.kind).toBe('rate_limit');
    expect(e.retryAfterMs).toBe(3000);
  });

  it('never puts the key in an error message', async () => {
    const { adapter } = setup([
      { body: JSON.stringify({ error_code: '13001', error_msg: `no access for apikey=${KEY}`, src_text: 'x' }) },
    ]);
    const e = await rejection(adapter.translateBatch(one()));
    expect(e.providerMessage).not.toContain(KEY);
    expect(JSON.stringify(e)).not.toContain(KEY);
  });

  it('a thrown fetch is a network error, redacted', async () => {
    const fetch = jest.fn(async () => {
      throw new TypeError(`Network request failed for ${KEY}`);
    });
    const adapter = createNiuTransAdapter(shipped(), config(), { fetch: fetch as unknown as typeof globalThis.fetch, getKey: async () => KEY });
    const e = await rejection(adapter.translateBatch(one()));
    expect(e.kind).toBe('network');
    expect(e.providerMessage).not.toContain(KEY);
  });

  it('an abort by the caller is aborted', async () => {
    const ctrl = new AbortController();
    const fetch = jest.fn(async () => {
      ctrl.abort();
      const err = new Error('Aborted');
      err.name = 'AbortError';
      throw err;
    });
    const adapter = createNiuTransAdapter(shipped(), config(), { fetch: fetch as unknown as typeof globalThis.fetch, getKey: async () => KEY });
    const e = await rejection(adapter.translateBatch(request([seg(0, 'She did not look back.')], { signal: ctrl.signal })));
    expect(e.kind).toBe('aborted');
  });

  it('documents a default for every code on the NiuTrans error page', () => {
    const codes = NIUTRANS_DEFAULT_SIGNALS.map(s => s.code);
    for (const c of ['10000', '10001', '10003', '10005', '13001', '13002', '13003', '13005', '13007', '13008', '14001', '14002', '14003', '14004', '000000', '000001']) {
      expect(codes).toContain(c);
    }
    expect(NIUTRANS_DEFAULT_SIGNALS.every(s => s.status === undefined)).toBe(true);
  });
});

describe('NiuTrans request size (documented limit 5,000, error 10003)', () => {
  const bytes = (s: string) => Buffer.byteLength(s, 'utf8');
  // Echo-style mock: translates every line to a Chinese line of a fixed shape, so the
  // reply always has as many lines as the request.
  const perLine = (_url: string, init: RequestInit): Reply => {
    const src = JSON.parse(init.body as string).src_text as string;
    return ok(src.split('\n').map(l => '译'.repeat(Math.ceil(l.length / 3))).join('\n'));
  };

  it('never sends a request over the cap, even for one very long paragraph', async () => {
    const long = Array.from({ length: 300 }, (_v, i) => `Sentence number ${i} is here.`).join(' ');
    expect(long.length).toBeGreaterThan(5000);
    const { adapter, fetch } = setup(perLine);
    const r = await adapter.translateBatch(request([seg(0, long)]));
    expect(fetch.mock.calls.length).toBeGreaterThan(1);
    for (let i = 0; i < fetch.mock.calls.length; i++) {
      expect(bytes(sentBody(fetch, i).src_text)).toBeLessThanOrEqual(NIUTRANS_MAX_REQUEST_BYTES);
    }
    // Every piece of the paragraph was sent once, in order.
    const sentText = fetch.mock.calls.map((_c, i) => sentBody(fetch, i).src_text.split('\n').join(' ')).join(' ');
    expect(sentText).toBe(long);
    // The pieces come back joined into one translation for the one segment.
    expect(r.finish).toBe('complete');
    expect(r.translations.has(0)).toBe(true);
    const sentChars = fetch.mock.calls.reduce(
      (n, _c, i) => n + (sentBody(fetch, i).src_text as string).split('\n').reduce((m, l) => m + l.length, 0),
      0,
    );
    expect(r.usage?.billedChars).toBe(sentChars);
  });

  it('reads the key for every request', async () => {
    const long = 'word '.repeat(1200).trim();
    const { adapter, fetch, getKey } = setup(perLine);
    await adapter.translateBatch(request([seg(0, long)]));
    expect(getKey).toHaveBeenCalledTimes(fetch.mock.calls.length);
  });

  it('splits a batch whose segments together pass the cap and maps each back', async () => {
    const a = 'A'.repeat(10) + ' ' + 'alpha beta gamma. '.repeat(150).trim();
    const b = 'Bravo delta echo. '.repeat(150).trim();
    expect(bytes(a) + bytes(b)).toBeGreaterThan(NIUTRANS_MAX_REQUEST_BYTES);
    const { adapter, fetch } = setup(perLine);
    const r = await adapter.translateBatch(request([seg(1, a), seg(2, b)]));
    expect(fetch.mock.calls.length).toBe(2);
    expect(sentBody(fetch, 0).src_text).toBe(a);
    expect(sentBody(fetch, 1).src_text).toBe(b);
    expect([...r.translations.keys()]).toEqual([1, 2]);
  });

  it('splitLongLine: sentence ends first, then words, then code points', () => {
    expect(splitLongLine('Short line.', 100)).toEqual(['Short line.']);
    expect(splitLongLine('One two. Three four! Five six?', 12)).toEqual(['One two.', 'Three four!', 'Five six?']);
    expect(splitLongLine('aaaa bbbb cccc dddd', 10)).toEqual(['aaaa bbbb', 'cccc dddd']);
    expect(splitLongLine('x'.repeat(25), 10)).toEqual(['x'.repeat(10), 'x'.repeat(10), 'x'.repeat(5)]);
    // Multi-byte characters count as their UTF-8 size.
    for (const piece of splitLongLine('“Yes.” '.repeat(50).trim(), 40)) expect(bytes(piece)).toBeLessThanOrEqual(40);
    const text = 'He said “no.” She left! Then, after a while, the rain stopped… and he waited.';
    expect(splitLongLine(text, 30).join(' ')).toBe(text);
  });
});

describe('NiuTrans content filtering in a batch (13003 names no line)', () => {
  it('a multi-segment batch leaves the segments out so the caller retries them smaller', async () => {
    const { adapter } = setup([fail('13003', '内容过滤异常')]);
    const r = await adapter.translateBatch(request([seg(1, 'He smiled.'), seg(2, 'The door closed.'), seg(3, 'It rained.')]));
    expect(r.finish).toBe('complete');
    expect(r.translations.size).toBe(0);
  });

  it('only the request that was filtered loses its segments', async () => {
    const a = 'Alpha beta gamma delta. '.repeat(120).trim();
    const b = 'Bravo charlie delta echo. '.repeat(120).trim();
    const { adapter, fetch } = setup([ok('他笑了，然后离开了这个地方。'.repeat(30)), fail('13003', '内容过滤异常')]);
    const r = await adapter.translateBatch(request([seg(1, a), seg(2, b)]));
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(r.finish).toBe('complete');
    expect([...r.translations.keys()]).toEqual([1]);
  });

  it('a one-segment batch is reported as filtered', async () => {
    const { adapter } = setup([fail('13003', '内容过滤异常')]);
    const r = await adapter.translateBatch(request([seg(1, 'He smiled.')]));
    expect(r.finish).toBe('filtered');
    expect(r.reason).toBe('13003: 内容过滤异常');
  });

  it('the shipped preset keeps batches small (one flagged paragraph must not cost many)', () => {
    expect(shipped().limits.batchSegments).toBeLessThanOrEqual(10);
  });
});

describe('NiuTrans test()', () => {
  it('13001 in the setup check is a key/permission problem, not "allowance used up"', async () => {
    const { adapter } = setup([fail('13001', '字符流量不足或者没有访问权限')]);
    const e = await rejection(adapter.test('zh-Hans', new AbortController().signal));
    expect(e.kind).toBe('auth');
    expect(e.code).toBe('13001');
    expect(e.providerMessage).toBe('13001: 字符流量不足或者没有访问权限');
  });

  it('13001 during translation stays quota', async () => {
    const { adapter } = setup([fail('13001', '字符流量不足或者没有访问权限')]);
    expect((await rejection(adapter.translateBatch(request([seg(0, 'She did not look back.')])))).kind).toBe('quota');
  });

  it('the setup notice names both causes of 13001', () => {
    expect(shipped().notices.some(n => /13001/.test(n) && /switched on|not switched on|turned on/i.test(n) && /used up/i.test(n))).toBe(true);
  });


  it('translates TEST_SAMPLE and reports time and usage', async () => {
    let t = 1000;
    const fetch = mockFetch([ok('玛拉走到那座古老的石桥时，雨已经停了。她在那里等了一个小时，数着对岸的灯笼，直到她的哥哥终于来了。')]);
    const adapter = createNiuTransAdapter(shipped(), config(), {
      fetch: fetch as unknown as typeof globalThis.fetch,
      getKey: async () => KEY,
      now: () => (t += 250),
    });
    const r = await adapter.test('zh-Hans', new AbortController().signal);
    expect(sentBody(fetch).src_text).toBe(TEST_SAMPLE);
    expect(r.sample).toContain('石桥');
    expect(r.ms).toBe(250);
    expect(r.usage).toEqual({ billedChars: TEST_SAMPLE.length });
  });

  it('a filtered test is a content_filter error', async () => {
    const { adapter } = setup([fail('13003', '内容过滤异常')]);
    expect((await rejection(adapter.test('zh-Hans', new AbortController().signal))).kind).toBe('content_filter');
  });

  it('an unusable test reply is bad_output', async () => {
    const { adapter } = setup([ok(TEST_SAMPLE)]);
    expect((await rejection(adapter.test('zh-Hans', new AbortController().signal))).kind).toBe('bad_output');
  });
});
