// AO3 tag translation (design 11.1, decision D4): sources in order, provider batches
// through the shared scheduler, de-duplication, the off switch and halting errors.
import { nodeDb } from './helpers/nodeDb';
import { migrateCache } from '../../main/translation/cache';
import type { GlossaryEntry } from '../../main/translation/glossary/match';
import { createScheduler, type Scheduler, type SchedulerJob } from '../../main/translation/scheduler';
import {
  TranslationError,
  type BatchRequest,
  type BatchResult,
  type Limits,
  type TargetLang,
  type TranslationAdapter,
} from '../../main/translation/providers/types';
import { writeTagTranslations } from '../../main/translation/tags/store';
import {
  createTagTranslator,
  RETRY_AFTER_MS,
  TAG_CHAPTER_ID,
  TAG_PRIORITY,
  type TagTranslations,
} from '../../main/translation/tags/translator';

const NOW = 1_766_000_000_000;

// What the fake provider answers, by segment text (already in the segment format).
const ZH: Record<string, string> = {
  Fluff: '甜文',
  Angst: '虐',
  Smut: '肉',
  'Coffee Shops &amp; Cafés': '咖啡店 &amp; 咖啡馆',
  'Harry Potter/Original Character': '哈利/原创角色',
};

const FIXED: Record<TargetLang, Record<string, string>> = {
  'zh-Hans': { ao3_rating_explicit: '限制级', ao3_warning_character_death: '主要角色死亡', ao3_category_fm: '女/男' },
  'zh-Hant': { ao3_rating_explicit: '限制級', ao3_warning_character_death: '主要角色死亡', ao3_category_fm: '女/男' },
};

let nextId = 1;
function entry(source: string, target: string, kind: GlossaryEntry['kind'] = 'name'): GlossaryEntry {
  return { id: nextId++, glossaryId: 1, source, target, kind, caseSensitive: false, note: null };
}

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function answer(req: BatchRequest): BatchResult {
  return {
    translations: new Map(req.segments.flatMap(s => (ZH[s.text] ? [[s.index, ZH[s.text]] as [number, string]] : []))),
    finish: 'complete',
    model: 'm1-2026',
    usage: { inputTokens: 300, outputTokens: 20 },
  };
}

const tick = () => new Promise<void>(resolve => setImmediate(resolve));
async function settle(rounds = 6) {
  for (let i = 0; i < rounds; i++) await tick();
}

function newScheduler(concurrency = 4): Scheduler {
  // No timers: request timeouts never fire in these tests.
  return createScheduler({ limits: { concurrency, rpm: Infinity }, setTimer: () => 0, clearTimer: () => undefined });
}

async function harness(opts: { enabled?: boolean; target?: TargetLang; limits?: Partial<Limits> } = {}) {
  const db = nodeDb();
  await migrateCache(db);
  const calls: BatchRequest[] = [];
  const state = {
    enabled: opts.enabled ?? true,
    target: opts.target ?? ('zh-Hans' as TargetLang),
    hasProvider: true,
    clock: NOW,
    reply: (req: BatchRequest): Promise<BatchResult> | BatchResult => answer(req),
    scheduler: newScheduler(),
  };
  const jobs: SchedulerJob[] = [];
  const adapter: TranslationAdapter = {
    kind: 'openai-compatible',
    model: 'm1',
    async translateBatch(req) {
      calls.push(req);
      return state.reply(req);
    },
    async test() {
      throw new Error('not used');
    },
  };
  const timers: (() => void)[] = [];
  // One recording wrapper per scheduler, so it keeps its identity as the app's does.
  const wrappers = new Map<Scheduler, Scheduler>();
  const recorded = (scheduler: Scheduler): Scheduler => {
    let w = wrappers.get(scheduler);
    if (!w) {
      // Records what is submitted, then hands it to the real scheduler.
      w = {
        ...scheduler,
        submit: job => {
          jobs.push(job);
          return scheduler.submit(job);
        },
      };
      wrappers.set(scheduler, w);
    }
    return w;
  };
  const deps = {
    enabled: jest.fn(async () => state.enabled),
    context: jest.fn(async () => {
      const recording = recorded(state.scheduler);
      return {
        target: state.target,
        provider: state.hasProvider
          ? {
              adapter,
              scheduler: recording,
              limits: { batchSegments: 10, batchChars: 2500, ...opts.limits },
              providerId: 'deepseek',
              instructions: 'Keep honorifics.',
            }
          : null,
      };
    }),
    db: jest.fn(async () => db),
    fixed: jest.fn((key: string, target: TargetLang): string | null => FIXED[target][key] ?? null),
    now: () => state.clock,
    setTimer: (fn: () => void) => {
      timers.push(fn);
      return timers.length;
    },
  };
  const translator = createTagTranslator(deps);
  // Lets requests reach the flush window, runs it, and lets replies settle.
  async function run() {
    await settle();
    while (timers.length) {
      timers.shift()!();
      await settle();
    }
  }
  async function translate(tags: string[], extra: { vocabulary?: string[]; glossary?: GlossaryEntry[] } = {}) {
    const updates: TagTranslations[] = [];
    const p = translator.translate(
      {
        tags,
        vocabulary: extra.vocabulary,
        glossary: extra.glossary ? async () => extra.glossary : undefined,
      },
      u => updates.push(u),
    );
    await run();
    const result = await p;
    await settle();
    return { result, updates };
  }
  return { db, calls, jobs, state, deps, translator, timers, run, translate };
}

const sent = (calls: BatchRequest[]) => calls.map(c => c.segments.map(s => s.text));

describe('the switch (decision D4)', () => {
  test('off by default: nothing is read, sent or shown', async () => {
    const t = await harness({ enabled: false });
    const glossary = jest.fn(async () => [entry('Fluff', '甜')]);
    const updates: TagTranslations[] = [];
    const p = t.translator.translate({ tags: ['Fluff', 'Explicit'], vocabulary: ['Major Character Death'], glossary }, u =>
      updates.push(u),
    );
    await t.run();
    expect((await p).size).toBe(0);
    expect(t.calls).toHaveLength(0);
    expect(t.deps.context).not.toHaveBeenCalled();
    expect(t.deps.db).not.toHaveBeenCalled();
    expect(t.deps.fixed).not.toHaveBeenCalled();
    expect(glossary).not.toHaveBeenCalled();
    expect(updates).toEqual([]);
  });

  test('turned off after tags were queued: nothing is sent', async () => {
    const t = await harness();
    const p = t.translator.translate({ tags: ['Fluff'] });
    await settle();
    expect(t.timers).toHaveLength(1);
    t.state.enabled = false;
    await t.run();
    expect((await p).size).toBe(0);
    expect(t.calls).toHaveLength(0);
  });
});

describe('sources, in order', () => {
  test('vocabulary, glossary, relationships and the cache before the provider', async () => {
    const t = await harness();
    await writeTagTranslations(t.db, [{ tag: 'Angst', translation: '虐心' }], {
      target: 'zh-Hans',
      source: 'provider',
      providerId: 'deepseek',
      model: 'm1',
      now: NOW,
    });
    const glossary = [
      entry('Harry Potter', '哈利'),
      entry('Draco Malfoy', '德拉科'),
      entry('Hurt/Comfort', '伤害/安慰', 'term'),
      entry('BTS', 'BTS', 'keep'),
      // A glossary entry for a rating never overrides the language files.
      entry('Explicit', '露骨', 'term'),
    ];
    const { result } = await t.translate(
      ['Harry Potter', 'Harry Potter/Draco Malfoy', 'hurt/comfort', 'BTS', 'Angst', 'Fluff', 'Explicit'],
      { vocabulary: ['Major Character Death', 'A Warning AO3 Does Not Have'], glossary },
    );
    expect(Object.fromEntries(result)).toEqual({
      'Harry Potter': '哈利',
      'Harry Potter/Draco Malfoy': '哈利/德拉科',
      'hurt/comfort': '伤害/安慰',
      BTS: 'BTS',
      Angst: '虐心',
      Fluff: '甜文',
      Explicit: '限制级',
      'Major Character Death': '主要角色死亡',
    });
    // Only what no local source had went to the provider.
    expect(sent(t.calls)).toEqual([['Fluff']]);
  });

  test('ratings, warnings and categories never reach the provider, even without a string', async () => {
    const t = await harness();
    t.deps.fixed.mockImplementation(() => null);
    const { result } = await t.translate(['Explicit', 'F/M', 'No Archive Warnings Apply', 'Fluff'], {
      vocabulary: ['Rape/Non-Con', 'Something Else'],
    });
    expect(Object.fromEntries(result)).toEqual({ Fluff: '甜文' });
    expect(sent(t.calls)).toEqual([['Fluff']]);
  });

  test('without a provider, the glossary and the cache still apply and nothing is sent', async () => {
    const t = await harness();
    t.state.hasProvider = false;
    await writeTagTranslations(t.db, [{ tag: 'Angst', translation: '虐心' }], {
      target: 'zh-Hans',
      source: 'provider',
      providerId: 'deepseek',
      model: 'm1',
      now: NOW,
    });
    const { result } = await t.translate(['Angst', 'Fluff', 'Draco Malfoy'], { glossary: [entry('Draco Malfoy', '德拉科')] });
    expect(Object.fromEntries(result)).toEqual({ Angst: '虐心', 'Draco Malfoy': '德拉科' });
    expect(t.calls).toHaveLength(0);
  });

  test('Traditional Chinese: the target reaches the provider and the cache, glossary text is converted', async () => {
    const t = await harness({ target: 'zh-Hant' });
    const { result } = await t.translate(['Fluff', 'Ron Weasley & Hermione Granger', 'Explicit'], {
      glossary: [entry('Ron Weasley', '罗恩'), entry('Hermione Granger', '赫敏·格兰杰')],
    });
    expect(Object.fromEntries(result)).toEqual({
      Fluff: '甜文',
      'Ron Weasley & Hermione Granger': '羅恩 & 赫敏·格蘭傑',
      Explicit: '限制級',
    });
    expect(t.calls[0].target).toBe('zh-Hant');
    const row = t.db.raw.prepare("SELECT target_lang FROM tag_translation WHERE tag = 'Fluff'").get() as any;
    expect(row.target_lang).toBe('zh-Hant');
  });

  test('updates arrive as local translations, then provider results', async () => {
    const t = await harness();
    const { updates } = await t.translate(['Draco Malfoy', 'Fluff'], { glossary: [entry('Draco Malfoy', '德拉科')] });
    expect(updates.map(u => Object.fromEntries(u))).toEqual([
      { 'Draco Malfoy': '德拉科' },
      { 'Draco Malfoy': '德拉科', Fluff: '甜文' },
    ]);
  });

  test('updates say which provider made each translation, stored ones included (for credit lines)', async () => {
    const t = await harness();
    // Stored earlier by on-device translation; DeepSeek is the provider now.
    await writeTagTranslations(t.db, [{ tag: 'Angst', translation: '虐心' }], {
      target: 'zh-Hans',
      source: 'provider',
      providerId: 'on-device',
      model: 'default',
      now: NOW,
    });
    const seen: { map: Record<string, string>; madeBy: Record<string, string> }[] = [];
    const p = t.translator.translate(
      { tags: ['Draco Malfoy', 'Angst', 'Fluff', 'Explicit'], glossary: async () => [entry('Draco Malfoy', '德拉科')] },
      (map, sources) => seen.push({ map: Object.fromEntries(map), madeBy: Object.fromEntries(sources.madeBy) }),
    );
    await t.run();
    await p;
    await settle();
    // The language files and the glossary are no provider's; a stored row keeps the
    // provider that made it, a request is the active provider's.
    expect(seen).toEqual([
      {
        map: { 'Draco Malfoy': '德拉科', Angst: '虐心', Explicit: '限制级' },
        madeBy: { Angst: 'on-device' },
      },
      {
        map: { 'Draco Malfoy': '德拉科', Angst: '虐心', Fluff: '甜文', Explicit: '限制级' },
        madeBy: { Angst: 'on-device', Fluff: 'deepseek' },
      },
    ]);
    // Read again this session: from memory, with the same providers.
    const again: Record<string, string>[] = [];
    await t.translator.translate({ tags: ['Fluff', 'Angst'] }, (_map, sources) => again.push(Object.fromEntries(sources.madeBy)));
    await settle();
    expect(again).toEqual([{ Fluff: 'deepseek', Angst: 'on-device' }]);
  });

  test('a stored row with no provider id names no provider', async () => {
    const t = await harness();
    t.state.hasProvider = false;
    await writeTagTranslations(t.db, [{ tag: 'Angst', translation: '虐心' }], { target: 'zh-Hans', source: 'glossary', now: NOW });
    const seen: Record<string, string>[] = [];
    const map = await t.translator.translate({ tags: ['Angst'] }, (_m, s) => seen.push(Object.fromEntries(s.madeBy)));
    await settle();
    expect(map.get('Angst')).toBe('虐心');
    expect(seen).toEqual([{}]);
  });
});

describe('provider requests', () => {
  test('one tag per segment, the tag prompt, glossary terms, no context, shared scheduler', async () => {
    const t = await harness();
    const glossary = [entry('Harry Potter', '哈利'), entry('Hogwarts', '霍格沃茨', 'term')];
    await t.translate(['Harry Potter/Original Character', 'Coffee Shops & Cafés', 'Fluff'], { glossary });
    expect(t.calls).toHaveLength(1);
    const req = t.calls[0];
    expect(req.purpose).toBe('tags');
    expect(req.segments.map(s => s.text)).toEqual(['Harry Potter/Original Character', 'Coffee Shops &amp; Cafés', 'Fluff']);
    expect(req.previous).toEqual([]);
    expect(req.instructions).toBe('Keep honorifics.');
    // Terms only for the glossary entries that occur in the tags.
    expect(req.terms.map(h => [h.source, h.target])).toEqual([['Harry Potter', '哈利']]);
    expect(t.jobs).toHaveLength(1);
    expect(t.jobs[0]).toMatchObject({ chapterId: TAG_CHAPTER_ID, priority: TAG_PRIORITY });
    expect(t.jobs[0].sourceChars).toBe('Harry Potter/Original Character'.length + 'Coffee Shops & Cafés'.length + 5);
  });

  test('results are decoded, cached, and their usage recorded without work or chapter', async () => {
    const t = await harness();
    const { result } = await t.translate(['Coffee Shops & Cafés', 'Fluff']);
    expect(result.get('Coffee Shops & Cafés')).toBe('咖啡店 & 咖啡馆');
    const rows = t.db.raw.prepare('SELECT * FROM tag_translation ORDER BY tag').all() as any[];
    expect(rows.map(r => [r.tag, r.translation, r.source, r.provider_id, r.model])).toEqual([
      ['Coffee Shops & Cafés', '咖啡店 & 咖啡馆', 'provider', 'deepseek', 'm1-2026'],
      ['Fluff', '甜文', 'provider', 'deepseek', 'm1-2026'],
    ]);
    const usage = t.db.raw.prepare('SELECT * FROM translation_usage').all() as any[];
    expect(usage).toHaveLength(1);
    expect(usage[0]).toMatchObject({
      provider_id: 'deepseek',
      model: 'm1-2026',
      work_id: null,
      chapter_id: null,
      source_chars: 'Coffee Shops & Cafés'.length + 5,
      input_tokens: 300,
      output_tokens: 20,
    });

    // Another translator (the app restarted) finds them in the cache.
    const again = createTagTranslator({ ...t.deps, setTimer: () => 0 });
    const cached = await again.translate({ tags: ['Fluff', 'Coffee Shops & Cafés'] });
    expect(Object.fromEntries(cached)).toEqual({ Fluff: '甜文', 'Coffee Shops & Cafés': '咖啡店 & 咖啡馆' });
    expect(t.calls).toHaveLength(1);
  });

  test('tags asked for by two cards at once go in one request, each tag once', async () => {
    const t = await harness();
    const a = t.translator.translate({ tags: ['Fluff', 'Angst'] });
    const b = t.translator.translate({ tags: ['Angst', ' Angst ', 'Smut'] });
    await t.run();
    expect(Object.fromEntries(await a)).toEqual({ Fluff: '甜文', Angst: '虐' });
    expect(Object.fromEntries(await b)).toEqual({ Angst: '虐', ' Angst ': '虐', Smut: '肉' });
    expect(sent(t.calls)).toEqual([['Fluff', 'Angst', 'Smut']]);
  });

  test('a tag in flight is not sent again', async () => {
    const t = await harness();
    const first = deferred<BatchResult>();
    t.state.reply = req => (req.segments[0].text === 'Fluff' ? first.promise : answer(req));
    const a = t.translator.translate({ tags: ['Fluff'] });
    await t.run();
    expect(sent(t.calls)).toEqual([['Fluff']]);
    const b = t.translator.translate({ tags: ['Fluff', 'Angst'] });
    await t.run();
    expect(sent(t.calls)).toEqual([['Fluff'], ['Angst']]);
    first.resolve(answer(t.calls[0]));
    await settle();
    expect(Object.fromEntries(await a)).toEqual({ Fluff: '甜文' });
    expect(Object.fromEntries(await b)).toEqual({ Fluff: '甜文', Angst: '虐' });
    // Answered: later requests use what is known.
    await t.translate(['Fluff', 'Angst']);
    expect(t.calls).toHaveLength(2);
  });

  test('split only over the provider batch limits', async () => {
    const t = await harness({ limits: { batchSegments: 3, batchChars: 2500 } });
    const tags = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
    await t.translate(tags);
    expect(sent(t.calls)).toEqual([['T1', 'T2', 'T3'], ['T4', 'T5', 'T6'], ['T7']]);

    const u = await harness({ limits: { batchSegments: 10, batchChars: 12 } });
    await u.translate(['abcdef', 'ghijkl', 'mnopqr']);
    expect(sent(u.calls)).toEqual([['abcdef', 'ghijkl'], ['mnopqr']]);
  });

  test('tag requests wait behind the visible paragraphs and go before the rest of the chapter', async () => {
    const t = await harness();
    const scheduler = newScheduler(1);
    t.state.scheduler = scheduler;
    const order: string[] = [];
    const blocker = deferred<BatchResult>();
    const job = (name: string, priority: number, result?: Promise<BatchResult>): SchedulerJob => ({
      key: name,
      chapterId: '1:1:zh-Hans',
      priority,
      sourceChars: 10,
      run: async () => {
        order.push(name);
        return result ?? { translations: new Map(), finish: 'complete', model: 'm1' };
      },
    });
    t.state.reply = req => {
      order.push('tags');
      return answer(req);
    };
    const done = [scheduler.submit(job('in flight', 0, blocker.promise))];
    await settle();
    done.push(scheduler.submit(job('further on', 2)));
    const tags = t.translator.translate({ tags: ['Fluff'] });
    await t.run();
    done.push(scheduler.submit(job('visible', 0)));
    await settle();
    blocker.resolve({ translations: new Map(), finish: 'complete', model: 'm1' });
    await t.run();
    await Promise.all(done);
    expect((await tags).get('Fluff')).toBe('甜文');
    expect(order).toEqual(['in flight', 'visible', 'tags', 'further on']);
  });
});

describe('failures', () => {
  test('a halting error stops tag requests until the provider changes; tags stay original', async () => {
    const t = await harness();
    t.state.reply = () => {
      throw new TranslationError('auth', { status: 401 });
    };
    const first = await t.translate(['Fluff', 'Angst']);
    expect(first.result.size).toBe(0);
    expect(t.calls).toHaveLength(1);
    expect(t.state.scheduler.state().status).toBe('stopped');

    // Other screens, other tags: nothing more is sent, not even to the queue, and
    // nothing is thrown.
    const second = await t.translate(['Smut', 'Fluff']);
    expect(second.result.size).toBe(0);
    expect(t.calls).toHaveLength(1);
    expect(t.jobs).toHaveLength(1);

    // The reader picks another provider (a new scheduler): tags go again.
    t.state.reply = answer;
    t.state.scheduler = newScheduler();
    const third = await t.translate(['Fluff']);
    expect(third.result.get('Fluff')).toBe('甜文');
    expect(t.calls).toHaveLength(2);
  });

  test('quota and payment errors halt too; a resumed queue lets tags go again', async () => {
    for (const kind of ['quota', 'payment'] as const) {
      const t = await harness();
      t.state.reply = () => {
        throw new TranslationError(kind);
      };
      await t.translate(['Fluff']);
      await t.translate(['Angst']);
      expect(t.calls).toHaveLength(1);
      expect(t.jobs).toHaveLength(1);
      // The reader fixed it and pressed resume in the chapter reader.
      t.state.reply = answer;
      t.state.scheduler.resume();
      const { result } = await t.translate(['Angst']);
      expect(result.get('Angst')).toBe('虐');
      expect(t.calls).toHaveLength(2);
    }
  });

  test('a queue stopped by the reader before any tag request sends nothing either', async () => {
    const t = await harness();
    const scheduler = t.state.scheduler;
    const failing = scheduler.submit({
      key: 'chapter',
      chapterId: '1:1:zh-Hans',
      priority: 0,
      sourceChars: 1,
      run: async () => {
        throw new TranslationError('payment');
      },
    });
    await expect(failing).rejects.toMatchObject({ kind: 'payment' });
    const { result } = await t.translate(['Fluff']);
    expect(result.size).toBe(0);
    expect(t.calls).toHaveLength(0);
  });

  test('a tag a reply leaves out is sent once more alone, then asked for again only after a while', async () => {
    const t = await harness();
    const { result } = await t.translate(['Fluff', 'Unknowable']);
    expect(Object.fromEntries(result)).toEqual({ Fluff: '甜文' });
    expect(sent(t.calls)).toEqual([['Fluff', 'Unknowable'], ['Unknowable']]);
    await t.translate(['Unknowable']);
    expect(t.calls).toHaveLength(2);
    t.state.clock += RETRY_AFTER_MS;
    await t.translate(['Unknowable']);
    // Alone already: not sent twice.
    expect(sent(t.calls)).toEqual([['Fluff', 'Unknowable'], ['Unknowable'], ['Unknowable']]);
  });

  test('a reply with no usable translation at all is not split into smaller requests', async () => {
    const t = await harness();
    t.state.reply = () => ({ translations: new Map(), finish: 'complete', model: 'm1' });
    const { result } = await t.translate(['Fluff', 'Angst', 'Smut']);
    expect(result.size).toBe(0);
    await t.translate(['Fluff', 'Angst', 'Smut']);
    expect(sent(t.calls)).toEqual([['Fluff', 'Angst', 'Smut']]);
  });

  test('tags left out of a cut-off reply are sent again in halves', async () => {
    const t = await harness();
    let first = true;
    t.state.reply = req => {
      const full = answer(req);
      if (!first) return full;
      first = false;
      return { ...full, translations: new Map([...full.translations].slice(0, 1)), finish: 'truncated' };
    };
    const { result } = await t.translate(['Fluff', 'Angst', 'Smut', 'Harry Potter/Original Character']);
    expect(Object.fromEntries(result)).toEqual({
      Fluff: '甜文',
      Angst: '虐',
      Smut: '肉',
      'Harry Potter/Original Character': '哈利/原创角色',
    });
    expect(sent(t.calls)).toEqual([
      ['Fluff', 'Angst', 'Smut', 'Harry Potter/Original Character'],
      ['Angst', 'Smut'],
      ['Harry Potter/Original Character'],
    ]);
  });

  test('a filtered batch is split until the declined tag is alone; the other tags are translated', async () => {
    const t = await harness();
    const declined = 'Explicit Sexual Content';
    t.state.reply = req =>
      req.segments.some(s => s.text === declined)
        ? { translations: new Map(), finish: 'filtered', model: 'm1' }
        : answer(req);
    const { result } = await t.translate(['Fluff', 'Angst', 'Smut', declined]);
    expect(Object.fromEntries(result)).toEqual({ Fluff: '甜文', Angst: '虐', Smut: '肉' });
    expect(sent(t.calls)).toEqual([
      ['Fluff', 'Angst', 'Smut', declined],
      ['Fluff', 'Angst'],
      ['Smut', declined],
      ['Smut'],
      [declined],
    ]);
    // Every request is a usage row: refusals may be billed.
    expect(Number((t.db.raw.prepare('SELECT COUNT(*) AS n FROM translation_usage').get() as any).n)).toBe(5);

    // Not sent to this provider again, even after a while, and it no longer holds back
    // the tags it is shown with.
    t.state.clock += RETRY_AFTER_MS;
    const again = await t.translate([declined, 'Harry Potter/Original Character']);
    expect(Object.fromEntries(again.result)).toEqual({ 'Harry Potter/Original Character': '哈利/原创角色' });
    expect(sent(t.calls).slice(5)).toEqual([['Harry Potter/Original Character']]);

    // Another provider is asked.
    t.state.scheduler = newScheduler();
    await t.translate([declined]);
    expect(sent(t.calls).slice(6)).toEqual([[declined]]);
  });

  test('the only tag missing from a declined batch is declined without another request', async () => {
    const t = await harness();
    t.state.reply = req => ({ ...answer(req), finish: 'filtered' });
    const { result } = await t.translate(['Fluff', 'Explicit Sexual Content']);
    expect(Object.fromEntries(result)).toEqual({ Fluff: '甜文' });
    t.state.clock += RETRY_AFTER_MS;
    await t.translate(['Explicit Sexual Content']);
    expect(sent(t.calls)).toEqual([['Fluff', 'Explicit Sexual Content']]);
  });

  test('a refusal or moderation error splits the batch the same way', async () => {
    for (const kind of ['refusal', 'content_filter'] as const) {
      const t = await harness();
      t.state.reply = req => {
        if (req.segments.some(s => s.text === 'Smut')) throw new TranslationError(kind);
        return answer(req);
      };
      const { result } = await t.translate(['Fluff', 'Angst', 'Smut']);
      expect(Object.fromEntries(result)).toEqual({ Fluff: '甜文', Angst: '虐' });
      expect(sent(t.calls)).toEqual([['Fluff', 'Angst', 'Smut'], ['Fluff', 'Angst'], ['Smut']]);
      t.state.clock += RETRY_AFTER_MS;
      await t.translate(['Smut']);
      expect(t.calls).toHaveLength(3);
    }
  });

  test('turned off while the request waited in the queue: nothing is sent', async () => {
    const t = await harness();
    const scheduler = newScheduler(1);
    t.state.scheduler = scheduler;
    const blocker = deferred<BatchResult>();
    const busy = scheduler.submit({
      key: 'chapter',
      chapterId: '1:1:zh-Hans',
      priority: 0,
      sourceChars: 10,
      run: () => blocker.promise,
    });
    const p = t.translator.translate({ tags: ['Fluff'] });
    await t.run();
    expect(t.jobs).toHaveLength(1); // queued behind the chapter
    t.state.enabled = false;
    blocker.resolve({ translations: new Map(), finish: 'complete', model: 'm1' });
    await busy;
    await t.run();
    expect((await p).size).toBe(0);
    expect(t.calls).toHaveLength(0);
    // Not counted as a failure: turned on again, the tag goes at once.
    t.state.enabled = true;
    const { result } = await t.translate(['Fluff']);
    expect(result.get('Fluff')).toBe('甜文');
    expect(t.calls).toHaveLength(1);
  });

  test('a refusal of a lone tag is final for this provider; a provider change (aborted) does not hold tags back', async () => {
    const t = await harness();
    t.state.reply = () => {
      throw new TranslationError('refusal');
    };
    await t.translate(['Fluff']);
    await t.translate(['Fluff']);
    t.state.clock += RETRY_AFTER_MS;
    await t.translate(['Fluff']);
    expect(t.calls).toHaveLength(1);

    const u = await harness();
    const hanging = deferred<BatchResult>();
    u.state.reply = () => hanging.promise;
    const p = u.translator.translate({ tags: ['Angst'] });
    await u.run();
    u.state.scheduler.dispose(); // the active configuration changed
    expect((await p).size).toBe(0);
    u.state.reply = answer;
    u.state.scheduler = newScheduler();
    const { result } = await u.translate(['Angst']);
    expect(result.get('Angst')).toBe('虐');
  });

  test('a stored translation made with other glossary terms is asked for again', async () => {
    const t = await harness();
    const tag = 'Lan Zhan Is Whipped';
    t.state.reply = req => ({
      translations: new Map(
        req.segments.map(s => [s.index, req.terms.some(h => h.target === '蓝湛') ? '蓝湛是妻管严' : '兰湛是妻管严']),
      ),
      finish: 'complete',
      model: 'm1',
    });
    const glossary = [entry('Lan Zhan', '蓝湛'), entry('Wei Ying', '魏婴')];

    const before = await t.translate([tag]);
    expect(before.result.get(tag)).toBe('兰湛是妻管严');
    // The reader adds the name: the cached translation is not used, the tag goes again
    // with the term.
    const after = await t.translate([tag], { glossary });
    expect(after.result.get(tag)).toBe('蓝湛是妻管严');
    expect(t.calls).toHaveLength(2);
    expect(t.calls[1].terms.map(h => [h.source, h.target])).toEqual([['Lan Zhan', '蓝湛']]);
    // Entries that do not occur in a tag leave its stored translation in use.
    await t.translate(['Fluff']);
    await t.translate(['Fluff'], { glossary });
    expect(t.calls).toHaveLength(3);

    // After a restart the stored row is used with the same glossary, not with another.
    const again = createTagTranslator({ ...t.deps, setTimer: () => 0 });
    const cached = await again.translate({ tags: [tag], glossary: async () => glossary });
    expect(cached.get(tag)).toBe('蓝湛是妻管严');
    expect(t.calls).toHaveLength(3);
    const other = await t.translate([tag], { glossary: [entry('Lan Zhan', '蓝忘机')] });
    expect(t.calls).toHaveLength(4);
    expect(other.result.get(tag)).toBe('兰湛是妻管严');
    const row = t.db.raw.prepare('SELECT glossary_key FROM tag_translation WHERE tag = ?').get(tag) as any;
    expect(typeof row.glossary_key).toBe('string');
  });

  test('forget drops what is held in memory, after stored translations were deleted', async () => {
    const t = await harness();
    await t.translate(['Fluff']);
    t.db.raw.exec('DELETE FROM tag_translation');
    await t.translate(['Fluff']);
    expect(t.calls).toHaveLength(1); // from memory
    t.translator.forget();
    const { result } = await t.translate(['Fluff']);
    expect(result.get('Fluff')).toBe('甜文');
    expect(t.calls).toHaveLength(2);
  });

  test('a reply to a request made before forget is shown but not kept', async () => {
    const t = await harness();
    const gate = deferred<BatchResult>();
    t.state.reply = () => gate.promise;
    const p = t.translator.translate({ tags: ['Fluff'] });
    await t.run();
    expect(t.calls).toHaveLength(1);
    t.translator.forget(); // the reader deleted every stored translation meanwhile
    gate.resolve(answer(t.calls[0]));
    expect((await p).get('Fluff')).toBe('甜文');
    expect(Number((t.db.raw.prepare('SELECT COUNT(*) AS n FROM tag_translation').get() as any).n)).toBe(0);
    t.state.reply = req => answer(req);
    await t.translate(['Fluff']);
    expect(t.calls).toHaveLength(2); // not from memory either
  });

  test('an unreadable glossary or a failed cache lookup is no reason not to translate', async () => {
    const t = await harness();
    t.db.raw.exec('DROP TABLE tag_translation');
    const p = t.translator.translate({
      tags: ['Fluff'],
      glossary: async () => {
        throw new Error('locked');
      },
    });
    await t.run();
    expect((await p).get('Fluff')).toBe('甜文');
    // Usage is still recorded; the translation is shown, just not cached.
    expect(Number((t.db.raw.prepare('SELECT COUNT(*) AS n FROM translation_usage').get() as any).n)).toBe(1);
  });

  test('nothing is sent when the database cannot be opened (usage could not be recorded)', async () => {
    const t = await harness();
    t.deps.db.mockRejectedValue(new Error('disk'));
    const { result } = await t.translate(['Fluff', 'Draco Malfoy'], { glossary: [entry('Draco Malfoy', '德拉科')] });
    expect(Object.fromEntries(result)).toEqual({ 'Draco Malfoy': '德拉科' });
    expect(t.calls).toHaveLength(0);
  });
});
