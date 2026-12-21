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
  // What to translate a job with; null when no provider is set up.
  prepare(job: TranslationJob): Promise<Prepared | null>;
  segments(workId: number, chapterId: string): Promise<unknown>;
}

export type JobEvent = { workId: number; target: TargetLang; job: TranslationJob | null };

const keyOf = (workId: number, target: string) => `${workId}:${target}`;

export function createJobController(deps: ControllerDeps) {
  const listeners = new Set<(e: JobEvent) => void>();
  let active = true;
  let loop: Promise<void> | null = null;
  type Run = { key: string; aborted: boolean; cancel: () => void; done: Promise<void> };
  let current: Run | null = null;
  let ready: Promise<void> | null = null;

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

  async function runLoop() {
    const db = await deps.db();
    for (;;) {
      if (!active) return;
      const [job] = await listJobs(db, 'running');
      if (!job) return;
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
      try {
        const prepared = await deps.prepare(job).catch(() => null);
        if (run.aborted) continue;
        if (!prepared) {
          await updateJob(db, job.workId, job.target, { state: 'paused', error: 'provider' }, deps.now(), job.createdAt);
          emit(job.workId, job.target, await getJob(db, job.workId, job.target));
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
      } catch {
        // A run stopped by the reader or the background keeps the state they set.
        if (!run.aborted) {
          await updateJob(db, job.workId, job.target, { state: 'paused', error: 'unknown' }, deps.now(), job.createdAt).catch(() => {});
          emit(job.workId, job.target, await getJob(db, job.workId, job.target).catch(() => null));
        }
      } finally {
        current = null;
        finished();
      }
    }
  }

  function kick() {
    if (loop || !active) return;
    loop = init()
      .then(runLoop)
      .catch(() => undefined)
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
      // As pause: take the old job out of the loop's reach first, then stop its run.
      await updateJob(db, input.workId, input.target, { state: 'paused' }, deps.now());
      await stopAndSettle(keyOf(input.workId, input.target));
      const job = await startJob(db, input, deps.now());
      emit(job.workId, job.target, job);
      kick();
      return job;
    },
    // The runner never writes 'running', so once this lands the job stays paused
    // (unless it was finishing its last chapter, when it is done).
    async pause(workId: number, target: TargetLang) {
      await init();
      const db = await deps.db();
      await updateJob(db, workId, target, { state: 'paused', error: null }, deps.now());
      // Shown at once; the run may take a while to let go (a chapter download).
      emit(workId, target, await getJob(db, workId, target));
      await stopAndSettle(keyOf(workId, target));
      emit(workId, target, await getJob(db, workId, target));
    },
    async resume(workId: number, target: TargetLang) {
      await init();
      const db = await deps.db();
      const job = await getJob(db, workId, target);
      if (!job || job.state === 'done') return;
      await updateJob(db, workId, target, { state: 'running', error: null }, deps.now());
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
      if (!next) stopCurrent();
      else kick();
    },
    kick,
  };
}

export type JobController = ReturnType<typeof createJobController>;
