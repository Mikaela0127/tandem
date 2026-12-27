import { nodeDb } from './helpers/nodeDb';
import { migrateCache, type SqlDb } from '../../main/translation/cache';
import type { Scheduler, SchedulerJob } from '../../main/translation/scheduler';
import type { BatchRequest, BatchResult } from '../../main/translation/providers/types';
import { getJob, startJob as storeStart } from '../../main/translation/wholeWork/jobStore';
import { RETRY_MS, createJobController, type JobEvent } from '../../main/translation/wholeWork/controller';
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
    asked: async () => ({ providerId: 'p1', model: 'm1' }),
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

const segs = (ch: string) => [{ seg: 0, text: `Text of ${ch}.`, kind: 'body' }];

// Settles with `p`, or with 'stuck' if `p` has not settled within a few timer turns.
function settlesSoon<T>(p: Promise<T>): Promise<T | 'stuck'> {
  return Promise.race([p, new Promise<'stuck'>(r => setTimeout(() => r('stuck'), 50))]);
}

// The cache database with writes that fail while `broken()` is true (a full disk).
function failingWrites(raw: SqlDb, broken: () => boolean): SqlDb {
  return {
    executeSql: (sql, params) =>
      broken() && !/^\s*SELECT/i.test(sql) ? Promise.reject(new Error('SQLITE_FULL')) : raw.executeSql(sql, params),
    sqlBatch: statements => raw.sqlBatch(statements),
  };
}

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
      asked: async () => ({ providerId: 'p1', model: 'm1' }),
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

  it('pause, restart and cancel do not wait for a chapter fetch to come back', async () => {
    const t = await setup({ gate: true }); // the fetch never comes back unless released
    await t.c.start(job(10, ['100', '101']));
    await until(() => t.fetched.length === 1);
    expect(await settlesSoon(t.c.pause(10, 'zh-Hans'))).toBeUndefined();
    await t.c.resume(10, 'zh-Hans');
    await until(() => t.fetched.length === 2);
    expect(await settlesSoon(t.c.start(job(10, ['102'])))).toMatchObject({ chapters: ['102'] });
    await until(() => t.fetched.length === 3);
    expect(await settlesSoon(t.c.cancel(10, 'zh-Hans'))).toBeUndefined();
    expect(t.fetched).toEqual(['100', '100', '102']);
  });

  it('a pause that lands after the job finished leaves it done', async () => {
    const t = await setup();
    await t.c.start(job(11, ['110']));
    await until(async () => (await getJob(t.db, 11, 'zh-Hans'))?.state === 'done');
    await t.c.pause(11, 'zh-Hans');
    expect(await getJob(t.db, 11, 'zh-Hans')).toMatchObject({ state: 'done', nextIndex: 1, error: null });
    expect(t.events[t.events.length - 1].job).toMatchObject({ state: 'done' });
  });

  it('does not start a job when the app went to the background during the read', async () => {
    const raw = nodeDb();
    await migrateCache(raw);
    const fetched: string[] = [];
    let armed = false;
    const db: SqlDb = {
      async executeSql(sql, params) {
        const res = await raw.executeSql(sql, params);
        if (armed && /WHERE state = \?/.test(sql)) {
          armed = false;
          c.setActive(false);
        }
        return res;
      },
      sqlBatch: statements => raw.sqlBatch(statements),
    };
    const c = createJobController({
      db: async () => db,
      now: () => 5,
      sleep: async () => undefined,
      asked: async () => ({ providerId: 'p1', model: 'm1' }),
      prepare: async () => prepared(),
      segments: async (_w, ch) => {
        fetched.push(ch);
        return segs(ch);
      },
    });
    armed = true;
    await c.start(job(12, ['120']));
    await new Promise(r => setTimeout(r, 5));
    expect(fetched).toEqual([]);
    expect(await getJob(raw, 12, 'zh-Hans')).toMatchObject({ state: 'running', nextIndex: 0 });
    c.setActive(true);
    await until(async () => (await getJob(raw, 12, 'zh-Hans'))?.state === 'done');
  });

  it('waits longer after each pass the database fails, rather than spin; a kick ends the wait', async () => {
    const raw = nodeDb();
    await migrateCache(raw);
    let broken = false;
    let breakOnPrepare = true;
    let passes = 0;
    const sleeps: number[] = [];
    let wakeUp: () => void = () => undefined;
    const c = createJobController({
      db: async () => failingWrites(raw, () => broken),
      now: () => 5,
      sleep: ms => {
        sleeps.push(ms);
        return new Promise<void>(r => (wakeUp = r));
      },
      asked: async () => ({ providerId: 'p1', model: 'm1' }),
      prepare: async () => {
        passes += 1;
        if (breakOnPrepare) broken = true;
        if (passes > 5) c.setActive(false); // ends a spinning loop
        return prepared();
      },
      segments: async (_w, ch) => segs(ch),
    });
    await c.start(job(13, ['130']));
    await until(() => sleeps.length === 1);
    expect([passes, sleeps]).toEqual([1, [RETRY_MS]]);
    expect((await getJob(raw, 13, 'zh-Hans'))?.state).toBe('running');
    wakeUp();
    await until(() => sleeps.length === 2);
    expect([passes, sleeps]).toEqual([2, [RETRY_MS, 2 * RETRY_MS]]);
    // The disk has room again; resuming (a kick) goes on at once.
    broken = false;
    breakOnPrepare = false;
    c.kick();
    await until(async () => (await getJob(raw, 13, 'zh-Hans'))?.state === 'done');
    expect(passes).toBe(3);
  });

  it('waits before trying again when init cannot write', async () => {
    const raw = nodeDb();
    await migrateCache(raw);
    await storeStart(raw, job(14, ['140']), 1); // left running by a killed app
    let inits = 0;
    const sleeps: number[] = [];
    let wakeUp: () => void = () => undefined;
    const c = createJobController({
      db: async () => ({
        executeSql: (sql, params) => {
          if (/SET state = 'paused'/.test(sql)) {
            inits += 1;
            if (inits > 5) c.setActive(false); // ends a spinning loop
            return Promise.reject(new Error('SQLITE_FULL'));
          }
          return raw.executeSql(sql, params);
        },
        sqlBatch: statements => raw.sqlBatch(statements),
      }),
      now: () => 5,
      sleep: ms => {
        sleeps.push(ms);
        return new Promise<void>(r => (wakeUp = r));
      },
      asked: async () => ({ providerId: 'p1', model: 'm1' }),
      prepare: async () => prepared(),
      segments: async (_w, ch) => segs(ch),
    });
    c.kick();
    await until(() => sleeps.length === 1);
    expect([inits, sleeps]).toEqual([1, [RETRY_MS]]);
    wakeUp();
    await until(() => sleeps.length === 2);
    expect([inits, sleeps]).toEqual([2, [RETRY_MS, 2 * RETRY_MS]]);
    c.setActive(false);
  });
});
