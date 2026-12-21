import { nodeDb } from './helpers/nodeDb';
import { chapterKey, lookupChapter, migrateCache } from '../../main/translation/cache';
import type { Scheduler, SchedulerJob } from '../../main/translation/scheduler';
import { TranslationError, type BatchRequest, type BatchResult } from '../../main/translation/providers/types';
import { getJob, startJob } from '../../main/translation/wholeWork/jobStore';
import { JOB_PRIORITY, failuresTolerated, runJob, type Prepared, type RunnerDeps } from '../../main/translation/wholeWork/runner';

function scheduler(): Scheduler & { jobs: SchedulerJob[] } {
  const jobs: SchedulerJob[] = [];
  return {
    jobs,
    submit(job: SchedulerJob) {
      jobs.push(job);
      const c = new AbortController();
      return Promise.resolve().then(() => job.run(c.signal));
    },
    cancelChapter() {},
    state: () => ({ status: 'running' }),
    subscribe: () => () => undefined,
    resume() {},
    dispose() {},
  } as any;
}

const translateAll = (req: BatchRequest): BatchResult => ({
  translations: new Map(req.segments.map(s => [s.index, `譯${s.text}`])),
  finish: 'complete',
  model: 'm1',
  usage: { inputTokens: 1, outputTokens: 1 },
});

async function setup(reply: (r: BatchRequest) => BatchResult | Promise<BatchResult> = translateAll) {
  const db = nodeDb();
  await migrateCache(db);
  const requests: BatchRequest[] = [];
  const sched = scheduler();
  const prepared: Prepared = {
    providerId: 'p1',
    model: 'm1',
    session: {
      adapter: { kind: 'openai-compatible', model: 'm1', translateBatch: async (r: BatchRequest) => {
        requests.push(r);
        return reply(r);
      }, testConnection: async () => ({ sample: '', ms: 0 }) } as any,
      scheduler: sched,
      limits: { concurrency: 1, batchSegments: 5, batchChars: 2500 },
    },
    input: { work: { title: 'W', fandoms: [], relationships: [], characters: [] } },
  };
  const fetched: string[] = [];
  const sleeps: number[] = [];
  let failFirst = 0;
  const deps: RunnerDeps = {
    db,
    now: () => 100,
    sleep: async ms => {
      sleeps.push(ms);
    },
    segments: async (_w, ch) => {
      fetched.push(ch);
      if (failFirst > 0) {
        failFirst -= 1;
        throw new Error('fetch failed');
      }
      return [
        { seg: 0, text: `Chapter ${ch} first.`, kind: 'body' },
        { seg: 1, text: `Chapter ${ch} second.`, kind: 'body' },
      ];
    },
    onChange: () => undefined,
  };
  const control = { aborted: () => false, onAbort: () => undefined };
  const job = await startJob(db, { workId: 9, target: 'zh-Hans', providerId: 'p0', model: 'm0', chapters: ['11', '12'] }, 1);
  return { db, requests, sched, prepared, deps, control, job, fetched, sleeps, failNext: (n: number) => (failFirst = n) };
}

describe('whole-work runner', () => {
  it('translates every chapter at low priority, retrying a failed fetch', async () => {
    const t = await setup();
    t.failNext(1);
    const left = await runJob(t.job, t.prepared, t.deps, t.control);
    expect(left).toMatchObject({ state: 'done', nextIndex: 2, providerId: 'p1', model: 'm1' });
    expect(await getJob(t.db, 9, 'zh-Hans')).toMatchObject({ state: 'done', nextIndex: 2 });
    expect(t.fetched).toEqual(['11', '11', '12']);
    expect(t.sleeps).toEqual([5000]);
    expect(t.sched.jobs.every(j => j.priority >= JOB_PRIORITY)).toBe(true);
    expect((await lookupChapter(t.db, chapterKey(9, 12, 'zh-Hans'))).size).toBe(2);
  });

  it('a cached chapter sends nothing; a restarted job goes on from where it was', async () => {
    const t = await setup();
    await runJob(t.job, t.prepared, t.deps, t.control);
    const before = t.requests.length;
    const again = await startJob(t.db, { workId: 9, target: 'zh-Hans', providerId: 'p1', model: 'm1', chapters: ['11', '12'] }, 2);
    expect(await runJob(again, t.prepared, t.deps, t.control)).toMatchObject({ state: 'done' });
    expect(t.requests.length).toBe(before);
  });

  it('pauses on a halting error without advancing', async () => {
    const t = await setup(() => {
      throw new TranslationError('quota');
    });
    const left = await runJob(t.job, t.prepared, t.deps, t.control);
    expect(left).toMatchObject({ state: 'paused', error: 'quota', nextIndex: 0 });
  });

  it('pauses on a chapter whose paragraphs failed, and on a list the session would ignore', async () => {
    const t = await setup(() => ({ translations: new Map(), finish: 'complete', model: 'm1', usage: { inputTokens: 1, outputTokens: 1 } }) as any);
    expect(await runJob(t.job, t.prepared, t.deps, t.control)).toMatchObject({ state: 'paused', error: 'failed', nextIndex: 0, charsDone: 0 });
    const u = await setup();
    u.deps.segments = async () => 'not a list';
    expect(await runJob(u.job, u.prepared, u.deps, u.control)).toMatchObject({ state: 'paused', error: 'segments', nextIndex: 0 });
  });

  it('tolerates a few paragraphs that still fail after a second pass, not many', async () => {
    expect([failuresTolerated(0, 0), failuresTolerated(6, 300), failuresTolerated(7, 300)]).toEqual([true, true, false]);
    expect([failuresTolerated(1, 2), failuresTolerated(1, 3), failuresTolerated(3, 3)]).toEqual([false, true, false]);
    // Chapter 11's first paragraph fails every time; the rest translate.
    const t = await setup(r => ({
      translations: new Map(r.segments.filter(s => !s.text.startsWith('Chapter 11 first')).map(s => [s.index, `譯${s.text}`])),
      finish: 'complete',
      model: 'm1',
      usage: { inputTokens: 1, outputTokens: 1 },
    }));
    t.deps.segments = async (_w, ch) =>
      Array.from({ length: 60 }, (_, i) => ({ seg: i, text: i === 0 ? `Chapter ${ch} first.` : `Chapter ${ch} line ${i}.`, kind: 'body' }));
    expect(await runJob(t.job, t.prepared, t.deps, t.control)).toMatchObject({ state: 'done', nextIndex: 2 });
    const firstPassSends = t.requests.filter(r => r.segments.some(s => s.text === 'Chapter 11 first.')).length;
    expect(firstPassSends).toBeGreaterThanOrEqual(2);
  });

  it('keeps its scheduler entries apart from the reader of the same chapter', async () => {
    const t = await setup();
    await runJob(t.job, t.prepared, t.deps, t.control);
    expect(t.sched.jobs.every(j => j.chapterId.startsWith('job:'))).toBe(true);
  });

  it('pauses after three failed fetches', async () => {
    const t = await setup();
    t.failNext(3);
    expect(await runJob(t.job, t.prepared, t.deps, t.control)).toMatchObject({ state: 'paused', error: 'fetch', nextIndex: 0 });
    expect(t.sleeps).toEqual([5000, 10000]);
  });

  it('stops when aborted, leaving the chapter to do again', async () => {
    const t = await setup();
    let aborted = false;
    let cancel: () => void = () => undefined;
    const slow = setupAbort();
    function setupAbort() {
      return {
        aborted: () => aborted,
        onAbort: (fn: () => void) => {
          cancel = fn;
        },
      };
    }
    t.prepared.session.adapter.translateBatch = async () => {
      aborted = true;
      cancel();
      return new Promise<BatchResult>(() => undefined);
    };
    const left = await runJob(t.job, t.prepared, t.deps, slow);
    expect(left).toMatchObject({ state: 'running', nextIndex: 0 });
  });
});
