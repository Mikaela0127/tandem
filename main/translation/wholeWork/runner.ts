// Runs one whole-work translation job (design 6.5): chapter by chapter, in order, each
// fetched (paced as a bulk AO3 request), segmented exactly as the reader segments it,
// and translated through a reader session at low priority, so the open chapter always
// goes first. Cached paragraphs cost nothing, so a restarted job skips ahead quickly.

import { chapterKey, type SqlDb } from '../cache';
import {
  createReaderSession,
  segmentListProblem,
  type ReaderSession,
  type SessionDeps,
  type SessionInput,
} from '../readerSession';
import { updateJob, type TranslationJob } from './jobStore';

export const JOB_PRIORITY = 1_000_000;
export const FETCH_ATTEMPTS = 3;
const BACKOFF_MS = 5_000;

// What the job translates with: the active provider, read when the job (re)starts.
export interface Prepared {
  providerId: string;
  model: string;
  session: Pick<SessionDeps, 'adapter' | 'scheduler' | 'limits'>;
  input: Omit<SessionInput, 'key'>;
}

export interface RunnerDeps {
  db: SqlDb;
  now(): number;
  sleep(ms: number): Promise<void>;
  // The segments of one chapter, as the reader's page would send them.
  segments(workId: number, chapterId: string): Promise<unknown>;
  onChange(job: TranslationJob): void;
  createSession?: typeof createReaderSession;
}

export interface JobControl {
  aborted(): boolean;
  // Called with a function that cancels the chapter in progress.
  onAbort(cancel: () => void): void;
}

export type ChapterOutcome =
  | { kind: 'done'; chars: number; failed: number; total: number }
  | { kind: 'halt'; error: string }
  | { kind: 'aborted' };

// Paragraphs that still fail after the scheduler's retries and one more pass over the
// chapter. A few (a paragraph one engine will not take) let the job go on: the reader
// sees their retry chips. Many (an outage) pause the job on that chapter.
export function failuresTolerated(failed: number, total: number): boolean {
  return failed === 0 || (failed <= Math.max(1, Math.floor(total * 0.02)) && failed * 2 < total);
}

function plainLength(raw: unknown): number {
  if (!Array.isArray(raw)) return 0;
  return raw.reduce((n, s) => n + (typeof s?.text === 'string' ? s.text.length : 0), 0);
}

export function translateChapter(
  job: TranslationJob,
  chapterId: string,
  segments: unknown,
  prepared: Prepared,
  deps: RunnerDeps,
  control: JobControl,
): Promise<ChapterOutcome> {
  return new Promise(resolve => {
    let session: ReaderSession | null = null;
    let settled = false;
    const finish = (outcome: ChapterOutcome) => {
      if (settled) return;
      settled = true;
      session?.dispose();
      resolve(outcome);
    };
    // A list the session would ignore must not pass for an empty chapter.
    if (segmentListProblem(segments)) {
      finish({ kind: 'halt', error: 'segments' });
      return;
    }
    const create = deps.createSession ?? createReaderSession;
    try {
      session = create(
        { ...prepared.input, key: chapterKey(job.workId, chapterId, job.target) },
        {
          ...prepared.session,
          db: deps.db,
          providerId: prepared.providerId,
          send: () => undefined,
          approve: () => true, // the whole work was approved at start
          priorityBase: JOB_PRIORITY,
          tagPrefix: 'job:',
          onProgress: p => {
            if (p.error) finish({ kind: 'halt', error: p.error.kind });
            else if (!p.running && !p.approval && p.done + p.failed + p.declined >= p.total) {
              finish({ kind: 'done', chars: plainLength(segments), failed: p.failed, total: p.total });
            }
          },
        },
      );
    } catch {
      finish({ kind: 'halt', error: 'unknown' });
      return;
    }
    control.onAbort(() => finish({ kind: 'aborted' }));
    if (control.aborted()) {
      finish({ kind: 'aborted' });
      return;
    }
    session.onSegments(segments).then(
      () => {
        // Nothing to translate (every block is already Chinese, or none has text).
        const p = session?.progress();
        if (p && p.total === 0) finish({ kind: 'done', chars: 0, failed: 0, total: 0 });
      },
      () => finish({ kind: 'halt', error: 'unknown' }),
    );
  });
}

// Runs the job from its next chapter until it is done, pauses on an error, or is
// aborted (the app went to the background, or the reader paused it). Returns the job
// as it was left.
export async function runJob(
  start: TranslationJob,
  prepared: Prepared,
  deps: RunnerDeps,
  control: JobControl,
): Promise<TranslationJob> {
  let job = { ...start, providerId: prepared.providerId, model: prepared.model };
  const save = async (patch: Partial<TranslationJob>) => {
    job = { ...job, ...patch, updatedAt: deps.now() };
    // Only this job's row: a restart replaces it with a newer one.
    await updateJob(deps.db, job.workId, job.target, patch, job.updatedAt, job.createdAt);
    deps.onChange(job);
  };
  // The state stays as the controller set it: a pause written meanwhile must stand.
  await save({ error: null, providerId: prepared.providerId, model: prepared.model });

  for (let i = job.nextIndex; i < job.chapters.length; i++) {
    if (control.aborted()) return job;
    const chapterId = job.chapters[i];

    let segments: unknown = null;
    for (let attempt = 0; attempt < FETCH_ATTEMPTS; attempt++) {
      try {
        segments = await deps.segments(job.workId, chapterId);
        break;
      } catch {
        if (control.aborted()) return job;
        if (attempt === FETCH_ATTEMPTS - 1) {
          await save({ state: 'paused', error: 'fetch' });
          return job;
        }
        await deps.sleep(BACKOFF_MS * 2 ** attempt);
      }
    }
    if (control.aborted()) return job;

    let outcome = await translateChapter(job, chapterId, segments, prepared, deps, control);
    // One more pass for paragraphs that failed: the rest come from the cache.
    if (outcome.kind === 'done' && outcome.failed > 0) {
      outcome = await translateChapter(job, chapterId, segments, prepared, deps, control);
    }
    if (outcome.kind === 'aborted') return job;
    if (outcome.kind === 'halt') {
      await save({ state: 'paused', error: outcome.error });
      return job;
    }
    if (!failuresTolerated(outcome.failed, outcome.total)) {
      await save({ state: 'paused', error: 'failed' });
      return job;
    }
    await save({ nextIndex: i + 1, charsDone: job.charsDone + outcome.chars });
  }
  await save({ state: 'done', error: null });
  return job;
}
