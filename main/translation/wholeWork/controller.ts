// Keeps whole-work jobs moving while the app is open (design 6.5, decision D2): one job
// at a time, oldest first; pauses them all when the app goes to the background and
// goes on when it returns. Pause, resume and cancel come from the work page.

import type { SqlDb } from '../cache';
import type { TargetLang } from '../providers/types';
import {
  deleteJob,
  getJob,
  listJobs,
  pauseInterruptedJobs,
  startJob,
  updateJob,
  type TranslationJob,
} from './jobStore';
import { runJob, type Prepared } from './runner';

export interface ControllerDeps {
  db(): Promise<SqlDb>;
  now(): number;
  sleep(ms: number): Promise<void>;
  // The reader has just started or resumed a job: what stopped the provider before is theirs to judge.
  // The provider in use, null when there is none.
  asked(): Promise<{ providerId: string; model: string } | null>;
  // What to translate a job with, which is what its row names: null when no provider is set up,
  // 'changed' when it is not that one any more, 'language' when it cannot read the work, 'wish' when the
  // author does not want the work translated and the reader has not said yes to it.
  prepare(job: TranslationJob): Promise<Prepared | 'changed' | 'language' | 'wish' | null>;
  segments(workId: number, chapterId: string, signal?: AbortSignal): Promise<unknown>;
  mustAsk?(workId: number): Promise<boolean>;
}

export type JobEvent = { workId: number; target: TargetLang; job: TranslationJob | null };

const keyOf = (workId: number, target: string) => `${workId}:${target}`;

// After a failed pass (the database refused a write, as on a full disk), the loop
// waits this long before the next, doubling each time up to the maximum.
export const RETRY_MS = 5_000;
export const MAX_RETRY_MS = 5 * 60_000;

export function createJobController(deps: ControllerDeps) {
  const listeners = new Set<(e: JobEvent) => void>();
  let active = true;
  let loop: Promise<void> | null = null;
  type Run = { key: string; aborted: boolean; cancel: () => void; done: Promise<void> };
  let current: Run | null = null;
  let ready: Promise<void> | null = null;
  let failures = 0; // failed passes in a row
  let wake: (() => void) | null = null;

  const emit = (workId: number, target: TargetLang, job: TranslationJob | null) => {
    for (const l of [...listeners]) {
      try {
        l({ workId, target, job });
      } catch {
        // a listener's failure is its own
      }
    }
  };

  // Once per app run, before any job runs: a job left running by a killed app shows
  // as paused. A failure rejects (nothing runs) and the next call tries again.
  function init(): Promise<void> {
    if (!ready) {
      ready = deps
        .db()
        .then(db => pauseInterruptedJobs(db, deps.now()))
        .catch(e => {
          ready = null;
          throw e;
        });
    }
    return ready;
  }

  function stopCurrent() {
    if (current) {
      current.aborted = true;
      current.cancel();
    }
  }

  // Waits before the loop tries again after a failure, longer each time, so a job
  // whose row cannot be written does not spin. A kick (a job started or resumed, the
  // app back in front) or the background ends the wait early.
  function rest(): Promise<void> {
    failures += 1;
    const ms = Math.min(MAX_RETRY_MS, RETRY_MS * 2 ** Math.min(failures - 1, 16));
    return new Promise<void>(resolve => {
      wake = resolve;
      deps.sleep(ms).then(resolve, resolve);
    }).then(() => {
      wake = null;
    });
  }

  async function runLoop() {
    const db = await deps.db();
    for (;;) {
      if (!active) return;
      const [job] = await listJobs(db, 'running');
      // The app may have gone to the background during the read.
      if (!job || !active) return;
      let finished: () => void = () => undefined;
      const run: Run = {
        key: keyOf(job.workId, job.target),
        aborted: false,
        cancel: () => undefined,
        done: new Promise<void>(r => {
          finished = r;
        }),
      };
      current = run;
      let failed = false;
      try {
        const prepared = await deps.prepare(job).catch(() => null);
        if (run.aborted) continue;
        if (!prepared || typeof prepared === 'string') {
          const only = { createdAt: job.createdAt };
          const error = prepared ?? 'provider';
          await updateJob(db, job.workId, job.target, { state: 'paused', error }, deps.now(), only);
          emit(job.workId, job.target, await getJob(db, job.workId, job.target));
          failures = 0;
          continue;
        }
        await runJob(
          job,
          prepared,
          {
            db,
            now: deps.now,
            sleep: deps.sleep,
            segments: deps.segments,
            mustAsk: deps.mustAsk,
            onChange: j => {
              if (!run.aborted) emit(j.workId, j.target, j);
            },
          },
          {
            aborted: () => run.aborted,
            onAbort: cancel => {
              run.cancel = cancel;
            },
          },
        );
        failures = 0;
      } catch {
        // A run stopped by the reader or the background keeps the state they set.
        if (!run.aborted) {
          failed = true;
          const only = { createdAt: job.createdAt };
          await updateJob(db, job.workId, job.target, { state: 'paused', error: 'unknown' }, deps.now(), only).catch(() => {});
          emit(job.workId, job.target, await getJob(db, job.workId, job.target).catch(() => null));
        }
      } finally {
        current = null;
        finished();
      }
      // The pause above may not have been written either, leaving the job running.
      if (failed) await rest();
    }
  }

  function kick() {
    if (!active) return;
    if (loop) {
      wake?.();
      return;
    }
    loop = init()
      .then(runLoop)
      // init or a read failed: wait before the re-kick below tries again.
      .catch(() => rest())
      .finally(() => {
        loop = null;
        // A job started or resumed while the loop was winding down.
        if (active) {
          deps
            .db()
            .then(db => listJobs(db, 'running'))
            .then(jobs => {
              if (jobs.length) kick();
            })
            .catch(() => undefined);
        }
      });
  }

  // Stops the job's run, if it is the one running, and waits for its last write.
  async function stopAndSettle(key: string) {
    const run = current;
    if (run?.key !== key) return;
    run.aborted = true;
    run.cancel();
    await run.done;
  }

  return {
    init,
    subscribe(listener: (e: JobEvent) => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async get(workId: number, target: TargetLang): Promise<TranslationJob | null> {
      await init();
      return getJob(await deps.db(), workId, target);
    },
    async start(input: { workId: number; target: TargetLang; providerId: string; model: string; chapters: string[] }) {
      await init();
      const db = await deps.db();
      await deps.asked().catch(() => null);
      // As pause: take the old job out of the loop's reach first, then stop its run.
      await updateJob(db, input.workId, input.target, { state: 'paused' }, deps.now());
      await stopAndSettle(keyOf(input.workId, input.target));
      const job = await startJob(db, input, deps.now());
      emit(job.workId, job.target, job);
      kick();
      return job;
    },
    // The runner never writes 'running', so once this lands the job stays paused
    // (unless it was finishing its last chapter, when it is done). It changes only a
    // running job: one that finished first stays done, and one the runner paused
    // keeps its reason.
    async pause(workId: number, target: TargetLang) {
      await init();
      const db = await deps.db();
      await updateJob(db, workId, target, { state: 'paused', error: null }, deps.now(), { state: 'running' });
      // Shown at once, before the run has let go.
      emit(workId, target, await getJob(db, workId, target));
      await stopAndSettle(keyOf(workId, target));
      emit(workId, target, await getJob(db, workId, target));
    },
    async resume(workId: number, target: TargetLang) {
      await init();
      const db = await deps.db();
      const job = await getJob(db, workId, target);
      if (!job || job.state === 'done') return;
      // Whoever resumes it goes on with the provider in use now: the old one may have no balance.
      const provider = await deps.asked().catch(() => null);
      const patch = provider ? { state: 'running' as const, error: null, ...provider } : { state: 'paused' as const, error: 'provider' };
      await updateJob(db, workId, target, patch, deps.now(), { createdAt: job.createdAt });
      emit(workId, target, await getJob(db, workId, target));
      kick();
    },
    // Cancel keeps what is translated: only the job goes.
    async cancel(workId: number, target: TargetLang) {
      await init();
      const db = await deps.db();
      await deleteJob(db, workId, target);
      emit(workId, target, null);
      await stopAndSettle(keyOf(workId, target));
    },
    // The app came to the foreground (true) or went to the background (false).
    setActive(next: boolean) {
      active = next;
      if (next) kick();
      else {
        stopCurrent();
        wake?.();
      }
    },
    kick,
  };
}

export type JobController = ReturnType<typeof createJobController>;
