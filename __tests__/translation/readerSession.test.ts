// Reader session (design 6.2, 8, 9): cache first, nearest batches first, retries,
// halting errors, stop and resume, long paragraphs, stale results.
import { nodeDb } from './helpers/nodeDb';
import { forgetNames, nameOnly } from '../../main/storage/chapterIds';
import {
  chapterKey,
  deleteWork,
  lookupChapter,
  migrateCache,
  segmentHash,
  usageTotals,
  writeTranslations,
} from '../../main/translation/cache';
import {
  createReaderSession,
  paragraphGlossaryKey,
  splitLongText,
  type BridgeCommand,
  type PendingWork,
  type SessionDeps,
  type SessionInput,
  type SessionProgress,
  type TermCheck,
} from '../../main/translation/readerSession';
import type { GlossaryEntry } from '../../main/translation/glossary/match';
import { PROMPT_VERSION } from '../../main/translation/prompt';
import { createScheduler, type Scheduler, type SchedulerJob } from '../../main/translation/scheduler';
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

async function setup(
  reply: Reply = translateAll,
  limits = { concurrency: 1, batchSegments: 3, batchChars: 2500 },
  extra: Partial<SessionDeps> = {},
  inputExtra: Partial<SessionInput> = {},
) {
  const db = extra.db ?? nodeDb();
  if (!extra.db) await migrateCache(db);
  const sent: BridgeCommand[] = [];
  const progress: SessionProgress[] = [];
  const requests: BatchRequest[] = [];
  const scheduler = (extra.scheduler ?? fakeScheduler()) as ReturnType<typeof fakeScheduler>;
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
    { key: KEY, work: WORK, ...inputExtra },
    {
      adapter: adapter as any,
      scheduler,
      limits,
      db,
      providerId: 'p1',
      send: c => sent.push(c),
      onProgress: p => progress.push(p),
      now: () => 1000,
      ...extra,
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

  test('too many requests for minutes halt the chapter too, and the next one, until resume', async () => {
    let fail = true;
    const reply: Reply = req => {
      if (fail) throw new TranslationError('rate_limit', { status: 429 });
      return translateAll(req);
    };
    // The real queue, which refuses everything after five pauses. They are left out here.
    const scheduler = createScheduler({ limits: { concurrency: 2, rpm: Infinity }, setTimer: fn => setTimeout(fn, 0) });
    const t = await setup(reply, undefined, { scheduler });
    await t.session.onSegments(segsOf(5));
    for (let i = 0; i < 1000 && t.last().running; i++) await new Promise(r => setTimeout(r, 1));
    expect(scheduler.state().status).toBe('stopped');
    expect(t.last()).toMatchObject({ done: 0, failed: 0, running: false });
    expect(t.last().error?.kind).toBe('rate_limit');
    expect(t.states('failed')).toEqual([]);
    const sent = t.requests.length;

    fail = false;
    const next = await setup(reply, undefined, { db: t.db, scheduler }, { key: { ...KEY, chapterId: 8 } });
    await next.session.onSegments(segsOf(5, 10));
    await settle();
    expect(next.last().error?.kind).toBe('rate_limit');
    next.session.resume();
    await settle();
    expect(next.last()).toMatchObject({ done: 5, error: null });
    expect(t.requests).toHaveLength(sent);
    t.session.resume();
    await settle();
    expect(t.last()).toMatchObject({ done: 5, error: null });
  });

  test('all failed paragraphs are sent again at once, and only these', async () => {
    let online = false;
    const t = await setup(
      req => {
        if (req.segments.some(s => s.text === 'Paragraph 1.')) throw new TranslationError('refusal');
        if (!online && req.segments.some(s => /[345]/.test(s.text))) throw new TranslationError('network');
        return translateAll(req);
      },
      { concurrency: 1, batchSegments: 1, batchChars: 2500 },
    );
    await t.session.onSegments(segsOf(6));
    await settle();
    expect(t.last()).toMatchObject({ done: 2, failed: 3, declined: 1, running: false });
    online = true;
    t.requests.length = 0;
    t.session.retryFailed();
    await settle();
    expect(t.last()).toMatchObject({ done: 5, failed: 0, declined: 1, running: false });
    t.session.retryFailed();
    await settle();
    expect(t.requests.flatMap(r => r.segments.map(s => s.text))).toEqual(['Paragraph 3.', 'Paragraph 4.', 'Paragraph 5.']);
  });

  test('what is tried again looks like it at once, and is asked about as the chapter was', async () => {
    let useless = true;
    const asks: number[] = [];
    const t = await setup(req => (useless ? { ...translateAll(req), translations: new Map() } : translateAll(req)), undefined, {
      approve: ({ segments }) => asks.push(segments) > 5,
    });
    await t.session.onSegments(segsOf(4));
    t.session.approve();
    await settle();
    expect(t.last()).toMatchObject({ failed: 4, running: false });
    useless = false;
    const sent = t.requests.length;
    t.sent.length = 0;
    t.session.retryFailed();
    await settle();
    expect(t.states('none')).toEqual([0, 1, 2, 3]);
    expect(asks).toEqual([4, 4]);
    expect(t.requests).toHaveLength(sent);
    t.session.approve();
    await settle();
    expect(t.last()).toMatchObject({ done: 4, failed: 0, running: false });
  });

  test('a long paragraph of which one part was declined goes on saying so', async () => {
    let many = true;
    const t = await setup(
      req => {
        if (req.segments.some(s => s.text.startsWith('Sentence 0.'))) throw new TranslationError('refusal');
        if (many) throw new TranslationError('rate_limit');
        return translateAll(req);
      },
      { concurrency: 1, batchSegments: 1, batchChars: 2500 },
    );
    const text = Array.from({ length: 400 }, (_, i) => `Sentence ${i}.`).join(' ');
    await t.session.onSegments([{ seg: 0, text, kind: 'body' }]);
    await settle();
    expect(t.last().error?.kind).toBe('rate_limit');
    many = false;
    t.session.resume();
    await settle();
    expect(t.last()).toMatchObject({ total: 1, declined: 1, running: false, error: null });
    const states = t.sent.flatMap(c => (c.cmd === 'state' ? (c.items as { state: string }[]).map(i => i.state) : []));
    expect(states[states.length - 1]).toBe('declined');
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
    // By the tag its requests went with: the chapter's, made unique to this session.
    expect(t.scheduler.jobs[0].chapterId.startsWith('42:7:zh-Hant#')).toBe(true);
    expect(t.scheduler.cancelled).toContain(t.scheduler.jobs[0].chapterId);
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

  // The page was replaced after the reader had pressed stop: a new session, stopped at once.
  test('stopped before the list comes: shows what the cache has and sends nothing until resume', async () => {
    const first = await setup();
    await first.session.onSegments(segsOf(2));
    await settle();
    const t = await setup(undefined, undefined, { db: first.db });
    t.session.stop();
    await t.session.onSegments(segsOf(4));
    await settle();
    expect(t.requests.length).toBe(0);
    expect(t.last()).toMatchObject({ total: 4, done: 2, stopped: true });
    t.session.resume();
    await settle();
    expect(t.last()).toMatchObject({ total: 4, done: 4, stopped: false });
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

// Past `cap` submits nothing settles any more, so a session that resubmits for ever
// stops there and the test fails on the count instead of hanging.
function counting(inner: Scheduler, cap = 200): Scheduler & { submits: () => number } {
  let submits = 0;
  return {
    ...inner,
    submit(job) {
      submits += 1;
      if (submits > cap) return new Promise<BatchResult>(() => undefined);
      return inner.submit(job);
    },
    submits: () => submits,
  };
}

describe('aborts the session did not cause', () => {
  test('a disposed scheduler fails the paragraphs once instead of resending them for ever', async () => {
    const real = createScheduler({ limits: { concurrency: 1, rpm: Infinity } });
    const scheduler = counting(real);
    const t = await setup(() => new Promise<BatchResult>(() => undefined), undefined, { scheduler });
    await t.session.onSegments(segsOf(5));
    await settle();
    // Two batches out (3 + 2 paragraphs): one in flight, one queued in the scheduler.
    expect(scheduler.submits()).toBe(2);
    real.dispose();
    await settle();
    expect(scheduler.submits()).toBe(2);
    expect(t.last()).toMatchObject({ total: 5, done: 0, failed: 5, running: false, error: null });
    expect(t.states('failed').sort()).toEqual([0, 1, 2, 3, 4]);
    // A retry is refused at once and fails again; nothing goes round.
    t.session.retry(0);
    await settle();
    expect(scheduler.submits()).toBe(3);
    expect(t.last()).toMatchObject({ failed: 5, running: false });
  });

  test('an engine that aborts by itself fails the batch; it is not sent again and again', async () => {
    let calls = 0;
    const t = await setup(() => {
      calls += 1;
      if (calls > 200) return new Promise<BatchResult>(() => undefined);
      throw new TranslationError('aborted');
    });
    await t.session.onSegments(segsOf(5));
    await settle();
    expect(t.requests.length).toBe(2);
    expect(t.last()).toMatchObject({ total: 5, failed: 5, running: false });
  });

  test("a second session of the same chapter does not cancel the first one's requests", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>(r => (release = r));
    const t = await setup(async req => {
      await gate;
      return translateAll(req);
    });
    await t.session.onSegments(segsOf(3));
    await settle();
    expect(t.requests.length).toBe(1);
    const other = createReaderSession(
      { key: KEY, work: WORK },
      {
        adapter: {
          kind: 'openai-compatible',
          model: 'm1',
          translateBatch: async (req: BatchRequest) => translateAll(req),
          testConnection: async () => ({ sample: '', ms: 0 }),
        } as any,
        scheduler: t.scheduler,
        limits: { concurrency: 1, batchSegments: 3, batchChars: 2500 },
        db: t.db,
        providerId: 'p1',
        send: () => undefined,
        onProgress: () => undefined,
        now: () => 1000,
      },
    );
    // Its segment list cancels its own requests, never the first session's.
    await other.onSegments(segsOf(3));
    other.dispose();
    release();
    await settle();
    expect(t.requests.length).toBe(1);
    expect(t.last()).toMatchObject({ total: 3, done: 3, failed: 0 });
  });
});

describe('batches already sent when the session lets go', () => {
  function gated() {
    let release: () => void = () => undefined;
    const gate = new Promise<void>(r => (release = r));
    const reply: Reply = async req => {
      await gate;
      return translateAll(req);
    };
    return { reply, release: () => release() };
  }
  const realScheduler = () => ({ scheduler: createScheduler({ limits: { concurrency: 1, rpm: Infinity } }) });
  const hashOf = (text: string) => segmentHash(text);

  test('leaving the chapter keeps what a sent batch brings back: cached and recorded, not applied', async () => {
    const g = gated();
    const t = await setup(g.reply, undefined, realScheduler());
    await t.session.onSegments(segsOf(3));
    await settle();
    expect(t.requests).toHaveLength(1);
    const appliedBefore = t.sent.filter(c => c.cmd === 'apply').length;
    t.session.dispose();
    g.release();
    await settle();
    const cached = await lookupChapter(t.db, KEY);
    expect([0, 1, 2].map(i => cached.get(hashOf(`Paragraph ${i}.`))?.translation)).toEqual([
      '譯Paragraph 0.',
      '譯Paragraph 1.',
      '譯Paragraph 2.',
    ]);
    const [totals] = await usageTotals(t.db, { since: 0 });
    expect(totals).toMatchObject({ calls: 1, inputTokens: 10, outputTokens: 20 });
    expect(t.sent.filter(c => c.cmd === 'apply').length).toBe(appliedBefore);
  });

  test('a new segment list keeps the old batch; the next opening of the old text is free', async () => {
    const g = gated();
    let first = true;
    const t = await setup(
      async req => {
        if (first) {
          first = false;
          return g.reply(req);
        }
        return translateAll(req);
      },
      undefined,
      realScheduler(),
    );
    await t.session.onSegments([{ seg: 0, text: 'Old text.', kind: 'body' }]);
    await settle();
    await t.session.onSegments([{ seg: 0, text: 'New text.', kind: 'body' }]);
    g.release();
    await settle();
    expect(t.applied().get(0)).toBe('譯New text.');
    const cached = await lookupChapter(t.db, KEY);
    expect(cached.get(hashOf('Old text.'))?.translation).toBe('譯Old text.');
    expect(cached.get(hashOf('New text.'))?.translation).toBe('譯New text.');
  });

  test('a translation stored meanwhile is kept; only part of a long paragraph is not stored', async () => {
    const g = gated();
    const long = 'A sentence that goes on. '.repeat(200).trim();
    const t = await setup(g.reply, { concurrency: 1, batchSegments: 1, batchChars: 2500 }, realScheduler());
    await t.session.onSegments([
      { seg: 0, text: 'Paragraph 0.', kind: 'body' },
      { seg: 1, text: long, kind: 'body' },
    ]);
    await settle();
    await writeTranslations(t.db, KEY, [{ segIndex: 0, hash: hashOf('Paragraph 0.'), translation: '新譯' }], {
      providerId: 'p2',
      model: 'm2',
      promptVersion: PROMPT_VERSION,
      now: 2000,
    });
    t.session.dispose();
    g.release();
    await settle();
    const cached = await lookupChapter(t.db, KEY);
    expect(cached.get(hashOf('Paragraph 0.'))?.translation).toBe('新譯');
    expect(cached.has(hashOf(long))).toBe(false);
  });

  test('a forced retranslation that comes back late replaces only a translation older than it', async () => {
    const g = gated();
    let clock = 1000;
    let gatedOnce = false;
    const t = await setup(
      async req => {
        if (gatedOnce) return translateAll(req);
        gatedOnce = true;
        return g.reply(req);
      },
      undefined,
      { ...realScheduler(), now: () => clock },
    );
    await writeTranslations(t.db, KEY, [{ segIndex: 0, hash: hashOf('Paragraph 0.'), translation: '最舊' }], {
      providerId: 'p0',
      model: 'm0',
      promptVersion: PROMPT_VERSION,
      now: 500,
    });
    gatedOnce = true; // the cached paragraph is applied; nothing is sent yet
    await t.session.onSegments(segsOf(1));
    await settle();
    gatedOnce = false;
    clock = 2000;
    t.session.retranslate(0);
    await settle();
    expect(t.requests).toHaveLength(1);
    t.session.dispose();
    g.release();
    await settle();
    expect((await lookupChapter(t.db, KEY)).get(hashOf('Paragraph 0.'))?.translation).toBe('譯Paragraph 0.');

    // Made after the late batch was sent: kept.
    const g2 = gated();
    let second = false;
    const u = await setup(
      async req => {
        if (second) return translateAll(req);
        second = true;
        return g2.reply(req);
      },
      undefined,
      { ...realScheduler(), now: () => clock },
    );
    await writeTranslations(u.db, KEY, [{ segIndex: 0, hash: hashOf('Paragraph 0.'), translation: '舊' }], {
      providerId: 'p0',
      model: 'm0',
      promptVersion: PROMPT_VERSION,
      now: 500,
    });
    second = true;
    await u.session.onSegments(segsOf(1));
    await settle();
    second = false;
    clock = 2000;
    u.session.retranslate(0);
    await settle();
    u.session.dispose();
    await writeTranslations(u.db, KEY, [{ segIndex: 0, hash: hashOf('Paragraph 0.'), translation: '更新' }], {
      providerId: 'p2',
      model: 'm2',
      promptVersion: PROMPT_VERSION,
      now: 3000,
    });
    g2.release();
    await settle();
    expect((await lookupChapter(u.db, KEY)).get(hashOf('Paragraph 0.'))?.translation).toBe('更新');
  });

  test('a late batch is dated when it was sent, so a batch sent after it replaces it', async () => {
    let clock = 1000;
    const g1 = gated();
    const t = await setup(g1.reply, undefined, { ...realScheduler(), now: () => clock });
    await t.session.onSegments(segsOf(1));
    await settle();
    t.session.dispose(); // sent at 1000, still out
    // It comes back at 1800 and is dated 1000, when it was sent.
    clock = 1800;
    g1.release();
    await settle();
    const rows = await t.db.executeSql('SELECT created_at FROM translation_segment');
    expect(rows[0].rows.item(0).created_at).toBe(1000);
    // A forced batch sent at 1500 replaces it, whenever it comes back.
    await writeTranslations(t.db, KEY, [{ segIndex: 0, hash: hashOf('Paragraph 0.'), translation: '後送' }], {
      providerId: 'p2',
      model: 'm2',
      promptVersion: PROMPT_VERSION,
      now: 2200,
      replaceOlderThan: 1500,
    });
    expect((await lookupChapter(t.db, KEY)).get(hashOf('Paragraph 0.'))?.translation).toBe('後送');
  });

  test('a late batch is not stored after the reader deleted translations', async () => {
    const g = gated();
    const t = await setup(g.reply, undefined, realScheduler());
    await t.session.onSegments(segsOf(2));
    await settle();
    t.session.dispose();
    await deleteWork(t.db, KEY.workId);
    g.release();
    await settle();
    expect((await lookupChapter(t.db, KEY)).size).toBe(0);
    // Still paid for: its usage is recorded.
    expect((await usageTotals(t.db, { since: 0 }))[0]).toMatchObject({ calls: 1 });
  });

  test('stop still aborts: nothing sent back is kept', async () => {
    const g = gated();
    const t = await setup(g.reply, undefined, realScheduler());
    await t.session.onSegments(segsOf(3));
    await settle();
    t.session.stop();
    g.release();
    await settle();
    expect((await lookupChapter(t.db, KEY)).size).toBe(0);
  });
});

// The chapter opened again, its page loaded again, another model chosen, the whole work translated while
// a chapter is read: each time two sessions want the same paragraphs, and each request costs money.
describe('a paragraph that another session has sent', () => {
  // Requests wait until release(); after that they are answered at once.
  function gated() {
    let release: () => void = () => undefined;
    const gate = new Promise<void>(r => (release = r));
    return { release: () => release(), reply: (async req => (await gate, translateAll(req))) as Reply };
  }
  const LIMITS = { concurrency: 2, batchSegments: 3, batchChars: 2500 };
  const scheduler = (concurrency = 2) => createScheduler({ limits: { concurrency, rpm: Infinity } });
  type Setup = Awaited<ReturnType<typeof setup>>;
  const again = (t: Setup, reply?: Reply, extra: Partial<SessionDeps> = {}) =>
    setup(reply, LIMITS, { db: t.db, scheduler: t.scheduler, ...extra });
  const textsSent = (...all: Setup[]) => all.flatMap(t => t.requests.flatMap(r => r.segments.map(s => s.text))).sort();
  const texts = (n: number) => segsOf(n).map(s => s.text).sort();
  // The first session at paragraph `at` has sent what is nearest, and nothing more.
  async function leftAt(at: number, n: number, reply: Reply, s: Scheduler) {
    const t = await setup(reply, { ...LIMITS, concurrency: 1 }, { scheduler: s });
    t.session.onVisible(at, at);
    await t.session.onSegments(segsOf(n));
    await settle();
    return t;
  }

  test('is not sent again when it comes back after the chapter was opened again', async () => {
    const g = gated();
    const first = await leftAt(15, 18, g.reply, scheduler(1));
    expect(textsSent(first)).toEqual(['Paragraph 15.', 'Paragraph 16.', 'Paragraph 17.']);
    first.session.dispose();
    // From the top: its turn has not come yet when the old request ends.
    const second = await again(first);
    await second.session.onSegments(segsOf(18));
    await settle();
    g.release();
    await settle();
    expect(textsSent(first, second)).toEqual(texts(18));
    expect(second.applied().size).toBe(18);
    expect(second.last()).toMatchObject({ total: 18, done: 18, running: false });
  });

  // The engine in use here may not be able to read the work at all, and what comes costs nothing.
  test('is shown also while the reader is asked, until nothing is left to ask', async () => {
    const come: (() => void)[] = [];
    const job = await leftAt(0, 6, req => new Promise(r => come.push(() => r(translateAll(req)))), scheduler(1));
    const reader = await again(job, undefined, { providerId: 'p2', scheduler: scheduler(), approve: () => false });
    await reader.session.onSegments(segsOf(6));
    for (const now of [{ done: 3, approval: expect.anything() }, { done: 6, approval: null }]) {
      come.shift()!();
      await settle();
      expect(reader.last()).toMatchObject({ ...now, running: false });
    }
    expect(reader.requests).toHaveLength(0);
  });

  test('is not asked about when the chapter goes on after it has come', async () => {
    const g = gated();
    const job = await leftAt(0, 6, g.reply, scheduler(1));
    const reader = await again(job, undefined, { providerId: 'p2', scheduler: scheduler(), approve: () => false });
    await reader.session.onSegments(segsOf(6));
    reader.session.stop();
    g.release();
    await settle();
    reader.session.resume();
    await settle();
    expect(reader.last()).toMatchObject({ done: 6, approval: null, running: false });
  });

  // Who chooses another one while the first is slow wants to see what that makes of the page.
  test.each([[{ providerId: 'p2' }], [{ adapter: 'm2' }]])('is sent at once when the reader has chosen another provider or model', async other => {
    const g = gated();
    const first = await leftAt(0, 3, g.reply, scheduler());
    first.session.dispose();
    const t = await setup();
    const adapter = { kind: 'openai-compatible', model: 'm2', translateBatch: async (r: BatchRequest) => (t.requests.push(r), translateAll(r)) };
    const second = await again(first, undefined, { scheduler: scheduler(), ...('adapter' in other ? { adapter: adapter as any } : other) });
    await second.session.onSegments(segsOf(3));
    await settle();
    expect(second.last()).toMatchObject({ done: 3, running: false });
    g.release();
  });

  test('looks like one that is sent here, while it is waited for', async () => {
    const waiting = (t: Setup) => {
      const shown = new Map<number, string>();
      for (const c of t.sent) for (const i of c.items) shown.set(i.seg, c.cmd === 'apply' ? 'text' : (i as { state: string }).state);
      return [...shown].filter(([, state]) => state === 'waiting').map(([seg]) => seg).sort();
    };
    let fail: () => void = () => undefined;
    const failing = new Promise<never>((_, reject) => (fail = () => reject(new TranslationError('bad_output'))));
    const first = await leftAt(0, 6, () => failing, scheduler(1));
    first.session.dispose();
    const g = gated();
    const second = await setup(g.reply, { ...LIMITS, concurrency: 1 }, { db: first.db, scheduler: first.scheduler });
    await second.session.onSegments(segsOf(12));
    await settle();
    // Three are waited for, six are sent, three are left.
    expect(second.requests.length).toBe(0);
    expect(waiting(second)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    second.session.stop();
    await settle();
    expect(waiting(second)).toEqual([]);
    second.session.resume();
    await settle();
    expect(waiting(second)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    // The page of one that has nothing out itself is loaded again, without any line.
    const third = await again(first);
    for (let i = 0; i < 2; i++) {
      third.sent.length = 0;
      await third.session.onSegments(segsOf(3));
      await settle();
      expect(waiting(third)).toEqual([0, 1, 2]);
    }
    third.session.dispose();
    // Nothing comes: they are in the queue again, and the six before them.
    fail();
    await settle();
    expect(waiting(second)).toEqual([3, 4, 5, 6, 7, 8]);
    g.release();
    await settle();
    expect(second.last()).toMatchObject({ done: 12, running: false });
    expect(waiting(second)).toEqual([]);
  });

  test('is waited for when a new batch would have only some of the old one, also on another queue', async () => {
    const g = gated();
    const first = await leftAt(3, 9, g.reply, scheduler(1));
    first.session.dispose();
    const second = await again(first, undefined, { scheduler: scheduler() });
    second.session.onVisible(4, 5);
    await second.session.onSegments(segsOf(9));
    await settle();
    expect(second.last()).toMatchObject({ total: 9, done: 6, running: true });
    g.release();
    await settle();
    expect(textsSent(first, second)).toEqual(texts(9));
    expect(second.last()).toMatchObject({ total: 9, done: 9, running: false });
  });

  test('comes from the job that translates the whole work, and the other way round', async () => {
    const g = gated();
    const s = scheduler(1);
    const job = await setup(g.reply, LIMITS, { scheduler: s, priorityBase: 1_000_000, tagPrefix: 'job:' });
    await job.session.onSegments(segsOf(12));
    await settle();
    // One batch is out, three are queued behind what the reader needs.
    const reader = await again(job, g.reply);
    reader.session.onVisible(6, 6);
    await reader.session.onSegments(segsOf(12));
    await settle();
    g.release();
    await settle();
    expect(textsSent(job, reader)).toEqual(texts(12));
    expect(job.last()).toMatchObject({ done: 12, running: false });
    expect(reader.last()).toMatchObject({ done: 12, running: false });
  });

  test('is not sent again when it came while the turn of its request had not come', async () => {
    const g = gated();
    const slow = await setup(g.reply, { ...LIMITS, concurrency: 1 }, { scheduler: scheduler(1) });
    await slow.session.onSegments(segsOf(9)); // three are out, three wait for their turn, three are queued
    await settle();
    const fast = await again(slow, undefined, { scheduler: scheduler(1) });
    await fast.session.onSegments(segsOf(9));
    await settle();
    g.release();
    await settle();
    expect(textsSent(slow, fast)).toEqual(texts(9));
    for (const t of [slow, fast]) expect(t.last()).toMatchObject({ done: 9, running: false });
  });

  // Only whole paragraphs are stored, and a long one is sent in parts.
  const LONG = Array.from({ length: 400 }, (_, i) => `Sentence ${i}.`).join(' ');
  test.each([
    ['opened again', 2, {}, 0, {}],
    ['opened again when the first part had come', 1, {}, 1, {}],
    ['opened again with other instructions', 2, { instructions: 'Short.' }, 3, {}],
    ['but not from another provider', 2, {}, 3, { providerId: 'p2' }],
  ])('comes in parts too: %s', async (_, concurrency, extraInput, sentAgain, other: Partial<SessionDeps>) => {
    const parts = splitLongText(LONG);
    expect(parts).toHaveLength(3);
    const gates: (() => void)[] = [];
    const slow: Reply = req => new Promise(come => gates.push(() => come(translateAll(req))));
    const limits = { ...LIMITS, concurrency };
    const first = await setup(slow, limits, { scheduler: scheduler(3) });
    await first.session.onSegments([{ seg: 0, text: LONG, kind: 'body' }]);
    await settle();
    if (sentAgain === 1) {
      gates.shift()!();
      await settle();
    }
    first.session.dispose();
    // One part of it is not sent yet when the others come.
    const second = await setup(slow, { ...limits, concurrency: 1 }, { db: first.db, scheduler: first.scheduler, ...other }, extraInput);
    await second.session.onSegments([{ seg: 0, text: LONG, kind: 'body' }]);
    await settle();
    while (gates.length) {
      gates.shift()!();
      await settle();
    }
    expect(second.last()).toMatchObject({ done: 1, running: false });
    expect(second.applied().get(0)).toBe(parts.map(p => `譯${p}`).join(''));
    expect((await lookupChapter(first.db, KEY)).get(segmentHash(LONG))?.translation).toBe(second.applied().get(0));
    expect(second.requests).toHaveLength(sentAgain);
  });

  test('comes in parts also before the page has sent its list', async () => {
    const g = gated();
    const first = await setup(g.reply, { ...LIMITS, concurrency: 1 }, { scheduler: scheduler(3) });
    await first.session.onSegments([{ seg: 0, text: LONG, kind: 'body' }]);
    await settle();
    expect(first.requests).toHaveLength(2);
    first.session.dispose();
    const second = await again(first);
    g.release();
    await settle();
    await second.session.onSegments([{ seg: 0, text: LONG, kind: 'body' }]);
    await settle();
    expect(second.requests).toHaveLength(1);
    expect(second.applied().get(0)).toBe(splitLongText(LONG).map(p => `譯${p}`).join(''));
  });

  test.each([
    ['the phone is full', (t: Setup) => { t.db.sqlBatch = async () => { throw new Error('database or disk is full'); }; }],
    ['the translations were deleted meanwhile', (t: Setup) => deleteWork(t.db, 42)],
  ])('is shown also when it is not in the cache: %s', async (_, happens) => {
    const g = gated();
    const first = await leftAt(0, 3, g.reply, scheduler());
    first.session.dispose();
    await happens(first);
    const second = await again(first);
    await second.session.onSegments(segsOf(3));
    await settle();
    g.release();
    await settle();
    expect(textsSent(first, second)).toEqual(texts(3));
    expect(second.last()).toMatchObject({ done: 3, running: false });
  });

  test('is kept when the reader leaves while it is being stored', async () => {
    const t = await setup(undefined, LIMITS, { scheduler: scheduler() });
    const { executeSql } = t.db;
    t.db.executeSql = async (sql, args) => {
      if (/INSERT INTO translation_usage/.test(sql)) t.session.dispose();
      return executeSql.call(t.db, sql, args);
    };
    await t.session.onSegments(segsOf(3));
    await settle();
    expect(t.requests).toHaveLength(1);
    expect((await lookupChapter(t.db, KEY)).size).toBe(3);
    expect((await usageTotals(t.db, { since: 0 }))[0]).toMatchObject({ calls: 1 });
  });

  test('is waited for also under the id that the only chapter of a work had before the second came', async () => {
    const g = gated();
    const first = await setup(g.reply, LIMITS, { scheduler: scheduler() }, { key: chapterKey(42, -42, 'zh-Hant') });
    await first.session.onSegments(segsOf(3));
    await settle();
    nameOnly(42, KEY.chapterId);
    const second = await again(first, g.reply);
    await second.session.onSegments(segsOf(6));
    await settle();
    g.release();
    await settle();
    expect(textsSent(first, second)).toEqual(texts(6));
    expect([first.last(), second.last()]).toMatchObject([{ done: 3, running: false }, { done: 6, running: false }]);
    forgetNames();
  });

  test('is not waited for in another chapter', async () => {
    const first = await leftAt(0, 3, gated().reply, scheduler());
    const second = await setup(undefined, LIMITS, { db: first.db, scheduler: first.scheduler }, { key: chapterKey(42, 8, 'zh-Hant') });
    await second.session.onSegments(segsOf(3));
    await settle();
    expect(second.last()).toMatchObject({ done: 3, running: false });
    first.session.stop();
  });

  test('is waited for by two sessions that have it in a request that waits for its turn', async () => {
    const g = gated();
    const s = scheduler(1);
    const busy = await setup(g.reply, LIMITS, { scheduler: s });
    await busy.session.onSegments([{ seg: 0, text: 'Something else.', kind: 'body' }]);
    await settle();
    const [one, two] = [await again(busy, g.reply), await again(busy, g.reply)];
    await one.session.onSegments(segsOf(3));
    await two.session.onSegments(segsOf(3));
    // Sent by a third, on another queue, before the turn of theirs has come.
    const third = await again(busy, g.reply, { scheduler: scheduler() });
    await third.session.onSegments(segsOf(3));
    await settle();
    g.release();
    await settle();
    expect(textsSent(one, two, third)).toEqual(texts(3));
    for (const t of [one, two, third]) expect(t.last()).toMatchObject({ done: 3, failed: 0, running: false });
  });

  test('is sent when the first request failed, was stopped, or never ended', async () => {
    // Failed.
    let fail: () => void = () => undefined;
    const failing = new Promise<never>((_, reject) => (fail = () => reject(new TranslationError('bad_output'))));
    let t = await leftAt(0, 3, () => failing, scheduler(1));
    t.session.dispose();
    let second = await again(t);
    await second.session.onSegments(segsOf(3));
    await settle();
    expect(second.requests).toHaveLength(0);
    fail();
    await settle();
    expect(second.last()).toMatchObject({ done: 3, running: false });

    // Stopped, while the other goes on.
    t = await leftAt(0, 3, gated().reply, scheduler(2));
    second = await again(t);
    await second.session.onSegments(segsOf(3));
    await settle();
    expect(second.requests).toHaveLength(0);
    t.session.stop();
    await settle();
    expect(second.last()).toMatchObject({ done: 3, running: false });

    // An engine that does not hear that its time is up.
    const timers: (() => void)[] = [];
    const s = createScheduler({
      limits: { concurrency: 1, rpm: Infinity },
      setTimer: (fn, ms) => (ms > 10_000 ? timers.push(fn) : setTimeout(fn, ms)),
      clearTimer: () => undefined,
    });
    t = await leftAt(0, 3, () => new Promise(() => undefined), s);
    t.session.dispose();
    second = await again(t);
    await second.session.onSegments(segsOf(3));
    await settle();
    timers[0]();
    await settle();
    expect(second.last()).toMatchObject({ done: 3, running: false });
  });

  test('is sent all the same when the reader asks for a new translation of it', async () => {
    const g = gated();
    const first = await setup(undefined, LIMITS, { scheduler: scheduler() });
    await first.session.onSegments(segsOf(1));
    await settle();
    const late = await again(first, g.reply, { scheduler: scheduler() });
    await late.session.onSegments(segsOf(1));
    late.session.retranslate(0);
    await settle();
    first.session.retranslate(0);
    await settle();
    expect(first.requests).toHaveLength(2);
    g.release();
    await settle();
    expect(late.last()).toMatchObject({ done: 1, running: false });
  });

  // The job and the reader, on one queue and on two. The waits between the attempts are left out.
  const quick = (timeLimits = false) =>
    createScheduler({
      limits: { concurrency: 2, rpm: Infinity },
      setTimer: (fn, ms) => (!timeLimits && ms > 30_000 && ms < 31_000 ? undefined : setTimeout(fn, 0)),
    });
  const atRest = async (...all: Setup[]) => {
    for (let i = 0; i < 1000 && all.some(t => t.last().running); i++) await new Promise(r => setTimeout(r, 1));
    await settle();
  };
  const FAILS: [string, number, (() => TranslationError) | null][] = [
    ['the network is gone', 3, () => new TranslationError('network')],
    ['the provider is overloaded', 3, () => new TranslationError('overloaded')],
    ['the provider never answers', 3, null],
    ['the provider wants a pause', 6, () => new TranslationError('rate_limit')],
    ['the provider refuses the text', 2, () => new TranslationError('refusal')],
    ['the answers are no use', 4, () => new TranslationError('bad_output')],
    ['the account is empty', 1, () => new TranslationError('payment')],
  ];
  test.each(FAILS.flatMap(([what, times, error]) => [1, 2].map(queues => [what, queues, times, error] as const)))(
    'is tried no more often by two than by each alone when %s (queues: %i)',
    async (_, queues, times, error) => {
      const refuse: Reply = async () => {
        await new Promise(r => error && setImmediate(r));
        throw error!();
      };
      const tried = async (...all: Setup[]) => {
        for (const t of all) await t.session.onSegments(segsOf(4));
        await atRest(...all);
        for (const t of all) expect([t.last().running, t.last().done]).toEqual([false, 0]);
        // How often each sent the paragraph that it sent most often.
        return all.map(t => Math.max(0, ...texts(4).map(text => textsSent(t).filter(sent => sent === text).length)));
      };
      expect(await tried(await setup(refuse, LIMITS, { scheduler: quick(!error) }))).toEqual([times]);
      const job = await setup(refuse, LIMITS, { scheduler: quick(!error), priorityBase: 1_000_000, tagPrefix: 'job:' });
      const both = await tried(job, await again(job, refuse, queues === 2 ? { scheduler: quick(!error) } : {}));
      for (const n of both) expect(n).toBeLessThanOrEqual(times);
    },
  );

  test('has all its attempts again after Retry, and after a stop', async () => {
    let onTry: () => void = () => undefined;
    const t = await setup(
      async () => {
        onTry();
        throw new TranslationError('network');
      },
      LIMITS,
      { scheduler: quick() },
    );
    const ends = async () => {
      await atRest(t);
      return [t.last().failed, t.requests.length];
    };
    await t.session.onSegments(segsOf(1));
    expect(await ends()).toEqual([1, 3]);
    t.session.retry(0);
    expect(await ends()).toEqual([1, 6]);
    onTry = () => t.requests.length === 8 && t.session.stop();
    t.session.retry(0);
    expect(await ends()).toEqual([0, 8]);
    t.session.resume();
    expect(await ends()).toEqual([1, 11]);
  });

  test('is waited for while the second attempt is out, also when the first one ends late', async () => {
    const answers: { fail: () => void; come: () => void }[] = [];
    let timeIsUp: () => void = () => undefined;
    const s = createScheduler({
      limits: { concurrency: 1, rpm: Infinity },
      setTimer: (fn, ms) => (ms < 5_000 ? setTimeout(fn, 0) : void (timeIsUp = fn)),
      clearTimer: () => undefined,
    });
    const first = await setup(
      req => new Promise((come, fail) => answers.push({ come: () => come(translateAll(req)), fail: () => fail(new Error('late')) })),
      LIMITS,
      { scheduler: s },
    );
    await first.session.onSegments(segsOf(3));
    await settle();
    timeIsUp();
    for (let i = 0; i < 100 && answers.length < 2; i++) await settle();
    const second = await again(first, undefined, { scheduler: scheduler() });
    await second.session.onSegments(segsOf(3));
    answers[0].fail();
    await settle();
    expect(second.requests).toHaveLength(0);
    answers[1].come();
    await settle();
    expect(second.requests).toHaveLength(0);
    for (const t of [first, second]) expect(t.last()).toMatchObject({ done: 3, failed: 0, running: false });
  });

  test('is taken from the other one that comes through while the first waits for its next attempt', async () => {
    let next: () => void = () => undefined;
    const s = createScheduler({
      limits: { concurrency: 2, rpm: Infinity },
      setTimer: (fn, ms) => (ms < 5_000 ? (next = fn) : undefined),
    });
    let refuse = true;
    const first = await setup(
      async req => {
        if (refuse) throw new TranslationError('network');
        return translateAll(req);
      },
      LIMITS,
      { scheduler: s },
    );
    await first.session.onSegments(segsOf(3));
    await settle();
    const second = await again(first, undefined, { scheduler: scheduler(), providerId: 'p2' });
    await second.session.onSegments(segsOf(3));
    await settle();
    refuse = false;
    next();
    await settle();
    expect(textsSent(first, second).length).toBe(6); // the one that failed, and one that came
    for (const t of [first, second]) expect(t.last()).toMatchObject({ done: 3, failed: 0, running: false });
  });

  // It was asked for by hand, and nothing on the page would say what it waits for.
  test('is not sent a second time when the reader has all failed ones tried again', async () => {
    let online = false;
    const g = gated();
    const reader = await setup(
      req => {
        if (!online) throw new TranslationError('network');
        return translateAll(req);
      },
      LIMITS,
      { scheduler: quick() },
    );
    await reader.session.onSegments(segsOf(3));
    await atRest(reader);
    reader.session.retry(0);
    await atRest(reader);
    expect(reader.last()).toMatchObject({ failed: 3, running: false });
    const job = await again(reader, g.reply, { scheduler: scheduler(), tagPrefix: 'job:' });
    await job.session.onSegments(segsOf(3));
    await settle();
    expect(job.requests).toHaveLength(1);
    online = true;
    reader.requests.length = 0;
    reader.session.retryFailed();
    await settle();
    g.release();
    await atRest(reader);
    expect(reader.last()).toMatchObject({ done: 3, failed: 0 });
    expect(reader.requests).toHaveLength(0);
  });

  test('is sent at once when the reader taps Retry under it', async () => {
    let refuse = true;
    const g = gated();
    const reader = await setup(
      async req => {
        if (refuse) throw new TranslationError('content_filter');
        return translateAll(req);
      },
      { ...LIMITS, batchSegments: 1 },
      { scheduler: scheduler() },
    );
    await reader.session.onSegments(segsOf(1));
    await settle();
    expect(reader.last()).toMatchObject({ declined: 1 });
    const job = await again(reader, g.reply, { scheduler: scheduler(), tagPrefix: 'job:' });
    await job.session.onSegments(segsOf(1));
    await settle();
    expect(job.requests).toHaveLength(1);
    refuse = false;
    reader.session.retry(0);
    await settle();
    expect(reader.last()).toMatchObject({ done: 1, running: false });
    g.release();
    await settle();
    expect(job.last()).toMatchObject({ done: 1, running: false });
    expect(reader.requests).toHaveLength(2);
  });

  // Its translation is made with "Harry" left as it is, and the glossary has a name for him by now.
  const NAMES: GlossaryEntry[] = [{ id: 1, glossaryId: 1, source: 'Harry', target: '哈利', kind: 'name', caseSensitive: true, note: null }];
  const named = (rev: number) => ({ glossary: { entries: NAMES, rev } });
  async function outdated(reply?: Reply) {
    const db = nodeDb();
    await migrateCache(db);
    await writeTranslations(db, KEY, [
      { segIndex: 0, hash: segmentHash('Harry laughed.'), translation: '舊', glossaryRev: null },
    ], { providerId: 'p1', model: 'm1', promptVersion: PROMPT_VERSION, now: 1 });
    const s = scheduler();
    const open = async (answer?: Reply, rev = 1) => {
      const t = await setup(answer, LIMITS, { db, scheduler: s }, named(rev));
      await t.session.onSegments([{ seg: 0, text: 'Harry laughed.', kind: 'body' }]);
      await settle();
      expect(t.last()).toMatchObject({ done: 1, stale: 1 });
      return t;
    };
    const first = await open(reply);
    first.session.retranslate(0);
    await settle();
    expect(first.requests).toHaveLength(1);
    first.session.dispose();
    return { open };
  }

  test('is waited for when the outdated ones are to be translated again, or shown if it has come', async () => {
    for (const early of [true, false]) {
      const g = gated();
      const { open } = await outdated(g.reply);
      const second = await open();
      if (early) g.release();
      await settle();
      second.session.retranslateStale();
      await settle();
      if (!early) expect(second.last()).toMatchObject({ running: true });
      g.release();
      await settle();
      expect(second.requests).toHaveLength(0);
      expect(second.applied().get(0)).toBe('譯Harry laughed.');
      expect(second.last()).toMatchObject({ done: 1, stale: 0, running: false });
    }
  });

  test('is waited for also by the retry of outdated ones that have failed', async () => {
    const g = gated();
    const { open } = await outdated(g.reply);
    const second = await open(async () => { throw new TranslationError('bad_output'); }, 2);
    second.session.retranslateStale();
    await settle();
    expect(second.last()).toMatchObject({ failed: 1 });
    const third = await open(g.reply, 2);
    third.session.retranslateStale();
    await settle();
    expect(third.requests).toHaveLength(1);
    second.requests.length = 0;
    second.session.retryFailed();
    await settle();
    g.release();
    await settle();
    expect(second.requests).toHaveLength(0);
    expect(second.last()).toMatchObject({ done: 1, failed: 0, running: false });
  });

  test('is not waited for there, nor taken, when it was sent with another glossary', async () => {
    for (const early of [true, false]) {
      const g = gated();
      const { open } = await outdated(g.reply);
      const second = await open();
      if (early) g.release();
      await settle();
      second.session.setGlossary({ entries: [{ ...NAMES[0], target: '哈里' }], rev: 2 });
      second.session.retranslateStale();
      await settle();
      expect(second.requests).toHaveLength(1);
      g.release();
      await settle();
      expect(second.last()).toMatchObject({ done: 1, stale: 0, running: false });
    }
  });

  test('is not taken from an older request when a new translation of the chapter was asked for', async () => {
    const g = gated();
    const first = await leftAt(9, 12, g.reply, scheduler(1));
    const second = await setup(undefined, { ...LIMITS, concurrency: 1 }, { db: first.db, scheduler: scheduler(1) });
    await second.session.onSegments(segsOf(12));
    second.session.retranslateChapter();
    g.release();
    await settle();
    expect(new Set(textsSent(second))).toEqual(new Set(texts(12)));
    expect(second.last()).toMatchObject({ done: 12, running: false });
  });

  test('a stop, and the question about the cost, hold also while one is waited for', async () => {
    const g = gated();
    const first = await leftAt(0, 6, g.reply, scheduler(1));
    first.session.dispose();
    const second = await again(first, undefined, { approve: () => false });
    await second.session.onSegments(segsOf(6));
    second.session.approve();
    second.session.stop();
    g.release();
    await settle();
    expect(second.requests).toHaveLength(0);
    second.session.resume();
    await settle();
    second.session.approve();
    await settle();
    expect(textsSent(first, second)).toEqual(texts(6));
    expect(second.last()).toMatchObject({ done: 6, stopped: false, running: false });
  });
});

describe('glossary (section 11)', () => {
  const entries: GlossaryEntry[] = [
    { id: 1, glossaryId: 5, source: 'Harry', target: '哈利', kind: 'name', caseSensitive: true, note: null },
    { id: 2, glossaryId: 5, source: 'Hogwarts', target: '霍格沃茨', kind: 'name', caseSensitive: true, note: null },
    { id: 3, glossaryId: 6, source: 'portkey', target: '门钥匙', kind: 'term', caseSensitive: false, note: null },
  ];
  const texts = ['Harry smiled.', 'They reached Hogwarts by portkey.', 'Nothing here.'];
  const done: Record<string, string> = {
    'Harry smiled.': '哈利笑了。',
    'They reached Hogwarts by portkey.': '他們用門鑰匙到了學校。',
    'Nothing here.': '這裡沒有。',
  };
  const reply: Reply = req => ({
    translations: new Map(req.segments.map(s => [s.index, done[s.text]])),
    finish: 'complete',
    model: 'm1',
    usage: { inputTokens: 10, outputTokens: 20 },
  });

  test('sends the batch terms, records the revision and counts names the translation missed', async () => {
    const checks: Map<number, TermCheck>[] = [];
    const t = await setup(
      reply,
      undefined,
      { onTermCheck: c => checks.push(c) },
      { glossary: { entries, rev: 3 } },
    );
    await t.session.onSegments(texts.map((text, seg) => ({ seg, text, kind: 'body' })));
    await settle();
    expect(t.requests[0].terms.map(h => h.source)).toEqual(['Hogwarts', 'portkey', 'Harry']);
    expect(checks).toEqual([new Map([[5, { checked: 2, missed: 1 }]])]);
    const cached = await lookupChapter(t.db, KEY);
    expect(cached.get(segmentHash('Harry smiled.'))).toMatchObject({
      glossaryRev: paragraphGlossaryKey('Harry smiled.', entries, 'openai-compatible'),
    });
    expect(cached.get(segmentHash('Nothing here.'))).toMatchObject({ glossaryRev: null });
  });

  test('a new glossary applies to the batches sent after it', async () => {
    const t = await setup(reply, { concurrency: 1, batchSegments: 1, batchChars: 2500 }, {}, { glossary: { entries: [], rev: 1 } });
    await t.session.onSegments([{ seg: 0, text: texts[0], kind: 'body' }]);
    await settle();
    t.session.setGlossary({ entries, rev: 2 });
    await t.session.onSegments(texts.map((text, seg) => ({ seg, text, kind: 'body' })));
    await settle();
    expect(t.requests[0].terms).toEqual([]);
    expect(t.requests.slice(1).flatMap(r => r.terms.map(h => h.source))).toEqual(['Hogwarts', 'portkey']);
    const cached = await lookupChapter(t.db, KEY);
    expect(cached.get(segmentHash(texts[0]))).toMatchObject({ glossaryRev: null });
    expect(cached.get(segmentHash(texts[1]))).toMatchObject({
      glossaryRev: paragraphGlossaryKey(texts[1], entries, 'openai-compatible'),
    });
  });

  test('paragraphs translated with other glossary terms are marked stale and retranslated', async () => {
    const meta = { providerId: 'p0', model: 'm0', promptVersion: PROMPT_VERSION, now: 1 };
    const t0 = await setup(reply, undefined, {}, { glossary: { entries, rev: 1 } });
    // Paragraph 0 was translated before "Harry" was in the glossary; 1 with it; 2 has no terms.
    await writeTranslations(t0.db, KEY, [
      { segIndex: 0, hash: segmentHash(texts[0]), translation: '舊0', glossaryRev: null },
      { segIndex: 1, hash: segmentHash(texts[1]), translation: '舊1', glossaryRev: paragraphGlossaryKey(texts[1], entries, 'openai-compatible') },
      { segIndex: 2, hash: segmentHash(texts[2]), translation: '舊2', glossaryRev: null },
    ], meta);
    await t0.session.onSegments(texts.map((text, seg) => ({ seg, text, kind: 'body' })));
    await settle();
    expect(t0.states('stale')).toEqual([0]);
    expect(t0.last()).toMatchObject({ done: 3, stale: 1 });
    expect(t0.requests).toEqual([]);

    // Dropping "Harry" from the glossary makes paragraph 0 current again.
    t0.session.setGlossary({ entries: entries.slice(1), rev: 2 });
    expect(t0.states('none')).toContain(0);
    expect(t0.last()).toMatchObject({ stale: 0 });
    t0.session.setGlossary({ entries, rev: 3 });
    expect(t0.last()).toMatchObject({ stale: 1 });

    t0.session.retranslateStale();
    await settle();
    expect(t0.requests.flatMap(r => r.segments.map(s => s.text))).toEqual([texts[0]]);
    expect(t0.applied().get(0)).toBe('哈利笑了。');
    expect(t0.last()).toMatchObject({ done: 3, stale: 0 });
  });

  test('an older prompt counts as stale without a chip; engines without a glossary never are', async () => {
    const t = await setup(reply, undefined, {}, { glossary: { entries, rev: 1 } });
    await writeTranslations(t.db, KEY, [{ segIndex: 0, hash: segmentHash(texts[2]), translation: '舊', glossaryRev: null }], {
      providerId: 'p0', model: 'm0', promptVersion: PROMPT_VERSION - 1, now: 1,
    });
    await t.session.onSegments([{ seg: 0, text: texts[2], kind: 'body' }]);
    await settle();
    expect(t.states('stale')).toEqual([]);
    expect(t.last()).toMatchObject({ stale: 1 });
    expect(paragraphGlossaryKey(texts[0], entries, 'on-device')).toBeNull();
    expect(paragraphGlossaryKey(texts[1], entries, 'deepl')).toBe(paragraphGlossaryKey(texts[1], entries, 'anthropic'));
  });

  test('with an engine that takes no terms nothing is glossary-stale', async () => {
    const onDevice = { kind: 'on-device', model: 'mlkit', translateBatch: async (r: BatchRequest) => reply(r), testConnection: async () => ({ sample: '', ms: 0 }) };
    const t = await setup(reply, undefined, { adapter: onDevice as any }, { glossary: { entries, rev: 1 } });
    await writeTranslations(t.db, KEY, [
      { segIndex: 0, hash: segmentHash(texts[0]), translation: '舊', glossaryRev: 'other' },
    ], { providerId: 'p0', model: 'm0', promptVersion: PROMPT_VERSION, now: 1 });
    await t.session.onSegments([{ seg: 0, text: texts[0], kind: 'body' }]);
    await settle();
    expect(t.states('stale')).toEqual([]);
    expect(t.last()).toMatchObject({ stale: 0 });
  });

  test('without a glossary nothing is listed and no revision is stored', async () => {
    const t = await setup(reply);
    await t.session.onSegments(texts.map((text, seg) => ({ seg, text, kind: 'body' })));
    await settle();
    expect(t.requests[0].terms).toEqual([]);
    expect((await lookupChapter(t.db, KEY)).get(segmentHash('Harry smiled.'))).toMatchObject({ glossaryRev: null });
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

describe('approval gate (design 10)', () => {
  // 'Paragraph N.' is 12 characters for N < 10.
  function asker(answer: () => boolean = () => false) {
    const asks: PendingWork[] = [];
    const approve = (p: PendingWork) => {
      asks.push(p);
      return answer();
    };
    return { asks, approve };
  }

  test('waits and sends nothing while the dep says no; approve() sends', async () => {
    const a = asker();
    const t = await setup(translateAll, undefined, { approve: a.approve });
    await t.session.onSegments(segsOf(3));
    await settle();
    expect(a.asks).toEqual([{ chars: 36, segments: 3 }]);
    expect(t.requests.length).toBe(0);
    expect(t.sent.filter(c => c.cmd === 'state')).toEqual([]);
    expect(t.last()).toMatchObject({ total: 3, done: 0, running: false, stopped: false, approval: { chars: 36, segments: 3 } });
    t.session.approve();
    await settle();
    expect(t.last()).toMatchObject({ total: 3, done: 3, running: false, approval: null });
    expect(a.asks.length).toBe(1);
  });

  test('a dep that says yes sends at once; approve() with nothing waiting is a no-op', async () => {
    const a = asker(() => true);
    const t = await setup(translateAll, undefined, { approve: a.approve });
    t.session.approve();
    expect(t.progress.length).toBe(0);
    await t.session.onSegments(segsOf(2));
    await settle();
    expect(a.asks.length).toBe(1);
    expect(t.last()).toMatchObject({ done: 2, approval: null });
    t.session.approve();
    await settle();
    expect(t.requests.length).toBe(1);
  });

  test('cached paragraphs are not counted; a fully cached chapter never asks', async () => {
    const a = asker();
    const t = await setup(translateAll, undefined, { approve: a.approve });
    const meta = { providerId: 'p0', model: 'm0', promptVersion: 1, now: 1 };
    await writeTranslations(t.db, KEY, [{ segIndex: 1, hash: segmentHash('Paragraph 1.'), translation: '舊譯' }], meta);
    await t.session.onSegments(segsOf(3));
    await settle();
    expect(a.asks).toEqual([{ chars: 24, segments: 2 }]);
    expect(t.applied()).toEqual(new Map([[1, '舊譯']]));

    const b = asker();
    const u = await setup(translateAll, undefined, { approve: b.approve });
    await writeTranslations(
      u.db,
      KEY,
      segsOf(2).map(s => ({ segIndex: s.seg, hash: segmentHash(s.text), translation: '舊譯' })),
      meta,
    );
    await u.session.onSegments(segsOf(2));
    await settle();
    expect(b.asks).toEqual([]);
    expect(u.last()).toMatchObject({ total: 2, done: 2, approval: null });
  });

  test('stop while waiting clears the wait; resume asks again', async () => {
    let answer = false;
    const a = asker(() => answer);
    const t = await setup(translateAll, undefined, { approve: a.approve });
    await t.session.onSegments(segsOf(2));
    await settle();
    t.session.stop();
    expect(t.last()).toMatchObject({ stopped: true, running: false, approval: null, done: 0 });
    t.session.approve(); // nothing waits any more
    await settle();
    expect(t.requests.length).toBe(0);
    t.session.resume();
    await settle();
    expect(a.asks.length).toBe(2);
    expect(t.last()).toMatchObject({ stopped: false, approval: { chars: 24, segments: 2 } });
    expect(t.requests.length).toBe(0);
    answer = true;
    t.session.stop();
    t.session.resume();
    await settle();
    expect(a.asks.length).toBe(3);
    expect(t.last()).toMatchObject({ done: 2, approval: null });
  });

  // One question can come after another: first about the author's wish, then about the cost.
  test('ask() offers what waits once more, and only a yes sends it', async () => {
    let answer = false;
    const a = asker(() => answer);
    const t = await setup(translateAll, undefined, { approve: a.approve });
    await t.session.onSegments(segsOf(3));
    await settle();
    t.session.ask();
    await settle();
    expect(a.asks).toEqual([{ chars: 36, segments: 3 }, { chars: 36, segments: 3 }]);
    expect(t.requests).toHaveLength(0);
    expect(t.last()).toMatchObject({ running: false, approval: { chars: 36, segments: 3 } });
    answer = true;
    t.session.ask();
    t.session.ask();
    await settle();
    expect(a.asks).toHaveLength(3);
    expect(t.requests.flatMap(r => r.segments)).toHaveLength(3);
    expect(t.last()).toMatchObject({ done: 3, approval: null, running: false });
    // As after approve(): the rest of the chapter is not asked about again.
    t.session.retranslate(0);
    t.session.stop();
    t.session.resume();
    await settle();
    expect(a.asks).toHaveLength(3);
  });

  test('ask() does nothing where nothing waits: before the list, after a stop, after the end', async () => {
    const a = asker();
    const t = await setup(translateAll, undefined, { approve: a.approve });
    t.session.ask();
    expect(t.progress).toHaveLength(0);
    await t.session.onSegments(segsOf(2));
    await settle();
    t.session.stop();
    t.session.ask();
    expect(t.last()).toMatchObject({ stopped: true, approval: null });
    t.session.resume();
    expect(a.asks).toHaveLength(2);
    t.session.dispose();
    t.session.ask();
    await settle();
    expect(a.asks).toHaveLength(2);
    expect(t.requests).toHaveLength(0);
  });

  test('ask() leaves an error as it is; going on after it asks', async () => {
    const a = asker();
    const t = await setup(async () => { throw new TranslationError('auth'); }, undefined, { approve: a.approve });
    await writeTranslations(t.db, KEY, [{ segIndex: 0, hash: segmentHash('Paragraph 0.'), translation: '舊譯' }], {
      providerId: 'p1', model: 'm1', promptVersion: PROMPT_VERSION, now: 1,
    });
    await t.session.onSegments(segsOf(2));
    t.session.retranslate(0);
    await settle();
    expect(t.last()).toMatchObject({ error: { kind: 'auth' } });
    t.session.ask();
    expect(a.asks).toHaveLength(1);
    expect(t.last()).toMatchObject({ error: { kind: 'auth' }, approval: { segments: 1 } });
    t.session.resume();
    expect(a.asks).toHaveLength(2);
  });

  test('hold keeps back what was approved, also what the scheduler has not sent yet; ask() goes on', async () => {
    let hold = false;
    const out: (() => void)[] = [];
    const scheduler = createScheduler({ limits: { concurrency: 1, rpm: Infinity } });
    const t = await setup(
      req => new Promise(resolve => out.push(() => resolve(translateAll(req)))),
      { concurrency: 1, batchSegments: 1, batchChars: 2500 },
      { scheduler, hold: () => hold },
    );
    await t.session.onSegments(segsOf(4));
    await settle();
    hold = true;
    out.shift()!();
    await settle();
    // What was out is shown.
    expect(t.last()).toMatchObject({ total: 4, done: 1 });
    t.session.ask();
    await settle();
    expect(t.requests).toHaveLength(1);
    hold = false;
    t.session.ask();
    await settle();
    while (out.length) {
      out.shift()!();
      await settle();
    }
    expect(t.requests.map(r => r.segments[0].text)).toEqual(segsOf(4).map(s => s.text));
    expect(t.last()).toMatchObject({ done: 4, running: false });
    scheduler.dispose();
  });

  test('once approved, stop and resume, retry and paragraph retranslation do not ask; the chapter does', async () => {
    let refuse = true;
    const a = asker();
    const t = await setup(
      req => {
        const r = translateAll(req);
        if (refuse) for (const s of req.segments) if (s.text === 'Paragraph 1.') r.translations.delete(s.index);
        return r;
      },
      undefined,
      { approve: a.approve },
    );
    await t.session.onSegments(segsOf(3));
    await settle();
    t.session.approve();
    await settle();
    expect(t.last()).toMatchObject({ done: 2, failed: 1 });
    refuse = false;
    t.session.retry(1);
    await settle();
    t.session.retranslate(0);
    await settle();
    t.session.stop();
    t.session.resume();
    await settle();
    expect(a.asks.length).toBe(1);
    expect(t.last()).toMatchObject({ done: 3, failed: 0, approval: null });
    const before = t.requests.length;
    t.session.retranslateChapter();
    await settle();
    expect(a.asks.length).toBe(2);
    expect(a.asks[1]).toEqual({ chars: 36, segments: 3 });
    expect(t.requests.length).toBe(before);
    expect(t.last()).toMatchObject({ running: false, approval: { chars: 36, segments: 3 } });
    t.session.approve();
    await settle();
    expect(t.requests.length).toBeGreaterThan(before);
    expect(t.last()).toMatchObject({ done: 3, approval: null });
  });

  describe('a paragraph asked for by hand while it waits', () => {
    // Paragraph 0 has a translation, the other two are what the question is about.
    async function asking(reply: Reply = translateAll) {
      const a = asker();
      const t = await setup(reply, undefined, { approve: a.approve });
      await writeTranslations(t.db, KEY, [{ segIndex: 0, hash: segmentHash('Paragraph 0.'), translation: '舊譯' }], {
        providerId: 'p1', model: 'm1', promptVersion: PROMPT_VERSION, now: 1,
      });
      await t.session.onSegments(segsOf(3));
      await settle();
      expect(t.last()).toMatchObject({ done: 1, approval: { segments: 2 } });
      const went = () => t.requests.flatMap(r => r.segments.map(s => s.text.match(/\d/)![0])).join('');
      return { ...t, a, went };
    }

    test('goes alone and at once; the question stays, and its answer sends the rest', async () => {
      const t = await asking();
      t.session.retranslate(0);
      await settle();
      expect(t.went()).toBe('0');
      expect(t.applied().get(0)).toBe('譯Paragraph 0.');
      expect(t.last()).toMatchObject({ done: 1, approval: { segments: 2 } });
      t.session.approve();
      await settle();
      expect(t.went()).toBe('012');
      expect(t.last()).toMatchObject({ done: 3, approval: null, running: false });
      expect(t.a.asks).toHaveLength(1);
    });

    test('comes also when the answer is no, and nothing else does', async () => {
      let answer: () => void = () => undefined;
      const t = await asking(req => new Promise(r => { answer = () => r(translateAll(req)); }));
      t.session.retranslate(0);
      await settle();
      t.session.stop();
      expect(t.last()).toMatchObject({ stopped: true, approval: null, running: true });
      answer();
      await settle();
      expect(t.went()).toBe('0');
      expect(t.applied().get(0)).toBe('譯Paragraph 0.');
      expect(t.last()).toMatchObject({ done: 1, stopped: true, running: false });
    });

    test('and before it, and is not sent twice when the answer is no', async () => {
      let answer: () => void = () => undefined;
      let broken = true;
      const t = await asking(req => {
        if (broken) throw new TranslationError('network');
        return new Promise(r => { answer = () => r(translateAll(req)); });
      });
      t.session.approve();
      await settle();
      expect(t.last()).toMatchObject({ done: 1, failed: 2 });
      broken = false;
      t.requests.length = 0;
      t.session.retranslate(0);
      await settle();
      t.session.retryFailed();
      await settle();
      expect(t.last()).toMatchObject({ approval: { segments: 2 } });
      t.session.stop();
      answer();
      await settle();
      expect(t.went()).toBe('0');
      expect(t.last()).toMatchObject({ done: 1, stopped: true, running: false });
    });

    test('is part of the question again once it was stopped', async () => {
      const t = await asking(
        req => new Promise((_, no) => req.signal!.addEventListener('abort', () => no(new TranslationError('aborted')))),
      );
      t.session.retranslate(0);
      await settle();
      t.session.stop();
      t.session.stop();
      await settle();
      t.session.resume();
      await settle();
      expect(t.went()).toBe('0');
      expect(t.last()).toMatchObject({ stopped: false, approval: { segments: 3 } });
    });

    test('does not wait for ever when the answer is no in the moment of an error', async () => {
      const t = await asking(async () => { throw new TranslationError('auth'); });
      t.session.retranslate(0);
      await settle();
      expect(t.last()).toMatchObject({ error: { kind: 'auth' } });
      t.session.stop();
      await settle();
      expect(t.last()).toMatchObject({ stopped: true, running: false, error: null });
    });

    test('and what is asked for by hand is not what is asked for later with others', async () => {
      const t = await asking();
      t.session.retranslate(0);
      await settle();
      t.session.retranslateChapter();
      await settle();
      expect(t.went()).toBe('0');
      expect(t.last()).toMatchObject({ approval: { segments: 3 } });
    });

    test('goes again after an error, and is not counted in the question then', async () => {
      let wrongKey = true;
      const t = await asking(async req => {
        if (wrongKey) throw new TranslationError('auth');
        return translateAll(req);
      });
      t.session.retranslate(0);
      await settle();
      expect(t.last()).toMatchObject({ error: { kind: 'auth' }, running: false });
      wrongKey = false;
      t.session.resume();
      await settle();
      expect(t.went()).toBe('00');
      expect(t.a.asks.map(({ segments }) => segments)).toEqual([2, 2]);
      expect(t.last()).toMatchObject({ done: 1, approval: { segments: 2 }, error: null });
    });
  });

  test('a paragraph that is out is not sent twice when the whole chapter is to be translated again', async () => {
    let answered = true;
    const t = await setup(
      req =>
        answered
          ? translateAll(req)
          : new Promise((_, no) => req.signal!.addEventListener('abort', () => no(new TranslationError('aborted')))),
    );
    await t.session.onSegments(segsOf(3));
    await settle();
    t.requests.length = 0;
    answered = false;
    t.session.retranslate(0);
    await settle();
    answered = true;
    t.session.retranslateChapter();
    await settle();
    expect(t.requests.map(r => r.segments.map(s => s.text.match(/\d/)![0]).join(''))).toEqual(['0', '012']);
    expect(t.last()).toMatchObject({ done: 3, running: false });
  });

  test('a new segment list asks again; a dep that throws counts as no', async () => {
    let calls = 0;
    const t = await setup(translateAll, undefined, {
      approve: () => {
        calls += 1;
        if (calls === 1) return true;
        throw new Error('estimate failed');
      },
    });
    await t.session.onSegments(segsOf(1));
    await settle();
    expect(t.last()).toMatchObject({ done: 1 });
    await t.session.onSegments(segsOf(2, 5));
    await settle();
    expect(calls).toBe(2);
    expect(t.requests.length).toBe(1);
    expect(t.last()).toMatchObject({ total: 2, done: 0, approval: { chars: 24, segments: 2 } });
  });

  test('a long paragraph counts once per part', async () => {
    const a = asker();
    const sentence = 'This sentence is about forty characters. ';
    const long = sentence.repeat(150).trim();
    const t = await setup(translateAll, undefined, { approve: a.approve });
    await t.session.onSegments([{ seg: 0, text: long, kind: 'body' }]);
    await settle();
    expect(a.asks.length).toBe(1);
    expect(a.asks[0].segments).toBe(splitLongText(long).length);
    expect(a.asks[0].chars).toBe(splitLongText(long).reduce((n, p) => n + p.length, 0));
  });

  test('without the dep nothing waits', async () => {
    const t = await setup();
    await t.session.onSegments(segsOf(3));
    await settle();
    t.session.retranslateChapter();
    await settle();
    expect(t.progress.every(p => p.approval === null)).toBe(true);
    expect(t.last()).toMatchObject({ done: 3, approval: null });
    expect(t.requests.length).toBe(2);
  });
});

describe('a stopped chapter', () => {
  const ONE = { concurrency: 1, batchSegments: 1, batchChars: 2500 };
  // Six paragraphs, of which 1, 3 and 5 are in the cache, made with an older prompt.
  async function stoppedChapter(reply: Reply = translateAll, extra: Partial<SessionDeps> = {}) {
    const t = await setup(reply, ONE, extra);
    await writeTranslations(
      t.db,
      KEY,
      [1, 3, 5].map(seg => ({ segIndex: seg, hash: segmentHash(`Paragraph ${seg}.`), translation: '舊' })),
      { providerId: 'p1', model: 'm1', promptVersion: PROMPT_VERSION - 1, now: 1 },
    );
    t.session.stop();
    await t.session.onSegments(segsOf(6));
    await settle();
    expect([t.requests.length, t.last()]).toEqual([0, expect.objectContaining({ done: 3, stale: 3, stopped: true })]);
    const went = () => t.requests.flatMap(r => r.segments.map(s => s.text.match(/\d/)![0])).join('');
    return { ...t, went };
  }

  test('sends its stale paragraphs alone when the reader has them updated, and stays stopped for the rest', async () => {
    const t = await stoppedChapter();
    t.session.retranslateStale();
    expect(t.last()).toMatchObject({ running: true, stopped: true });
    await settle();
    expect(t.went()).toBe('135');
    expect(t.last()).toMatchObject({ total: 6, done: 3, stale: 0, running: false, stopped: true });
    t.session.resume();
    await settle();
    expect(t.went()).toBe('135024');
    expect(t.last()).toMatchObject({ done: 6, running: false, stopped: false });
  });

  test('is stopped again also while they are out', async () => {
    const t = await stoppedChapter(() => new Promise(() => {}));
    t.session.retranslateStale();
    await settle();
    expect(t.went()).toBe('13');
    t.session.stop();
    await settle();
    expect(t.went()).toBe('13');
    expect(t.last()).toMatchObject({ running: false, stopped: true });
  });

  test('asks about the cost of these alone, and about the rest when that is to go on', async () => {
    const asks: PendingWork[] = [];
    const t = await stoppedChapter(translateAll, { approve: p => { asks.push(p); return false; } });
    t.session.retranslateStale();
    await settle();
    expect(t.last()).toMatchObject({ approval: { chars: 36, segments: 3 }, running: false, stopped: true });
    t.session.approve();
    await settle();
    expect(t.went()).toBe('135');
    t.session.resume();
    await settle();
    expect(asks.map(({ segments }) => segments)).toEqual([3, 3]);
    expect(t.last()).toMatchObject({ approval: { chars: 36, segments: 3 }, stopped: false });
    expect(t.went()).toBe('135');
  });

  test.each([
    ['the first translation', false],
    ['one paragraph by hand', true],
  ])('no paragraph looks as if it were on its way after a no to the whole chapter again: %s was', async (_name, byHand) => {
    let answered = byHand;
    let yes = true;
    const t = await setup(
      req =>
        answered
          ? translateAll(req)
          : new Promise((_, no) => req.signal!.addEventListener('abort', () => no(new TranslationError('aborted')))),
      undefined,
      { approve: () => yes },
    );
    await t.session.onSegments(segsOf(3));
    await settle();
    answered = false;
    if (byHand) t.session.retranslate(1);
    await settle();
    yes = false;
    t.session.retranslateChapter();
    await settle();
    expect(t.last()).toMatchObject({ approval: { segments: 3 }, running: false });
    t.session.stop();
    await settle();
    const waiting = new Set<number>();
    for (const c of t.sent) {
      if (c.cmd === 'state') for (const i of c.items) i.state === 'waiting' ? waiting.add(i.seg) : waiting.delete(i.seg);
      if (c.cmd === 'apply') for (const i of c.items) waiting.delete(i.seg);
    }
    expect([...waiting]).toEqual([]);
  });

  test('does not send what the answer was no to when it goes on, though the chapter had a yes before', async () => {
    const t = await stoppedChapter(
      req => new Promise((_, no) => req.signal!.addEventListener('abort', () => no(new TranslationError('aborted')))),
      { approve: () => false },
    );
    t.session.resume();
    t.session.approve();
    await settle();
    expect(t.went()).toBe('02');
    t.session.stop();
    await settle();
    t.session.retranslateStale();
    expect(t.last()).toMatchObject({ approval: { segments: 3 } });
    t.session.stop();
    t.session.resume();
    await settle();
    expect(t.last()).toMatchObject({ approval: { segments: 6 }, stopped: false });
    expect(t.went()).toBe('02');
  });

  test('asks about what could not be asked about while an error stood, though the chapter had a yes before', async () => {
    let wrongKey = false;
    const t = await setup(
      async req => {
        if (wrongKey) throw new TranslationError('auth');
        return translateAll(req);
      },
      ONE,
      { approve: () => false },
    );
    await t.session.onSegments(segsOf(4));
    t.session.approve();
    await settle();
    const term = { id: 1, glossaryId: 1, source: 'Paragraph', target: '段', kind: 'name', caseSensitive: true, note: null };
    t.session.setGlossary({ entries: [term as GlossaryEntry], rev: 1 });
    expect(t.last()).toMatchObject({ done: 4, stale: 4 });
    t.session.stop();
    wrongKey = true;
    t.session.retranslate(1);
    await settle();
    expect(t.last()).toMatchObject({ error: { kind: 'auth' }, stopped: true });
    t.session.retranslateStale();
    // From another reader of the chapter.
    t.session.stop();
    wrongKey = false;
    t.requests.length = 0;
    t.scheduler.resume();
    t.session.resume();
    await settle();
    expect(t.requests.length).toBe(0);
    expect(t.last()).toMatchObject({ approval: { segments: 4 }, stopped: false });
    t.session.approve();
    await settle();
    expect(t.requests).toHaveLength(4);
  });

  test('translates one paragraph again, and tries a failed one again, when the reader asks for it', async () => {
    let broken = true;
    const t = await stoppedChapter(async req => {
      if (broken) throw new TranslationError('network');
      return translateAll(req);
    });
    t.session.retranslate(3);
    await settle();
    expect(t.last()).toMatchObject({ done: 2, failed: 1, stopped: true });
    broken = false;
    t.session.retry(3);
    await settle();
    expect(t.went()).toBe('33');
    expect(t.applied().get(3)).toBe('譯Paragraph 3.');
    expect(t.last()).toMatchObject({ done: 3, failed: 0, running: false, stopped: true });
  });

  test('goes on with these alone after an error', async () => {
    let wrongKey = true;
    const t = await stoppedChapter(async req => {
      if (wrongKey) throw new TranslationError('auth');
      return translateAll(req);
    });
    t.session.retranslateStale();
    await settle();
    expect(t.last()).toMatchObject({ error: { kind: 'auth' }, running: false, stopped: true });
    wrongKey = false;
    t.requests.length = 0;
    t.session.resume();
    await settle();
    expect(t.went()).toBe('135');
    expect(t.last()).toMatchObject({ done: 3, error: null, running: false, stopped: true });
  });

  // Coming back from the settings goes on after an error, but not with a chapter that is stopped.
  test('stays stopped after an error that leaves nothing of what was asked for', async () => {
    const long = 'This sentence is about forty characters. '.repeat(100).trim();
    const [first] = splitLongText(long);
    const t = await setup(async req => {
      if (req.segments[0].text === first) return { translations: new Map(), finish: 'refused', model: 'm1' };
      await new Promise(r => setImmediate(r));
      throw new TranslationError('payment');
    }, ONE);
    await writeTranslations(t.db, KEY, [{ segIndex: 0, hash: segmentHash(long), translation: '舊' }], {
      providerId: 'p1', model: 'm1', promptVersion: PROMPT_VERSION, now: 1,
    });
    t.session.stop();
    await t.session.onSegments([{ seg: 0, text: long, kind: 'body' }, ...segsOf(3, 1)]);
    t.session.retranslate(0);
    await settle();
    expect(t.last()).toMatchObject({ declined: 1, error: { kind: 'payment' }, stopped: true });
    t.requests.length = 0;
    t.session.resume();
    await settle();
    expect(t.requests).toEqual([]);
    expect(t.last()).toMatchObject({ error: null, running: false, stopped: true });
    // The reader goes on.
    t.session.resume();
    expect(t.last()).toMatchObject({ running: true, stopped: false });
  });

  test('stopped in the moment of an error is stopped, not waiting for the settings', async () => {
    const t = await setup(async () => { throw new TranslationError('payment'); }, ONE);
    await t.session.onSegments(segsOf(3));
    await settle();
    expect(t.last()).toMatchObject({ error: { kind: 'payment' }, stopped: false });
    t.session.stop();
    expect(t.last()).toMatchObject({ error: null, running: false, stopped: true });
  });
});

describe('credit line (deps.credit)', () => {
  // Stands in for providerNeedsGoogleAttribution on Android.
  const credit = (providerId: string) => providerId === 'on-device';
  const applies = (sent: BridgeCommand[]) => sent.filter(c => c.cmd === 'apply');
  async function store(t: { db: any }, seg: number, translation: string, providerId: string) {
    await writeTranslations(t.db, KEY, [{ segIndex: seg, hash: segmentHash(`Paragraph ${seg}.`), translation }], {
      providerId,
      model: 'm0',
      promptVersion: PROMPT_VERSION,
      now: 1,
    });
  }

  test('without it, apply commands say nothing about credit', async () => {
    const t = await setup();
    await store(t, 0, '機譯', 'on-device');
    await t.session.onSegments(segsOf(2));
    await settle();
    expect(applies(t.sent)).toHaveLength(2);
    for (const c of applies(t.sent)) expect(c).not.toHaveProperty('credit');
  });

  test('a cached translation keeps the credit of the provider that made it, whatever provider is active', async () => {
    // Made on the device earlier; 'p1' is active now.
    const t = await setup(translateAll, undefined, { credit });
    await store(t, 0, '機譯', 'on-device');
    await t.session.onSegments(segsOf(2));
    await settle();
    expect(applies(t.sent)).toEqual([
      { cmd: 'apply', items: [{ seg: 0, text: '機譯' }], credit: true },
      { cmd: 'apply', items: [{ seg: 1, text: '譯Paragraph 1.' }], credit: true },
    ]);
  });

  test("another provider's cached translations get no credit; the credited provider's new ones do", async () => {
    const t = await setup(translateAll, undefined, { credit, providerId: 'on-device' });
    await store(t, 0, '舊譯', 'deepseek');
    await t.session.onSegments(segsOf(2));
    await settle();
    expect(applies(t.sent)).toEqual([
      { cmd: 'apply', items: [{ seg: 0, text: '舊譯' }], credit: false },
      { cmd: 'apply', items: [{ seg: 1, text: '譯Paragraph 1.' }], credit: true },
    ]);
    expect([...(await lookupChapter(t.db, KEY)).values()].map(r => r.providerId).sort()).toEqual(['deepseek', 'on-device']);
  });

  test('replacing the last credited translation with another provider drops the credit', async () => {
    const t = await setup(translateAll, undefined, { credit });
    await store(t, 0, '機譯', 'on-device');
    await t.session.onSegments(segsOf(1));
    await settle();
    expect(applies(t.sent)).toEqual([{ cmd: 'apply', items: [{ seg: 0, text: '機譯' }], credit: true }]);
    t.session.retranslate(0);
    await settle();
    expect(applies(t.sent)[1]).toEqual({ cmd: 'apply', items: [{ seg: 0, text: '譯Paragraph 0.' }], credit: false });
  });

  test('every part of a long apply carries the flag; a failing callback means no credit', async () => {
    const t = await setup(translateAll, undefined, { credit });
    for (let i = 0; i < 60; i++) await store(t, i, `機譯${i}`, 'on-device');
    await t.session.onSegments(segsOf(60));
    await settle();
    expect(applies(t.sent).map(c => [c.items.length, (c as any).credit])).toEqual([
      [50, true],
      [10, true],
    ]);

    const failing = await setup(translateAll, undefined, {
      credit: () => {
        throw new Error('no');
      },
    });
    await store(failing, 0, '機譯', 'on-device');
    await failing.session.onSegments(segsOf(1));
    await settle();
    expect(applies(failing.sent)).toEqual([{ cmd: 'apply', items: [{ seg: 0, text: '機譯' }], credit: false }]);
  });
});
