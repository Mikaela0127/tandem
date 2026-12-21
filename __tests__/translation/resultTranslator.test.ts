// "Translate search results": titles and summaries of listed works through the tag
// translator with resultKind, their own cache table, the English-only engines, the
// prompt, the preferences and the work-language check.
import { nodeDb } from './helpers/nodeDb';
import { deleteAllTranslations, migrateCache, resultStorage, usageTotals } from '../../main/translation/cache';
import { buildSystemParts } from '../../main/translation/prompt';
import { parseReaderPrefs } from '../../main/translation/readerPrefs';
import { showsResult, workLanguage } from '../../main/translation/resultLanguage';
import { createScheduler, type SchedulerJob } from '../../main/translation/scheduler';
import type { AdapterKind, BatchRequest, BatchResult, TranslationAdapter } from '../../main/translation/providers/types';
import { lookupResultTranslations, lookupTagTranslations } from '../../main/translation/tags/store';
import { createTagTranslator, resultKind, RESULTS_PRIORITY } from '../../main/translation/tags/translator';

const WORK = { title: '', fandoms: [], relationships: [], characters: [] };

const tick = () => new Promise<void>(resolve => setImmediate(resolve));
async function settle(rounds = 8) {
  for (let i = 0; i < rounds; i++) await tick();
}

function answer(req: BatchRequest): BatchResult {
  return {
    translations: new Map(req.segments.map(s => [s.index, `译：${s.text}`])),
    finish: 'complete',
    model: 'm1',
    usage: { inputTokens: 100, outputTokens: 40 },
  };
}

async function harness(field: 'title' | 'summary', kind: AdapterKind = 'openai-compatible', reply = answer) {
  const db = nodeDb();
  await migrateCache(db);
  const calls: BatchRequest[] = [];
  const jobs: SchedulerJob[] = [];
  const state = { enabled: true };
  // The 50 ms flush window, fired by the test.
  const timers: (() => void)[] = [];
  const flush = async () => {
    await settle();
    while (timers.length) timers.shift()!();
    await settle();
  };
  const scheduler = createScheduler({ limits: { concurrency: 2, rpm: Infinity }, setTimer: () => 0, clearTimer: () => undefined });
  const adapter: TranslationAdapter = {
    kind,
    model: 'm1',
    async translateBatch(req) {
      calls.push(req);
      return reply(req);
    },
    async test() {
      throw new Error('not used');
    },
  } as TranslationAdapter;
  // One recording wrapper, as the app keeps one scheduler per configuration.
  const recorded = {
    ...scheduler,
    submit: (job: SchedulerJob) => {
      jobs.push(job);
      return scheduler.submit(job);
    },
  };
  const translator = createTagTranslator({
    kind: resultKind(field),
    enabled: async () => state.enabled,
    context: async () => ({
      target: 'zh-Hans',
      provider: {
        adapter,
        scheduler: recorded,
        limits: { batchSegments: 20, batchChars: 4000 },
        providerId: 'deepseek',
      },
    }),
    db: async () => db,
    fixed: () => 'never used',
    setTimer: (fn: () => void) => {
      timers.push(fn);
      return 0;
    },
  });
  return { db, calls, jobs, state, translator, flush };
}

describe('search results through the tag translator', () => {
  test('titles of several cards go in one request with the results prompt, are cached, and cost nothing again', async () => {
    const h = await harness('title');
    const a = h.translator.translate({ tags: ['The Long Way Home'], sourceLanguage: 'en' });
    const b = h.translator.translate({ tags: ['Rated  E for   Everything'], sourceLanguage: 'en' });
    await h.flush();
    expect((await a).get('The Long Way Home')).toBe('译：The Long Way Home');
    expect((await b).get('Rated  E for   Everything')).toBe('译：Rated E for Everything');
    expect(h.calls).toHaveLength(1);
    expect(h.calls[0].purpose).toBe('results');
    expect(h.jobs[0].priority).toBe(RESULTS_PRIORITY);
    expect(h.jobs[0].chapterId.startsWith('ao3-results-title:')).toBe(true);
    // Stored in its own table, not among the tags.
    const stored = await lookupResultTranslations(h.db, 'title', ['The Long Way Home'], 'zh-Hans');
    expect(stored.get('The Long Way Home')).toMatchObject({ translation: '译：The Long Way Home', providerId: 'deepseek' });
    expect((await lookupTagTranslations(h.db, ['The Long Way Home'], 'zh-Hans')).size).toBe(0);
    expect((await usageTotals(h.db, { since: 0 }))[0]).toMatchObject({ calls: 1 });

    // Another translator with a provider (the app restarted) finds it in the cache and
    // sends nothing.
    const calls: BatchRequest[] = [];
    const adapter = {
      kind: 'openai-compatible',
      model: 'm1',
      translateBatch: async (req: BatchRequest) => {
        calls.push(req);
        return answer(req);
      },
      test: async () => {
        throw new Error('not used');
      },
    } as unknown as TranslationAdapter;
    const fresh = createTagTranslator({
      kind: resultKind('title'),
      enabled: async () => true,
      context: async () => ({
        target: 'zh-Hans',
        provider: {
          adapter,
          scheduler: createScheduler({ limits: { concurrency: 1, rpm: Infinity }, setTimer: () => 0, clearTimer: () => undefined }),
          limits: { batchSegments: 20, batchChars: 4000 },
          providerId: 'deepseek',
        },
      }),
      db: async () => h.db,
      fixed: () => null,
      setTimer: (fn: () => void) => {
        setImmediate(fn);
        return 0;
      },
    });
    const hit = fresh.translate({ tags: ['The Long Way Home'], sourceLanguage: 'en' });
    await settle();
    expect((await hit).get('The Long Way Home')).toBe('译：The Long Way Home');
    expect(calls).toHaveLength(0);
  });

  test('a summary keeps its line breaks and is stored apart from a title with the same text', async () => {
    const h = await harness('summary');
    const text = 'First line.\n\n\n  Second   line.';
    const out = await (async () => {
      const p = h.translator.translate({ tags: [text], sourceLanguage: 'en' });
      await h.flush();
      return p;
    })();
    expect(h.calls[0].segments[0].text).toBe('First line.\n\nSecond line.');
    expect(out.get(text)).toBe('译：First line.\n\nSecond line.');
    expect((await lookupResultTranslations(h.db, 'title', ['First line.\n\nSecond line.'], 'zh-Hans')).size).toBe(0);
    expect((await lookupResultTranslations(h.db, 'summary', ['First line.\n\nSecond line.'], 'zh-Hans')).size).toBe(1);
    expect(await resultStorage(h.db)).toMatchObject({ texts: 1 });
    await deleteAllTranslations(h.db);
    expect(await resultStorage(h.db)).toEqual({ texts: 0, bytes: 0 });
  });

  test('engines that read only English get only English works; language models get any', async () => {
    const mt = await harness('title', 'deepl');
    const ja = mt.translator.translate({ tags: ['帰り道'], sourceLanguage: 'und' });
    const en = mt.translator.translate({ tags: ['The Way Back'], sourceLanguage: 'en' });
    await mt.flush();
    expect((await ja).size).toBe(0);
    expect((await en).size).toBe(1);
    expect(mt.calls.flatMap(c => c.segments.map(s => s.text))).toEqual(['The Way Back']);

    const llm = await harness('title', 'anthropic');
    const p = llm.translator.translate({ tags: ['帰り道'], sourceLanguage: 'und' });
    await llm.flush();
    expect((await p).get('帰り道')).toBe('译：帰り道');
  });

  test('off means nothing is read or sent', async () => {
    const h = await harness('title');
    h.state.enabled = false;
    const out = h.translator.translate({ tags: ['Anything'], sourceLanguage: 'en' });
    await h.flush();
    expect((await out).size).toBe(0);
    expect(h.calls).toHaveLength(0);
  });
});

describe('results prompt', () => {
  test('a results batch gets its own rules and note, never the chapter or tag ones', () => {
    const parts = buildSystemParts('zh-Hant', WORK, { hasTerms: false, purpose: 'results' });
    expect(parts.rules).toContain('titles and summaries of works listed on Archive of Our Own');
    expect(parts.rules).not.toContain('You translate tags');
    expect(parts.work).toContain('AO3 list of works');
    expect(parts.work).not.toContain('About this work');
  });
});

describe('preferences', () => {
  test('off by default; scope and provider are read back, junk is dropped', () => {
    const d = parseReaderPrefs(null);
    expect([d.translateResults, d.resultsScope, d.resultsConfigId]).toEqual([false, 'titles_summaries', null]);
    const p = parseReaderPrefs(JSON.stringify({ translateResults: true, resultsScope: 'titles', resultsConfigId: 'deepseek-abc12' }));
    expect([p.translateResults, p.resultsScope, p.resultsConfigId]).toEqual([true, 'titles', 'deepseek-abc12']);
    const bad = parseReaderPrefs(JSON.stringify({ translateResults: 'yes', resultsScope: 'all', resultsConfigId: 'x y/z' }));
    expect([bad.translateResults, bad.resultsScope, bad.resultsConfigId]).toEqual([false, 'titles_summaries', null]);
  });
});

describe('workLanguage', () => {
  test("by AO3's language name, else by the title's script", () => {
    expect(workLanguage({ language: 'English', title: '原神' })).toBe('en');
    expect(workLanguage({ language: '中文-普通话 國語', title: 'Lost' })).toBe('zh');
    expect(workLanguage({ language: '中文-广东话 粵語' })).toBe('zh');
    expect(workLanguage({ language: '日本語', title: '帰り道' })).toBe('und');
    expect(workLanguage({ title: '长夜将尽' })).toBe('zh');
    expect(workLanguage({ language: 'Unknown', title: '長い夜' })).toBe('und'); // kana
    expect(workLanguage({ title: '어둠 속에서' })).toBe('und');
    expect(workLanguage({ title: 'The Long Night' })).toBe('und');
    expect(workLanguage(null)).toBe('und');
  });

  test('showsResult: only a translation that differs', () => {
    expect(showsResult('Home', '家')).toBe(true);
    expect(showsResult('Home', ' Home ')).toBe(false);
    expect(showsResult('Home', '')).toBe(false);
    expect(showsResult('Home', null)).toBe(false);
  });

  test('a title that failed is asked for again at once only after retryFailed', async () => {
    const h = await harness('title', 'openai-compatible', req => ({ ...answer(req), translations: new Map() }));
    const ask = async () => {
      const result = h.translator.translate({ tags: ['Home'], sourceLanguage: 'en' });
      await h.flush();
      return (await result).has('Home');
    };
    expect(await ask()).toBe(false);
    const sent = h.calls.length;
    expect(await ask()).toBe(false);
    expect(h.calls).toHaveLength(sent);
    h.translator.retryFailed();
    expect(await ask()).toBe(false);
    expect(h.calls.length).toBeGreaterThan(sent);
  });
});
