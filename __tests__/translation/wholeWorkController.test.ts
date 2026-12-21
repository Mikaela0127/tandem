import { nodeDb } from './helpers/nodeDb';
import { migrateCache, type SqlDb } from '../../main/translation/cache';
import type { Scheduler, SchedulerJob } from '../../main/translation/scheduler';
import type { BatchRequest, BatchResult } from '../../main/translation/providers/types';
import { getJob, startJob as storeStart } from '../../main/translation/wholeWork/jobStore';
import { createJobController, type JobEvent } from '../../main/translation/wholeWork/controller';
import type { Prepared } from '../../main/translation/wholeWork/runner';

function scheduler(): Scheduler {
  return {
    submit(job: SchedulerJob) {
      return Promise.resolve().then(() => job.run(new AbortController().signal));
    },
    cancelChapter() {},
    state: () => ({ status: 'running' }),
    subscribe: () => () => undefined,
    resume() {},
    dispose() {},
  } as any;
}

const prepared = (): Prepared => ({
  providerId: 'p1',
  model: 'm1',
  session: {
    adapter: {
      kind: 'openai-compatible',
      model: 'm1',
      translateBatch: async (r: BatchRequest): Promise<BatchResult> => ({
        translations: new Map(r.segments.map(s => [s.index, `譯${s.text}`])),
        finish: 'complete',
        model: 'm1',
        usage: { inputTokens: 1, outputTokens: 1 },
      }),
      testConnection: async () => ({ sample: '', ms: 0 }),
    } as any,
    scheduler: scheduler(),
    limits: { concurrency: 1, batchSegments: 5, batchChars: 2500 },
  },
  input: { work: { title: 'W', fandoms: [], relationships: [], characters: [] } },
});

async function until(check: () => Promise<boolean> | boolean) {
  for (let i = 0; i < 200; i++) {
    if (await check()) return;
    await new Promise(r => setTimeout(r, 1));
  }
  throw new Error('timed out');
}

async function setup(opts: { gate?: boolean; noProvider?: boolean } = {}) {
  const raw = nodeDb();
  await migrateCache(raw);
  const db: SqlDb = raw;
  const fetched: string[] = [];
  let release: (() => void) | null = null;
  const events: JobEvent[] = [];
  const c = createJobController({
    db: async () => db,
    now: () => 50,
    sleep: async () => undefined,
    prepare: async () => (opts.noProvider ? null : prepared()),
    segments: async (_w, ch) => {
      fetched.push(ch);
      if (opts.gate) await new Promise<void>(r => (release = r));
      return [{ seg: 0, text: `Text of ${ch}.`, kind: 'body' }];
    },
  });
  c.subscribe(e => events.push(e));
  return { db, c, fetched, events, release: () => release?.() };
}

const job = (workId: number, chapters: string[]) => ({ workId, target: 'zh-Hans' as const, providerId: 'p0', model: 'm0', chapters });

describe('whole-work controller', () => {
  it('runs jobs one after another to the end', async () => {
    const t = await setup();
    await t.c.start(job(1, ['10', '11']));
    await t.c.start(job(2, ['20']));
    await until(async () => (await getJob(t.db, 2, 'zh-Hans'))?.state === 'done');
    expect((await getJob(t.db, 1, 'zh-Hans'))?.state).toBe('done');
    expect(t.fetched).toEqual(['10', '11', '20']);
    expect(t.events.some(e => e.job?.state === 'done' && e.workId === 1)).toBe(true);
  });

  it('a job left running by a killed app comes back paused', async () => {
    const t = await setup();
    await storeStart(t.db, job(3, ['30']), 1);
    await t.c.init();
    expect((await getJob(t.db, 3, 'zh-Hans'))?.state).toBe('paused');
  });

  it('pause stops the job where it is; resume finishes it', async () => {
    const t = await setup({ gate: true });
    await t.c.start(job(4, ['40', '41']));
    await until(() => t.fetched.length === 1);
    const paused = t.c.pause(4, 'zh-Hans');
    t.release();
    await paused;
    expect(await getJob(t.db, 4, 'zh-Hans')).toMatchObject({ state: 'paused', nextIndex: 0 });
    await t.c.resume(4, 'zh-Hans');
    await until(() => t.fetched.length === 2);
    t.release();
    await until(() => t.fetched.length === 3);
    t.release();
    await until(async () => (await getJob(t.db, 4, 'zh-Hans'))?.state === 'done');
  });

  it('the background stops the run without pausing the job; the foreground goes on', async () => {
    const t = await setup({ gate: true });
    await t.c.start(job(5, ['50']));
    await until(() => t.fetched.length === 1);
    t.c.setActive(false);
    t.release();
    await new Promise(r => setTimeout(r, 5));
    expect(await getJob(t.db, 5, 'zh-Hans')).toMatchObject({ state: 'running', nextIndex: 0 });
    t.c.setActive(true);
    await until(() => t.fetched.length === 2);
    t.release();
    await until(async () => (await getJob(t.db, 5, 'zh-Hans'))?.state === 'done');
  });

  it('restarting a running job runs the new chapter list only', async () => {
    const t = await setup({ gate: true });
    await t.c.start(job(8, ['80', '81']));
    await until(() => t.fetched.length === 1);
    const restarted = t.c.start(job(8, ['90']));
    t.release();
    await restarted;
    await until(() => t.fetched.length === 2);
    t.release();
    await until(async () => (await getJob(t.db, 8, 'zh-Hans'))?.state === 'done');
    expect(t.fetched).toEqual(['80', '90']);
    expect(await getJob(t.db, 8, 'zh-Hans')).toMatchObject({ chapters: ['90'], nextIndex: 1 });
  });

  it('nothing runs until init succeeds', async () => {
    const raw = nodeDb();
    await migrateCache(raw);
    await storeStart(raw, job(9, ['99']), 1);
    let fail = true;
    const fetched: string[] = [];
    const c = createJobController({
      db: async () => {
        if (fail) throw new Error('db');
        return raw;
      },
      now: () => 5,
      sleep: async () => undefined,
      prepare: async () => prepared(),
      segments: async (_w, ch) => {
        fetched.push(ch);
        return [];
      },
    });
    c.kick();
    await new Promise(r => setTimeout(r, 5));
    expect(fetched).toEqual([]);
    fail = false;
    await c.init();
    expect((await getJob(raw, 9, 'zh-Hans'))?.state).toBe('paused');
  });

  it('cancel removes the job; no provider pauses it', async () => {
    const t = await setup({ gate: true });
    await t.c.start(job(6, ['60']));
    await until(() => t.fetched.length === 1);
    const cancelled = t.c.cancel(6, 'zh-Hans');
    t.release();
    await cancelled;
    expect(await getJob(t.db, 6, 'zh-Hans')).toBeNull();
    expect(t.events[t.events.length - 1]).toEqual({ workId: 6, target: 'zh-Hans', job: null });

    const u = await setup({ noProvider: true });
    await u.c.start(job(7, ['70']));
    await until(async () => (await getJob(u.db, 7, 'zh-Hans'))?.state === 'paused');
    expect((await getJob(u.db, 7, 'zh-Hans'))?.error).toBe('provider');
  });
});
