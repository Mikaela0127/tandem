// Reader session (design 6.2, 8, 9): cache first, nearest batches first, retries,
// halting errors, stop and resume, long paragraphs, stale results.
import { nodeDb } from './helpers/nodeDb';
import {
  chapterKey,
  lookupChapter,
  migrateCache,
  segmentHash,
  usageTotals,
  writeTranslations,
} from '../../main/translation/cache';
import {
  createReaderSession,
  splitLongText,
  type BridgeCommand,
  type SessionProgress,
} from '../../main/translation/readerSession';
import type { Scheduler, SchedulerJob } from '../../main/translation/scheduler';
import { TranslationError, type BatchRequest, type BatchResult } from '../../main/translation/providers/types';

const KEY = chapterKey(42, 7, 'zh-Hant');
const WORK = { title: 'A work', fandoms: [], relationships: [], characters: [] };

type Reply = (req: BatchRequest) => BatchResult | Promise<BatchResult>;

function translateAll(req: BatchRequest): BatchResult {
  return {
    translations: new Map(req.segments.map(s => [s.index, `譯${s.text}`])),
    finish: 'complete',
    model: 'm1',
    usage: { inputTokens: 10, outputTokens: 20 },
  };
}

// Runs jobs at once, in order; cancelChapter aborts them; a halting error blocks
// later submits until resume(), like the real scheduler.
function fakeScheduler(): Scheduler & { jobs: SchedulerJob[]; cancelled: string[] } {
  const controllers: { chapterId: string; c: AbortController }[] = [];
  let blocked: TranslationError | null = null;
  const jobs: SchedulerJob[] = [];
  const cancelled: string[] = [];
  return {
    jobs,
    cancelled,
    submit(job) {
      if (blocked) return Promise.reject(blocked);
      jobs.push(job);
      const c = new AbortController();
      controllers.push({ chapterId: job.chapterId, c });
      return Promise.resolve()
        .then(() => job.run(c.signal))
        .then(
          r => {
            if (c.signal.aborted) throw new TranslationError('aborted');
            return r;
          },
          e => {
            if (e instanceof TranslationError && ['auth', 'payment', 'quota'].includes(e.kind)) blocked = e;
            throw c.signal.aborted ? new TranslationError('aborted') : e;
          },
        );
    },
    cancelChapter(id) {
      cancelled.push(id);
      for (const x of controllers) if (x.chapterId === id) x.c.abort();
    },
    state: () => ({ status: 'running' }),
    subscribe: () => () => undefined,
    resume() {
      blocked = null;
    },
    dispose() {},
  };
}

async function settle() {
  for (let i = 0; i < 40; i++) await new Promise(r => setImmediate(r));
}

async function setup(reply: Reply = translateAll, limits = { concurrency: 1, batchSegments: 3, batchChars: 2500 }) {
  const db = nodeDb();
  await migrateCache(db);
  const sent: BridgeCommand[] = [];
  const progress: SessionProgress[] = [];
  const requests: BatchRequest[] = [];
  const scheduler = fakeScheduler();
  const adapter = {
    kind: 'openai-compatible' as const,
    model: 'm1',
    translateBatch: async (req: BatchRequest) => {
      requests.push(req);
      return reply(req);
    },
    testConnection: async () => ({ sample: '', ms: 0 }),
  };
  const session = createReaderSession(
    { key: KEY, work: WORK },
    {
      adapter: adapter as any,
      scheduler,
      limits,
      db,
      providerId: 'p1',
      send: c => sent.push(c),
      onProgress: p => progress.push(p),
      now: () => 1000,
    },
  );
  const applied = () =>
    new Map(sent.filter(c => c.cmd === 'apply').flatMap(c => c.items.map(i => [i.seg, (i as any).text])));
  const states = (state: string) =>
    sent
      .filter(c => c.cmd === 'state')
      .flatMap(c => (c.items as { seg: number; state: string }[]).filter(i => i.state === state).map(i => i.seg));
  return { db, sent, progress, requests, scheduler, session, applied, states, last: () => progress[progress.length - 1] };
}

const segsOf = (n: number, from = 0) =>
  Array.from({ length: n }, (_, i) => ({ seg: from + i, text: `Paragraph ${from + i}.`, kind: 'body' }));

describe('reader session', () => {
  test('cached paragraphs are applied at once; the rest are translated, cached and recorded', async () => {
    const t = await setup();
    await writeTranslations(t.db, KEY, [{ segIndex: 1, hash: segmentHash('Paragraph 1.'), translation: '舊譯' }], {
      providerId: 'p0',
      model: 'm0',
      promptVersion: 1,
      now: 1,
    });
    await t.session.onSegments(segsOf(4));
    await settle();
    expect(t.sent[0]).toEqual({ cmd: 'apply', items: [{ seg: 1, text: '舊譯' }] });
    expect(t.applied()).toEqual(
      new Map([
        [1, '舊譯'],
        [0, '譯Paragraph 0.'],
        [2, '譯Paragraph 2.'],
        [3, '譯Paragraph 3.'],
      ]),
    );
    expect(t.requests.flatMap(r => r.segments.map(s => s.text))).not.toContain('Paragraph 1.');
    expect((await lookupChapter(t.db, KEY)).size).toBe(4);
    expect(await usageTotals(t.db, { since: 0 })).toMatchObject([{ providerId: 'p1', model: 'm1', calls: 1, outputTokens: 20 }]);
    expect(t.last()).toMatchObject({ total: 4, done: 4, failed: 0, running: false, error: null });
  });

  test('paragraphs nearest the reader go first, ahead before behind', async () => {
    const t = await setup(translateAll, { concurrency: 1, batchSegments: 2, batchChars: 2500 });
    t.session.onVisible(10, 11);
    await t.session.onSegments(segsOf(20));
    await settle();
    const firstBatch = t.requests[0].segments.map(s => s.text);
    expect(firstBatch).toEqual(['Paragraph 10.', 'Paragraph 11.']);
    expect(t.requests[1].segments.map(s => s.text)).toEqual(['Paragraph 12.', 'Paragraph 13.']);
  });

  test('previous context is the two translated body paragraphs before the batch', async () => {
    const t = await setup(translateAll, { concurrency: 1, batchSegments: 2, batchChars: 2500 });
    await t.session.onSegments(segsOf(6));
    await settle();
    expect(t.requests[2].previous).toEqual([
      { source: 'Paragraph 2.', translation: '譯Paragraph 2.' },
      { source: 'Paragraph 3.', translation: '譯Paragraph 3.' },
    ]);
  });

  test('a paragraph a batch keeps missing is retried in smaller batches, then failed; retry requeues it', async () => {
    let refuse = true;
    const t = await setup(req => {
      const r = translateAll(req);
      if (refuse) for (const s of req.segments) if (s.text === 'Paragraph 1.') r.translations.delete(s.index);
      return r;
    });
    await t.session.onSegments(segsOf(3));
    await settle();
    expect(t.requests.map(r => r.segments.length)).toEqual([3, 1, 1, 1]);
    expect(t.states('failed')).toEqual([1]);
    expect(t.last()).toMatchObject({ total: 3, done: 2, failed: 1 });
    refuse = false;
    t.session.retry(1);
    await settle();
    expect(t.applied().get(1)).toBe('譯Paragraph 1.');
    expect(t.last()).toMatchObject({ done: 3, failed: 0 });
  });

  test('a refusal of one paragraph marks it declined', async () => {
    const t = await setup(req => {
      if (req.segments.some(s => s.text === 'Paragraph 1.')) {
        return { translations: new Map(), finish: 'refused', model: 'm1' };
      }
      return translateAll(req);
    }, { concurrency: 1, batchSegments: 1, batchChars: 2500 });
    await t.session.onSegments(segsOf(3));
    await settle();
    expect(t.states('declined')).toEqual([1]);
    expect(t.last()).toMatchObject({ done: 2, declined: 1 });
  });

  test('a wrong key halts the chapter until resume', async () => {
    let fail = true;
    const t = await setup(req => {
      if (fail) throw new TranslationError('auth', { status: 401 });
      return translateAll(req);
    });
    await t.session.onSegments(segsOf(5));
    await settle();
    expect(t.last()).toMatchObject({ done: 0, running: false });
    expect(t.last().error?.kind).toBe('auth');
    expect(t.states('failed')).toEqual([]);
    // Batches already in flight when the error came back (two at concurrency 1), no more.
    expect(t.requests.length).toBe(2);
    fail = false;
    t.session.resume();
    await settle();
    expect(t.last()).toMatchObject({ done: 5, error: null });
  });

  test('stop cancels the chapter; resume finishes it', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>(r => (release = r));
    const t = await setup(async req => {
      await gate;
      return translateAll(req);
    });
    await t.session.onSegments(segsOf(3));
    await settle();
    t.session.stop();
    release();
    await settle();
    expect(t.scheduler.cancelled).toContain('42:7:zh-Hant');
    expect(t.last()).toMatchObject({ done: 0, stopped: true, running: false });
    t.session.resume();
    await settle();
    expect(t.last()).toMatchObject({ done: 3, stopped: false });
  });

  test('retranslating a paragraph replaces it and overwrites the cache', async () => {
    let n = 0;
    const t = await setup(req => {
      n += 1;
      const r = translateAll(req);
      for (const s of req.segments) r.translations.set(s.index, `第${n}版`);
      return r;
    });
    await t.session.onSegments(segsOf(1));
    await settle();
    t.session.retranslate(0);
    await settle();
    expect(t.applied().get(0)).toBe('第2版');
    expect((await lookupChapter(t.db, KEY)).get(segmentHash('Paragraph 0.'))?.translation).toBe('第2版');
  });

  test('a long paragraph is sent as parts and cached as one row', async () => {
    const sentence = 'This sentence is about forty characters. ';
    const long = sentence.repeat(150).trim(); // ~6,000 characters
    const t = await setup(translateAll, { concurrency: 1, batchSegments: 10, batchChars: 2500 });
    await t.session.onSegments([{ seg: 0, text: long, kind: 'body' }]);
    await settle();
    const parts = t.requests.flatMap(r => r.segments.map(s => s.text));
    expect(parts.length).toBeGreaterThan(2);
    expect(parts.every(p => p.length <= 2500)).toBe(true);
    const row = (await lookupChapter(t.db, KEY)).get(segmentHash(long));
    expect(row?.translation).toBe(parts.map(p => `譯${p}`).join(''));
    expect(t.applied().size).toBe(1);
  });

  test('invalid segment messages are ignored', async () => {
    const t = await setup();
    await t.session.onSegments([
      { seg: -1, text: 'a', kind: 'body' },
      { seg: 1.5, text: 'a', kind: 'body' },
      { seg: 2, text: 42, kind: 'body' },
      { seg: 3, text: 'ok', kind: 'script' },
      { seg: 4, text: '   ', kind: 'body' },
      { seg: 5, text: 'Kept.', kind: 'body' },
      { seg: 5, text: 'Duplicate.', kind: 'body' },
    ]);
    await settle();
    expect([...t.applied().keys()]).toEqual([5]);
    await t.session.onSegments('nope' as any);
    t.session.retry('x');
    t.session.onVisible(-1, 'a');
    expect(t.last()).toMatchObject({ total: 1, done: 1 });
  });

  test('results from before a new segment list are dropped', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>(r => (release = r));
    let first = true;
    const t = await setup(async req => {
      if (first) {
        first = false;
        await gate;
      }
      return translateAll(req);
    });
    await t.session.onSegments([{ seg: 0, text: 'Old text.', kind: 'body' }]);
    await settle();
    await t.session.onSegments([{ seg: 0, text: 'New text.', kind: 'body' }]);
    release();
    await settle();
    expect(t.applied().get(0)).toBe('譯New text.');
    expect(t.sent.some(c => c.cmd === 'apply' && c.items.some(i => (i as any).text === '譯Old text.'))).toBe(false);
  });

  test('two segment lists in quick succession send each paragraph once', async () => {
    const t = await setup();
    const first = t.session.onSegments(segsOf(3));
    const second = t.session.onSegments(segsOf(3));
    await Promise.all([first, second]);
    await settle();
    const sentTexts = t.requests.flatMap(r => r.segments.map(x => x.text));
    expect(sentTexts.sort()).toEqual(['Paragraph 0.', 'Paragraph 1.', 'Paragraph 2.']);
    expect(t.last()).toMatchObject({ total: 3, done: 3 });
  });

  test('stopping while the cache is read keeps the list; resume translates it', async () => {
    const t = await setup();
    const pending = t.session.onSegments(segsOf(2));
    t.session.stop();
    await pending;
    await settle();
    expect(t.requests.length).toBe(0);
    t.session.resume();
    await settle();
    expect(t.last()).toMatchObject({ total: 2, done: 2 });
  });

  test('a list over the total size limit is ignored', async () => {
    const t = await setup();
    const big = Array.from({ length: 60 }, (_, i) => ({ seg: i, text: 'x'.repeat(90_000), kind: 'body' }));
    await t.session.onSegments(big);
    await settle();
    expect(t.requests.length).toBe(0);
    expect(t.progress.length).toBe(0);
  });

  test('texts() gives plain source and translation for copying', async () => {
    const t = await setup(req => ({
      translations: new Map(req.segments.map(s => [s.index, '她<i1>跑了</i1>。'])),
      finish: 'complete',
      model: 'm1',
    }));
    await t.session.onSegments([{ seg: 0, text: 'She <i1>ran</i1> &amp; hid.', kind: 'body' }]);
    await settle();
    expect(t.session.texts(0)).toEqual({ source: 'She ran & hid.', translation: '她跑了。' });
    expect(t.session.texts(9)).toBeNull();
  });
});

describe('splitLongText', () => {
  test('short text stays whole; long text splits at sentence ends outside markers', () => {
    expect(splitLongText('Short.', 100)).toEqual(['Short.']);
    const text = 'One two three. <i1>Four. Five six.</i1> Seven eight. Nine ten eleven.';
    const parts = splitLongText(text, 30);
    expect(parts.join(' ')).toBe(text);
    for (const p of parts) {
      expect((p.match(/<i1>/g) || []).length).toBe((p.match(/<\/i1>/g) || []).length);
      expect(p.length).toBeLessThanOrEqual(Math.max(30, '<i1>Four. Five six.</i1>'.length + 20));
    }
  });

  test('falls back to spaces, and keeps text with no break whole', () => {
    expect(splitLongText('aaaa bbbb cccc dddd', 10)).toEqual(['aaaa bbbb', 'cccc dddd']);
    expect(splitLongText('x'.repeat(50), 10)).toEqual(['x'.repeat(50)]);
  });
});
