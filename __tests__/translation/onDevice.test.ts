import { TEST_SAMPLE } from '../../main/translation/prompt';
import {
  createOnDeviceAdapter,
  deleteOnDeviceModel,
  isOnDeviceError,
  onDeviceError,
  onDeviceInfo,
  onDeviceStatus,
  prepareOnDevice,
} from '../../main/translation/providers/onDevice';
import { PRESETS } from '../../main/translation/providers/presets';
import {
  AdapterDeps,
  BatchRequest,
  OnDeviceNative,
  ProviderConfig,
  Segment,
  TranslationError,
} from '../../main/translation/providers/types';

const preset = PRESETS.find(p => p.id === 'on-device')!;

const config = (over: Partial<ProviderConfig> = {}): ProviderConfig => ({
  id: 'od',
  presetId: 'on-device',
  model: 'default',
  ...over,
});

// A story sentence that must never appear in an error.
const SECRET_LINE = 'Mara kept the letter under the floorboard for nine years.';

type Fake = { [K in keyof OnDeviceNative]: jest.Mock };

// A Chinese reply about a third of the source's length, so validation passes.
const zhFor = (text: string) => '译文'.repeat(Math.max(2, Math.ceil(text.length / 6)));

function nativeReject(code: string, message = `failed on "${SECRET_LINE}"`): Error {
  return Object.assign(new Error(message), { code });
}

function fakeNative(engine: 'apple' | 'mlkit' | 'none' = 'apple', over: Partial<Fake> = {}): Fake {
  return {
    getInfo: jest.fn(async () => ({ engine, highFidelity: engine === 'apple' })),
    getStatus: jest.fn(async () => 'installed'),
    prepare: jest.fn(async () => undefined),
    translate: jest.fn(async (_id: string, texts: string[]) => texts.map(zhFor)),
    cancel: jest.fn(async () => undefined),
    deleteModel: jest.fn(async () => undefined),
    ...over,
  };
}

function setup(native: Fake | null = fakeNative(), c = config()) {
  let t = 1000;
  const fetch = jest.fn();
  const getKey = jest.fn(async () => 'never-read');
  const deps: AdapterDeps = {
    fetch: fetch as unknown as typeof globalThis.fetch,
    getKey,
    now: () => (t += 250),
    onDevice: native as unknown as OnDeviceNative | null,
  };
  return { adapter: createOnDeviceAdapter(preset, c, deps), native: native!, fetch, getKey };
}

const seg = (index: number, text: string): Segment => ({ index, text, hash: `h${index}` });

function request(segments: Segment[], over: Partial<BatchRequest> = {}): BatchRequest {
  return {
    segments,
    target: 'zh-Hans',
    work: { title: 'T', fandoms: [], relationships: [], characters: [] },
    terms: [],
    previous: [],
    signal: new AbortController().signal,
    ...over,
  };
}

const ONE = [seg(4, 'She waited by the old stone bridge.')];

describe('createOnDeviceAdapter', () => {
  test('is the on-device kind with the configured model and no model listing', () => {
    const { adapter } = setup(fakeNative(), config({ model: 'high-fidelity' }));
    expect(adapter.kind).toBe('on-device');
    expect(adapter.model).toBe('high-fidelity');
    expect(adapter.listModels).toBeUndefined();
  });

  test('an empty batch completes without touching the native module', async () => {
    const { adapter, native } = setup();
    expect(await adapter.translateBatch(request([]))).toEqual({ translations: new Map(), finish: 'complete', model: 'default' });
    for (const m of Object.values(native)) expect(m).not.toHaveBeenCalled();
  });

  test('sends plain text, one text per line: markers stripped, entities decoded', async () => {
    const { adapter, native } = setup();
    await adapter.translateBatch(
      request([seg(1, 'She <i1>did not</i1> look &lt;back&gt; &amp; left.\nThen rain.'), seg(2, 'Second &quot;line&quot; here.')]),
    );
    expect(native.translate).toHaveBeenCalledTimes(1);
    const [id, texts, target, model] = native.translate.mock.calls[0];
    expect(typeof id).toBe('string');
    expect(texts).toEqual(['She did not look <back> & left.', 'Then rain.', 'Second "line" here.']);
    expect(target).toBe('zh-Hans');
    expect(model).toBe('default');
  });

  test('returns the result in the segment format, by segment index, with no usage', async () => {
    const { adapter } = setup(
      fakeNative('apple', {
        translate: jest.fn(async () => ['  她在 <旧> 石桥 & 等着。  ', '然后下雨了。\r\n', '第二行，在这里。']),
      }),
    );
    const result = await adapter.translateBatch(request([seg(7, 'She waited at the <old> stone bridge.\nThen it rained.'), seg(9, 'Second line, here.')]));
    expect(result.finish).toBe('complete');
    expect(result.model).toBe('default');
    expect(result.usage).toBeUndefined();
    expect([...result.translations]).toEqual([
      [7, '她在 &lt;旧&gt; 石桥 &amp; 等着。\n然后下雨了。'],
      [9, '第二行，在这里。'],
    ]);
  });

  test('lines are translated one by one and joined again; blank lines are kept, not sent', async () => {
    const { adapter, native } = setup(
      fakeNative('mlkit', { translate: jest.fn(async () => ['玫瑰是红的，', '紫罗兰\n是蓝的。', '她签了名。']) }),
    );
    const result = await adapter.translateBatch(
      request([seg(1, 'Roses are red,\nViolets are blue.\n\n  She signed it.  ')]),
    );
    expect(native.translate.mock.calls[0][1]).toEqual(['Roses are red,', 'Violets are blue.', 'She signed it.']);
    // A line break the engine adds inside one line is a space; the original breaks stay.
    expect(result.translations.get(1)).toBe('玫瑰是红的，\n紫罗兰 是蓝的。\n\n她签了名。');
  });

  test('a segment with any failed line is missing; other segments are kept', async () => {
    const { adapter } = setup(
      fakeNative('apple', { translate: jest.fn(async () => ['第一行，很长的一行。', null, '另一个段落在这里。']) }),
    );
    const result = await adapter.translateBatch(
      request([seg(1, 'The first line, a long one.\nThe second line.'), seg(2, 'Another paragraph is here.')]),
    );
    expect([...result.translations.keys()]).toEqual([2]);
  });

  test('lines without letters or digits are kept as they are and not sent', async () => {
    const { adapter, native } = setup(
      fakeNative('mlkit', { translate: jest.fn(async () => ['他离开了，没有回头。', '她留了下来，一直等着。']) }),
    );
    const result = await adapter.translateBatch(
      request([seg(1, 'He left without looking back.\n* * *\n\u2800\nShe stayed and waited.'), seg(2, '~ \u2665 ~')]),
    );
    expect(native.translate.mock.calls[0][1]).toEqual(['He left without looking back.', 'She stayed and waited.']);
    expect(result.translations.get(1)).toBe('他离开了，没有回头。\n* * *\n\u2800\n她留了下来，一直等着。');
    // A segment with no words at all is not sent and is copied as is.
    expect(result.translations.get(2)).toBe('~ \u2665 ~');
    expect([...result.translations.keys()].sort()).toEqual([1, 2]);
  });

  test('a batch of scene breaks only makes no call and copies them, markers and all', async () => {
    const { adapter, native } = setup();
    const result = await adapter.translateBatch(request([seg(3, '<b1>* * *</b1>'), seg(4, '&lt;&gt; \u2014'), seg(5, '  ')]));
    expect(native.translate).not.toHaveBeenCalled();
    expect([...result.translations]).toEqual([
      [3, '<b1>* * *</b1>'],
      [4, '&lt;&gt; \u2014'],
    ]);
  });

  test('a sent line that comes back empty leaves its segment missing', async () => {
    const { adapter } = setup(
      fakeNative('apple', { translate: jest.fn(async () => ['他笑了，笑了很久很久。', '  ', '然后她离开了房间。', '另一个段落在这里。']) }),
    );
    const result = await adapter.translateBatch(
      request([
        seg(1, 'He laughed for a long, long time.\nShe said nothing more about the letter that night.\nThen she left the room.'),
        seg(2, 'Another paragraph is here.'),
      ]),
    );
    expect([...result.translations.keys()]).toEqual([2]);
  });

  test('blank segments are not sent and stay missing; an all-blank batch makes no call', async () => {
    const { adapter, native } = setup();
    const result = await adapter.translateBatch(request([seg(1, '<i1> </i1>'), seg(2, 'She waited by the bridge.'), seg(3, '  \n ')]));
    expect(native.translate.mock.calls[0][1]).toEqual(['She waited by the bridge.']);
    expect([...result.translations.keys()]).toEqual([2]);

    native.translate.mockClear();
    const none = await adapter.translateBatch(request([seg(1, ' '), seg(2, '<b1></b1>')]));
    expect(none.translations.size).toBe(0);
    expect(none.finish).toBe('complete');
    expect(native.translate).not.toHaveBeenCalled();
  });

  test('ML Kit is always asked for zh-Hans; zh-Hant is converted with OpenCC', async () => {
    const reply = jest.fn(async () => ['她后来在桥边看着软件的信息。']);
    const { adapter, native } = setup(fakeNative('mlkit', { translate: reply }));
    const hant = await adapter.translateBatch(request(ONE, { target: 'zh-Hant' }));
    expect(native.translate.mock.calls[0][2]).toBe('zh-Hans');
    expect(hant.translations.get(4)).toBe('她後來在橋邊看著軟件的信息。');

    const hans = await adapter.translateBatch(request(ONE, { target: 'zh-Hans' }));
    expect(native.translate.mock.calls[1][2]).toBe('zh-Hans');
    expect(hans.translations.get(4)).toBe('她后来在桥边看着软件的信息。');
  });

  test('Apple is asked for the requested target and its reply is not converted', async () => {
    const { adapter, native } = setup(fakeNative('apple', { translate: jest.fn(async () => ['她後來在橋邊等着。']) }));
    const r = await adapter.translateBatch(request(ONE, { target: 'zh-Hant' }));
    expect(native.translate.mock.calls[0][2]).toBe('zh-Hant');
    expect(r.translations.get(4)).toBe('她後來在橋邊等着。');
  });

  test('null, non-string and invalid items are missing so the caller retries them', async () => {
    const segs = [
      seg(0, 'She waited by the old stone bridge.'),
      seg(1, 'He did not come back that night.'),
      seg(2, 'The lanterns burned on the far shore.'),
      seg(3, 'Nobody said a single word to her.'),
      seg(4, 'It rained for the rest of the week.'),
    ];
    const { adapter } = setup(
      fakeNative('apple', {
        translate: jest.fn(async () => [
          null,
          42,
          'The lanterns burned on the far shore.', // echoed source
          '她',
          '那一周剩下的日子都在下雨。',
        ]),
      }),
    );
    const r = await adapter.translateBatch(request(segs));
    expect([...r.translations.keys()]).toEqual([4]);
  });

  test('a reply of the wrong length or shape is bad_output', async () => {
    for (const reply of [[], ['一', '二'], 'text', null, { 0: 'x' }]) {
      const { adapter } = setup(fakeNative('apple', { translate: jest.fn(async () => reply) }));
      await expect(adapter.translateBatch(request(ONE))).rejects.toMatchObject({ kind: 'bad_output' });
    }
  });

  test("engine 'none' is unsupported and translates nothing", async () => {
    const { adapter, native } = setup(fakeNative('none'));
    await expect(adapter.translateBatch(request(ONE))).rejects.toMatchObject({ kind: 'bad_request', code: 'on_device_unsupported' });
    expect(native.translate).not.toHaveBeenCalled();
  });

  test('without the native module every call is unsupported', async () => {
    const { adapter, fetch, getKey } = setup(null);
    await expect(adapter.translateBatch(request(ONE))).rejects.toMatchObject({ kind: 'bad_request', code: 'on_device_unsupported' });
    await expect(adapter.test('zh-Hans', new AbortController().signal)).rejects.toMatchObject({ code: 'on_device_unsupported' });
    expect(fetch).not.toHaveBeenCalled();
    expect(getKey).not.toHaveBeenCalled();
  });

  test('the engine is read once per adapter; a failed read is tried again', async () => {
    const getInfo = jest
      .fn()
      .mockRejectedValueOnce(nativeReject('E_INTERNAL'))
      .mockResolvedValue({ engine: 'mlkit', highFidelity: false });
    const { adapter, native } = setup(fakeNative('mlkit', { getInfo }));
    await expect(adapter.translateBatch(request(ONE))).rejects.toMatchObject({ kind: 'overloaded', code: 'on_device_internal' });
    expect(native.translate).not.toHaveBeenCalled();
    await adapter.translateBatch(request(ONE));
    await adapter.translateBatch(request(ONE));
    expect(getInfo).toHaveBeenCalledTimes(2);
    expect(native.translate).toHaveBeenCalledTimes(2);
  });

  test('never calls fetch or reads a key', async () => {
    const { adapter, fetch, getKey } = setup();
    await adapter.translateBatch(request(ONE));
    await adapter.test('zh-Hant', new AbortController().signal);
    expect(fetch).not.toHaveBeenCalled();
    expect(getKey).not.toHaveBeenCalled();
  });

  test('request ids are unique strings, across adapters too', async () => {
    // Two adapters (say 'default' and 'high-fidelity') share one native module, whose
    // cancel() looks requests up by id.
    const native = fakeNative();
    const first = setup(native).adapter;
    const second = setup(native, config({ id: 'od2', model: 'high-fidelity' })).adapter;
    await first.translateBatch(request(ONE));
    await second.translateBatch(request(ONE));
    await first.translateBatch(request(ONE));
    const ids = native.translate.mock.calls.map(c => c[0]);
    expect(ids).toHaveLength(3);
    expect(new Set(ids).size).toBe(3);
    for (const id of ids) expect(id).toMatch(/^\S+$/);
  });
});

describe('native errors', () => {
  const table: [string, string, string | undefined][] = [
    ['E_UNSUPPORTED', 'bad_request', 'on_device_unsupported'],
    ['E_NOT_INSTALLED', 'not_found', 'on_device_not_installed'],
    ['E_WIFI_REQUIRED', 'network', 'on_device_wifi_required'],
    ['E_DOWNLOAD_FAILED', 'network', 'on_device_download_failed'],
    ['E_DOWNLOAD_DECLINED', 'aborted', 'on_device_download_declined'],
    ['E_DOWNLOAD_PENDING', 'network', 'on_device_download_pending'],
    ['E_CANCELLED', 'overloaded', 'on_device_internal'],
    ['E_NO_WINDOW', 'overloaded', 'on_device_no_window'],
    ['E_BAD_ARGS', 'bad_request', 'on_device_bad_args'],
    ['E_INTERNAL', 'overloaded', 'on_device_internal'],
    ['E_SOMETHING_NEW', 'overloaded', 'on_device_internal'],
  ];

  test.each(table)('translate rejecting %s is %s / %s, without the native message', async (code, kind, ourCode) => {
    const { adapter } = setup(fakeNative('apple', { translate: jest.fn(async () => Promise.reject(nativeReject(code))) }));
    const e = await adapter.translateBatch(request([seg(1, SECRET_LINE)])).catch(x => x);
    expect(e).toBeInstanceOf(TranslationError);
    expect(e).toMatchObject({ kind, code: ourCode });
    const said = `${e.message} ${e.providerMessage ?? ''} ${e.code ?? ''}`;
    expect(said).not.toContain('floorboard');
  });

  test('a thrown non-error, a missing code or a synchronous throw is internal', async () => {
    for (const translate of [
      jest.fn(async () => Promise.reject('nope')),
      jest.fn(async () => Promise.reject(new Error(SECRET_LINE))),
      jest.fn(() => {
        throw new TypeError('translate is not a function');
      }),
    ]) {
      const { adapter } = setup(fakeNative('apple', { translate }));
      const e = await adapter.translateBatch(request([seg(1, SECRET_LINE)])).catch(x => x);
      expect(e).toMatchObject({ kind: 'overloaded', code: 'on_device_internal' });
      expect(String(e.providerMessage)).not.toContain('floorboard');
    }
  });

  test('onDeviceError passes a TranslationError through', () => {
    const e = new TranslationError('timeout');
    expect(onDeviceError(e)).toBe(e);
  });

  test.each(['toString', 'constructor', '__proto__', 'hasOwnProperty'])(
    'a reject code named after an Object.prototype member (%s) is internal',
    code => {
      const e = onDeviceError(nativeReject(code));
      expect(e).toBeInstanceOf(TranslationError);
      expect(e).toMatchObject({ kind: 'overloaded', code: 'on_device_internal' });
      expect(typeof e.providerMessage).toBe('string');
    },
  );

  test('errors built here are marked as on-device; others with the same code are not', async () => {
    const { adapter } = setup(fakeNative('apple', { translate: jest.fn(async () => Promise.reject(nativeReject('E_NOT_INSTALLED'))) }));
    const e = await adapter.translateBatch(request(ONE)).catch(x => x);
    expect(e).toMatchObject({ code: 'on_device_not_installed' });
    expect(isOnDeviceError(e)).toBe(true);
    expect(isOnDeviceError(onDeviceError(nativeReject('E_UNSUPPORTED')))).toBe(true);
    // A remote provider's error carrying an on-device code.
    expect(isOnDeviceError(new TranslationError('not_found', { code: 'on_device_not_installed' }))).toBe(false);
    expect(isOnDeviceError({ code: 'on_device_not_installed' })).toBe(false);
    expect(isOnDeviceError(null)).toBe(false);
  });
});

describe('cancellation', () => {
  test('an aborted signal makes no native call at all', async () => {
    const { adapter, native } = setup();
    const ac = new AbortController();
    ac.abort();
    await expect(adapter.translateBatch(request(ONE, { signal: ac.signal }))).rejects.toMatchObject({ kind: 'aborted' });
    for (const m of Object.values(native)) expect(m).not.toHaveBeenCalled();
  });

  test('aborting while translating cancels that request and rejects at once', async () => {
    let rejectNative: (e: unknown) => void = () => {};
    const native = fakeNative('apple', {
      translate: jest.fn(() => new Promise((_resolve, reject) => (rejectNative = reject))),
      cancel: jest.fn(async () => Promise.reject(nativeReject('E_INTERNAL'))),
    });
    const { adapter } = setup(native);
    const ac = new AbortController();
    const pending = adapter.translateBatch(request(ONE, { signal: ac.signal }));
    await new Promise(r => setTimeout(r, 0));
    expect(native.translate).toHaveBeenCalledTimes(1);
    ac.abort();
    // Rejects without waiting for the native call; cancel's own failure is ignored.
    await expect(pending).rejects.toMatchObject({ kind: 'aborted' });
    expect(native.cancel).toHaveBeenCalledWith(native.translate.mock.calls[0][0]);
    // The native call settling later must not surface anywhere.
    rejectNative(nativeReject('E_CANCELLED'));
    await new Promise(r => setTimeout(r, 0));
  });

  test('aborting while the engine is read rejects without translating', async () => {
    let resolveInfo: (v: unknown) => void = () => {};
    const native = fakeNative('apple', { getInfo: jest.fn(() => new Promise(r => (resolveInfo = r))) });
    const { adapter } = setup(native);
    const ac = new AbortController();
    const pending = adapter.translateBatch(request(ONE, { signal: ac.signal }));
    ac.abort();
    await expect(pending).rejects.toMatchObject({ kind: 'aborted' });
    resolveInfo({ engine: 'apple', highFidelity: false });
    await new Promise(r => setTimeout(r, 0));
    expect(native.translate).not.toHaveBeenCalled();
    expect(native.cancel).not.toHaveBeenCalled();
  });

  test('a native E_CANCELLED without an abort is a retryable internal failure', async () => {
    const { adapter } = setup(fakeNative('apple', { translate: jest.fn(async () => Promise.reject(nativeReject('E_CANCELLED'))) }));
    await expect(adapter.translateBatch(request(ONE))).rejects.toMatchObject({ kind: 'overloaded', code: 'on_device_internal' });
  });
});

describe('test()', () => {
  test('translates the test sample and reports the time', async () => {
    const { adapter, native } = setup();
    const r = await adapter.test('zh-Hant', new AbortController().signal);
    expect(native.translate.mock.calls[0][1]).toEqual([TEST_SAMPLE]);
    expect(native.translate.mock.calls[0][2]).toBe('zh-Hant');
    expect(r.sample).toBe(zhFor(TEST_SAMPLE));
    expect(r.ms).toBe(250);
    expect(r.usage).toBeUndefined();
  });

  test('an unusable sample is bad_output', async () => {
    const { adapter } = setup(fakeNative('apple', { translate: jest.fn(async () => [null]) }));
    await expect(adapter.test('zh-Hans', new AbortController().signal)).rejects.toMatchObject({ kind: 'bad_output' });
  });
});

describe('setup helpers', () => {
  test('onDeviceInfo reads the engine and normalises the flag', async () => {
    expect(await onDeviceInfo(fakeNative('mlkit') as unknown as OnDeviceNative)).toEqual({ engine: 'mlkit', highFidelity: false });
    const odd = fakeNative('apple', { getInfo: jest.fn(async () => ({ engine: 'apple', highFidelity: 'yes' })) });
    expect(await onDeviceInfo(odd as unknown as OnDeviceNative)).toEqual({ engine: 'apple', highFidelity: false });
    for (const reply of [null, {}, { engine: 'gpu' }]) {
      const bad = fakeNative('apple', { getInfo: jest.fn(async () => reply) });
      await expect(onDeviceInfo(bad as unknown as OnDeviceNative)).rejects.toMatchObject({ code: 'on_device_internal' });
    }
  });

  test('onDeviceStatus passes target and model and checks the reply', async () => {
    const n = fakeNative('apple', { getStatus: jest.fn(async () => 'downloadable') });
    expect(await onDeviceStatus(n as unknown as OnDeviceNative, 'zh-Hant', 'high-fidelity')).toBe('downloadable');
    expect(n.getStatus).toHaveBeenCalledWith('zh-Hant', 'high-fidelity');
    n.getStatus.mockResolvedValueOnce('maybe');
    await expect(onDeviceStatus(n as unknown as OnDeviceNative, 'zh-Hans', 'default')).rejects.toMatchObject({ code: 'on_device_internal' });
    n.getStatus.mockRejectedValueOnce(nativeReject('E_BAD_ARGS'));
    await expect(onDeviceStatus(n as unknown as OnDeviceNative, 'zh-Hans', 'default')).rejects.toMatchObject({
      kind: 'bad_request',
      code: 'on_device_bad_args',
    });
  });

  test('prepareOnDevice passes the cellular choice and maps download errors', async () => {
    const n = fakeNative('mlkit');
    await prepareOnDevice(n as unknown as OnDeviceNative, 'zh-Hans', 'default', { allowCellular: true });
    expect(n.prepare).toHaveBeenCalledWith('zh-Hans', 'default', { allowCellular: true });
    n.prepare.mockRejectedValueOnce(nativeReject('E_WIFI_REQUIRED'));
    await expect(prepareOnDevice(n as unknown as OnDeviceNative, 'zh-Hans', 'default', { allowCellular: false })).rejects.toMatchObject({
      kind: 'network',
      code: 'on_device_wifi_required',
    });
    expect(n.prepare).toHaveBeenLastCalledWith('zh-Hans', 'default', { allowCellular: false });
    n.prepare.mockRejectedValueOnce(nativeReject('E_DOWNLOAD_DECLINED'));
    await expect(prepareOnDevice(n as unknown as OnDeviceNative, 'zh-Hant', 'default', { allowCellular: false })).rejects.toMatchObject({
      kind: 'aborted',
      code: 'on_device_download_declined',
    });
  });

  test('deleteOnDeviceModel passes the target and maps E_UNSUPPORTED', async () => {
    const n = fakeNative('mlkit');
    await deleteOnDeviceModel(n as unknown as OnDeviceNative, 'zh-Hans');
    expect(n.deleteModel).toHaveBeenCalledWith('zh-Hans');
    n.deleteModel.mockRejectedValueOnce(nativeReject('E_UNSUPPORTED'));
    await expect(deleteOnDeviceModel(n as unknown as OnDeviceNative, 'zh-Hans')).rejects.toMatchObject({
      kind: 'bad_request',
      code: 'on_device_unsupported',
    });
  });

  test('every helper reports a missing module as unsupported', async () => {
    for (const run of [
      () => onDeviceInfo(null),
      () => onDeviceStatus(undefined, 'zh-Hans', 'default'),
      () => prepareOnDevice(null, 'zh-Hans', 'default', { allowCellular: false }),
      () => deleteOnDeviceModel(null, 'zh-Hans'),
    ]) {
      await expect(run()).rejects.toMatchObject({ kind: 'bad_request', code: 'on_device_unsupported' });
    }
  });
});
