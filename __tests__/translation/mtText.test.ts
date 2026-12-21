import {
  collectMtTranslations,
  mtHeaders,
  mtHtmlToSegment,
  mtPost,
  mtTargetCode,
  readMtKey,
  segmentPlainText,
  segmentToMtHtml,
} from '../../main/translation/providers/mtText';
import { AdapterDeps, Preset, Segment, TranslationError } from '../../main/translation/providers/types';

const preset = (over: Partial<Preset> = {}): Preset => ({
  id: 'mt',
  name: 'MT',
  group: 'mt',
  kind: 'deepl',
  baseUrl: 'https://api.example.com',
  auth: { header: 'Authorization', prefix: '' },
  keyUrl: null,
  docsUrl: 'https://example.com',
  limits: { concurrency: 2, rpm: 60, batchSegments: 50, batchChars: 30000 },
  models: [{ id: 'default', reasoning: 'off' }],
  filtersExplicit: false,
  errors: [],
  notices: [],
  recommendOrder: 1,
  ...over,
});

const seg = (index: number, text: string): Segment => ({ index, text, hash: `h${index}` });

describe('segmentToMtHtml', () => {
  test('strips markers, keeps escaped text escaped, turns line breaks into <br>', () => {
    expect(segmentToMtHtml('She <i1>did not</i1> look <b2>back</b2>.')).toBe('She did not look back.');
    expect(segmentToMtHtml('Tom &amp; Jerry: 1 &lt; 2 &gt; 0')).toBe('Tom &amp; Jerry: 1 &lt; 2 &gt; 0');
    expect(segmentToMtHtml('Line one\nLine two\r\nLine three')).toBe('Line one<br>Line two<br>Line three');
  });

  test('nested and multi-letter markers are stripped too', () => {
    expect(segmentToMtHtml('<em1>a <strong2>b</strong2></em1> c')).toBe('a b c');
  });

  test('escapes anything that is not valid escaped text, so the HTML is well-formed', () => {
    expect(segmentToMtHtml('A & B')).toBe('A &amp; B');
    expect(segmentToMtHtml('&quot;hi&quot;')).toBe('&amp;quot;hi&amp;quot;');
    expect(segmentToMtHtml('a < b > c')).toBe('a &lt; b &gt; c');
    expect(segmentToMtHtml('<script>x</script>')).toBe('&lt;script&gt;x&lt;/script&gt;');
  });

  test('empty input', () => {
    expect(segmentToMtHtml('')).toBe('');
  });
});

describe('mtHtmlToSegment', () => {
  test('<br> variants become line breaks', () => {
    expect(mtHtmlToSegment('一<br>二<br/>三<br />四<BR>五')).toBe('一\n二\n三\n四\n五');
    expect(mtHtmlToSegment('一 <br> 二')).toBe('一\n二');
  });

  test('protected spans are unwrapped and other tags dropped, text kept', () => {
    expect(mtHtmlToSegment('<span translate="no">Harry</span>看着<span class="notranslate">Draco</span>。')).toBe(
      'Harry看着Draco。',
    );
    expect(mtHtmlToSegment('她<em>没有</em>回头<b>。</b>')).toBe('她没有回头。');
    expect(mtHtmlToSegment('<p>段落</p><!-- note -->')).toBe('段落');
  });

  test('entities are decoded, then & < > re-escaped to the segment format', () => {
    expect(mtHtmlToSegment('汤姆 &amp; 杰瑞：1 &lt; 2')).toBe('汤姆 &amp; 杰瑞：1 &lt; 2');
    expect(mtHtmlToSegment('&quot;你好&quot; &#39;嗨&#39; &#x4F60;')).toBe('"你好" \'嗨\' 你');
    expect(mtHtmlToSegment('他说&hellip;&nbsp;好')).toBe('他说… 好');
  });

  test('escaped markup never turns into a marker or a tag', () => {
    expect(mtHtmlToSegment('&lt;i1&gt;不&lt;/i1&gt;')).toBe('&lt;i1&gt;不&lt;/i1&gt;');
    expect(mtHtmlToSegment('&lt;br&gt;')).toBe('&lt;br&gt;');
  });

  test('a bare & or < that is not a tag stays as escaped text', () => {
    expect(mtHtmlToSegment('A & B')).toBe('A &amp; B');
    expect(mtHtmlToSegment('1 < 2')).toBe('1 &lt; 2');
    expect(mtHtmlToSegment('&unknown; x')).toBe('&amp;unknown; x');
  });

  test('entities are decoded once, never twice; invalid code points stay literal (escaped)', () => {
    expect(mtHtmlToSegment('&amp;lt;i1&amp;gt;')).toBe('&amp;lt;i1&amp;gt;');
    expect(mtHtmlToSegment('a &#0; b &#xD800; c')).toBe('a &amp;#0; b &amp;#xD800; c');
    expect(mtHtmlToSegment('&#60;br&#62;')).toBe('&lt;br&gt;');
  });

  test('a literal no-break space collapses like a space', () => {
    expect(mtHtmlToSegment('a\u00a0\u00a0b')).toBe('a b');
  });

  test('literal newlines are HTML whitespace; spaces collapse; result trimmed', () => {
    expect(mtHtmlToSegment('  第一\n行  ')).toBe('第一 行');
    expect(mtHtmlToSegment('a    b\t\tc')).toBe('a b c');
  });

  test('round trip of the segment format without markers', () => {
    const src = 'Tom &amp; Jerry\n1 &lt; 2 &gt; 0';
    expect(mtHtmlToSegment(segmentToMtHtml(src))).toBe(src);
  });
});

describe('segmentPlainText', () => {
  test('strips markers, decodes entities, keeps line breaks', () => {
    expect(segmentPlainText('She <i1>did</i1> &amp; &lt;did&gt;\nnot')).toBe('She did & <did>\nnot');
  });
});

describe('collectMtTranslations', () => {
  const sentence = 'She did not look back at the house.';
  test('maps by position to segment indexes and converts to the segment format', () => {
    const segments = [seg(7, sentence), seg(3, 'Tom &amp; Jerry ran down the hill.')];
    const out = collectMtTranslations(segments, ['她没有回头看那栋房子。', '汤姆 &amp; 杰瑞跑下了山。'], 'zh-Hans');
    expect([...out.entries()]).toEqual([
      [7, '她没有回头看那栋房子。'],
      [3, '汤姆 &amp; 杰瑞跑下了山。'],
    ]);
  });

  test('leaves out invalid translations: empty, echoed, no Han, not a string', () => {
    const segments = [seg(0, sentence), seg(1, sentence), seg(2, sentence), seg(3, sentence), seg(4, sentence)];
    const out = collectMtTranslations(segments, ['', sentence, 'Elle ne se retourna pas.', null, '她没有回头。'], 'zh-Hant');
    expect([...out.keys()]).toEqual([4]);
  });

  test('a tag batch keeps short translations and tags kept in English (design 11.1)', () => {
    const segments = [seg(0, '原神 | Genshin Impact (Video Game)'), seg(1, 'Fate/Grand Order'), seg(2, 'Fluff')];
    const texts = ['原神', 'Fate/Grand Order', ''];
    expect(collectMtTranslations(segments, texts, 'zh-Hans').size).toBe(0);
    expect([...collectMtTranslations(segments, texts, 'zh-Hans', 'tags').entries()]).toEqual([
      [0, '原神'],
      [1, 'Fate/Grand Order'],
    ]);
  });

  test('a different number of results cannot be mapped by position', () => {
    const longer = (() => {
      try {
        collectMtTranslations([seg(0, sentence)], ['一', '二'], 'zh-Hans');
      } catch (e) {
        return e;
      }
      return undefined;
    })();
    expect(longer).toBeInstanceOf(TranslationError);
    expect((longer as TranslationError).kind).toBe('bad_output');

    // A short reply must fail too, not be mapped by position onto the first segments.
    const shorter = (() => {
      try {
        collectMtTranslations([seg(0, sentence), seg(1, sentence)], ['她没有回头。'], 'zh-Hans');
      } catch (e) {
        return e;
      }
      return undefined;
    })();
    expect(shorter).toBeInstanceOf(TranslationError);
    expect((shorter as TranslationError).kind).toBe('bad_output');
  });
});

describe('mtTargetCode', () => {
  const defaults = { 'zh-Hans': 'ZH-HANS', 'zh-Hant': 'ZH-HANT' } as const;
  test('preset codes win over the defaults', () => {
    expect(mtTargetCode(preset(), 'zh-Hant', defaults)).toBe('ZH-HANT');
    expect(mtTargetCode(preset({ targetCodes: { 'zh-Hant': 'zh-TW' } }), 'zh-Hant', defaults)).toBe('zh-TW');
  });
  test('a malformed code is refused', () => {
    expect(() => mtTargetCode(preset({ targetCodes: { 'zh-Hans': 'zh&x=1' } }), 'zh-Hans', defaults)).toThrow(
      TranslationError,
    );
  });
});

describe('readMtKey', () => {
  const deps = (getKey: () => Promise<string>): AdapterDeps => ({ fetch: jest.fn() as any, getKey });
  test('trims the key', async () => {
    await expect(readMtKey(deps(async () => '  abc:fx \n'))).resolves.toBe('abc:fx');
  });
  test('an empty key or a keychain failure is an auth error without the cause', async () => {
    await expect(readMtKey(deps(async () => '  '))).rejects.toMatchObject({ kind: 'auth' });
    const err = await readMtKey(
      deps(async () => {
        throw new Error('keychain says secret-123');
      }),
    ).catch(e => e);
    expect(err).toBeInstanceOf(TranslationError);
    expect(err.kind).toBe('auth');
    expect(String(err.providerMessage)).not.toContain('secret-123');
  });
});

describe('mtHeaders', () => {
  test('own headers replace extra headers of any case; key headers in extras are dropped', () => {
    const h = mtHeaders(
      preset({ extraHeaders: { 'content-type': 'text/plain', 'X-Preset': '1' } }),
      { Authorization: 'stolen', 'X-Reader': '2' },
      { 'Content-Type': 'application/json', Authorization: 'DeepL-Auth-Key k' },
    );
    expect(h).toEqual({
      'X-Preset': '1',
      'X-Reader': '2',
      'Content-Type': 'application/json',
      Authorization: 'DeepL-Auth-Key k',
    });
  });
});

describe('mtPost', () => {
  const okRes = (text: string) =>
    ({ ok: true, status: 200, headers: { get: () => null }, text: async () => text }) as unknown as Response;
  test('a 2xx body that is not JSON is bad_output', async () => {
    const deps: AdapterDeps = { fetch: jest.fn(async () => okRes('<html>gateway</html>')) as any, getKey: async () => 'k' };
    const err = await mtPost({
      preset: preset(),
      defaultSignals: [],
      url: 'https://api.example.com/x',
      headers: {},
      body: '{}',
      signal: new AbortController().signal,
      key: 'k',
      deps,
    }).catch(e => e);
    expect(err).toMatchObject({ kind: 'bad_output' });
  });
  describe('statuses no signal names are mapped by status alone', () => {
    const errRes = (status: number, text: string) =>
      ({ ok: false, status, headers: { get: () => null }, text: async () => text }) as unknown as Response;
    const post = (status: number, text: string, p = preset()): Promise<TranslationError> =>
      mtPost({
        preset: p,
        defaultSignals: [],
        url: 'https://api.example.com/x',
        headers: {},
        body: '{}',
        signal: new AbortController().signal,
        key: 'k',
        deps: { fetch: jest.fn(async () => errRes(status, text)) as any, getKey: async () => 'k' },
      }).then(
        () => {
          throw new Error('expected an error');
        },
        (e: unknown) => e as TranslationError,
      );
    const gatewayPage =
      '<html><body><h1>Service Unavailable</h1><p>Try again later.</p><a href="/billing">Billing</a></body></html>';

    test('a gateway page that mentions billing stays retryable, never payment', async () => {
      for (const status of [500, 502, 503, 504]) {
        expect((await post(status, gatewayPage)).kind).toBe('overloaded');
      }
      expect((await post(404, gatewayPage)).kind).toBe('not_found');
      expect((await post(408, gatewayPage)).kind).toBe('timeout');
    });

    test('a 400 that mentions context is bad_request, never context_length', async () => {
      expect((await post(400, '{"message":"maximum context exceeded"}')).kind).toBe('bad_request');
    });

    test('the preset and default signals still come first', async () => {
      const p = preset({ errors: [{ kind: 'payment', status: 503, contains: 'billing' }] });
      expect((await post(503, gatewayPage, p)).kind).toBe('payment');
    });
  });

  test('an abort while the body is read is aborted, not bad_output', async () => {
    const ctrl = new AbortController();
    const res = {
      ok: true,
      status: 200,
      headers: { get: () => null },
      text: async () => {
        ctrl.abort();
        throw new Error('The operation was aborted');
      },
    } as unknown as Response;
    const deps: AdapterDeps = { fetch: jest.fn(async () => res) as any, getKey: async () => 'k' };
    const err = await mtPost({
      preset: preset(),
      defaultSignals: [],
      url: 'https://api.example.com/x',
      headers: {},
      body: '{}',
      signal: ctrl.signal,
      key: 'k',
      deps,
    }).catch(e => e);
    expect(err).toMatchObject({ kind: 'aborted' });
  });
});
