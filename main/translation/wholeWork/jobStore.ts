// Whole-work translation jobs in translations.db (design 6.5): one row per work and
// target, holding the chapter list taken at start and how far the job got.

import { toIntId, type SqlDb } from '../cache';
import type { TargetLang } from '../providers/types';

export type JobState = 'running' | 'paused' | 'done';

export interface TranslationJob {
  workId: number;
  target: TargetLang;
  providerId: string;
  model: string;
  chapters: string[]; // CO3's chapter ids, in reading order, as given at start
  nextIndex: number;
  state: JobState;
  error: string | null; // why it paused: an error kind, 'fetch', or null
  charsDone: number;
  createdAt: number;
  updatedAt: number;
}

const STATES: ReadonlySet<string> = new Set(['running', 'paused', 'done']);

function rowToJob(r: Record<string, unknown>): TranslationJob | null {
  let chapters: unknown;
  try {
    chapters = JSON.parse(String(r.chapters));
  } catch {
    return null;
  }
  if (!Array.isArray(chapters) || !STATES.has(String(r.state))) return null;
  return {
    workId: Number(r.work_id),
    target: r.target_lang as TargetLang,
    providerId: String(r.provider_id),
    model: String(r.model),
    chapters: chapters.map(String),
    nextIndex: Number(r.next_index),
    state: r.state as JobState,
    error: r.error == null ? null : String(r.error),
    charsDone: Number(r.chars_done),
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
  };
}

function rows(res: { rows: { length: number; item(i: number): any } }): TranslationJob[] {
  const out: TranslationJob[] = [];
  for (let i = 0; i < res.rows.length; i++) {
    const job = rowToJob(res.rows.item(i));
    if (job) out.push(job);
  }
  return out;
}

export async function getJob(db: SqlDb, workId: unknown, target: TargetLang): Promise<TranslationJob | null> {
  const [res] = await db.executeSql('SELECT * FROM translation_job WHERE work_id = ? AND target_lang = ?', [
    toIntId(workId, 'work id'),
    target,
  ]);
  return rows(res as any)[0] ?? null;
}

export async function listJobs(db: SqlDb, state?: JobState): Promise<TranslationJob[]> {
  const [res] = state
    ? await db.executeSql('SELECT * FROM translation_job WHERE state = ? ORDER BY updated_at', [state])
    : await db.executeSql('SELECT * FROM translation_job ORDER BY updated_at');
  return rows(res as any);
}

// Starts (or restarts) the job for a work and target. A finished or cancelled job's
// row is replaced; chapters already in the cache are skipped quickly when it runs.
export async function startJob(
  db: SqlDb,
  job: Pick<TranslationJob, 'workId' | 'target' | 'providerId' | 'model' | 'chapters'>,
  now: number,
): Promise<TranslationJob> {
  const workId = toIntId(job.workId, 'work id');
  const chapters = job.chapters.map(String).filter(Boolean);
  if (!chapters.length) throw new Error('A job needs at least one chapter');
  for (const c of chapters) toIntId(c, 'chapter id'); // throws on a bad id
  await db.executeSql(
    `INSERT OR REPLACE INTO translation_job
       (work_id, target_lang, provider_id, model, chapters, next_index, state, error,
        chars_done, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 0, 'running', NULL, 0, ?, ?)`,
    [workId, job.target, job.providerId, job.model, JSON.stringify(chapters), now, now],
  );
  return (await getJob(db, workId, job.target))!;
}

export async function updateJob(
  db: SqlDb,
  workId: number,
  target: TargetLang,
  patch: Partial<Pick<TranslationJob, 'nextIndex' | 'state' | 'error' | 'charsDone' | 'providerId' | 'model'>>,
  now: number,
  // When given, the row changes only if it is still this job (not one started since)
  // and only if it is in this state.
  only: { createdAt?: number; state?: JobState } = {},
): Promise<void> {
  const sets: string[] = [];
  const args: unknown[] = [];
  const col: Record<string, string> = {
    nextIndex: 'next_index',
    state: 'state',
    error: 'error',
    charsDone: 'chars_done',
    providerId: 'provider_id',
    model: 'model',
  };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined || !Object.prototype.hasOwnProperty.call(col, k)) continue;
    if (k === 'state' && !STATES.has(String(v))) throw new Error(`Bad job state ${String(v)}`);
    sets.push(`${col[k]} = ?`);
    args.push(v);
  }
  sets.push('updated_at = ?');
  args.push(now, workId, target);
  let where = 'work_id = ? AND target_lang = ?';
  if (only.createdAt != null) {
    where += ' AND created_at = ?';
    args.push(only.createdAt);
  }
  if (only.state != null) {
    if (!STATES.has(only.state)) throw new Error(`Bad job state ${String(only.state)}`);
    where += ' AND state = ?';
    args.push(only.state);
  }
  await db.executeSql(`UPDATE translation_job SET ${sets.join(', ')} WHERE ${where}`, args);
}

export async function deleteJob(db: SqlDb, workId: number, target: TargetLang): Promise<void> {
  await db.executeSql('DELETE FROM translation_job WHERE work_id = ? AND target_lang = ?', [workId, target]);
}

// After the app was killed, a job that was running shows as paused (design 6.5).
export async function pauseInterruptedJobs(db: SqlDb, now: number): Promise<void> {
  await db.executeSql("UPDATE translation_job SET state = 'paused', updated_at = ? WHERE state = 'running'", [now]);
}
