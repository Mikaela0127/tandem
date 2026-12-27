// Translation cache (translation design, section 9): one row per paragraph per target
// language in its own SQLite file, translations.db, plus one usage row per provider
// call (section 10).
//
// This file has no React Native import: the database is passed in, so the SQL runs
// under Node's built-in SQLite in tests. `cacheDb.ts` opens the real file.
//
// Nothing is evicted automatically: every row cost the reader money. Rows are deleted
// only by the reader (storage screen) or overwritten by a retranslation.

import { idNow, onlyChapterId } from '../storage/chapterIds';
import type { TargetLang, Usage } from './providers/types';

// The subset of react-native-sqlite-storage (promise mode) used here.
export interface SqlRows {
  length: number;
  item(i: number): any;
}
export interface SqlResult {
  rows: SqlRows;
  rowsAffected?: number;
  insertId?: number;
}
export interface SqlDb {
  executeSql(sql: string, params?: unknown[]): Promise<[SqlResult]>;
  // Runs every statement in one transaction; all or nothing.
  sqlBatch(statements: [string, unknown[]][]): Promise<unknown>;
}

export const CACHE_SCHEMA_VERSION = 4;

const SCHEMA_V1: string[] = [
  `CREATE TABLE IF NOT EXISTS translation_segment (
     work_id        INTEGER NOT NULL,
     chapter_id     INTEGER NOT NULL,
     seg_index      INTEGER NOT NULL,
     source_hash    TEXT    NOT NULL,
     target_lang    TEXT    NOT NULL,
     translation    TEXT    NOT NULL,
     provider_id    TEXT    NOT NULL,
     model          TEXT    NOT NULL,
     prompt_version INTEGER NOT NULL,
     glossary_rev   TEXT,
     created_at     INTEGER NOT NULL,
     PRIMARY KEY (work_id, chapter_id, source_hash, target_lang)
   )`,
  `CREATE INDEX IF NOT EXISTS translation_segment_by_chapter
     ON translation_segment (work_id, chapter_id, target_lang, seg_index)`,
  `CREATE TABLE IF NOT EXISTS translation_usage (
     id                  INTEGER PRIMARY KEY,
     created_at          INTEGER NOT NULL,
     provider_id         TEXT    NOT NULL,
     model               TEXT    NOT NULL,
     work_id             INTEGER,
     chapter_id          INTEGER,
     source_chars        INTEGER NOT NULL,
     input_tokens        INTEGER,
     cached_input_tokens INTEGER,
     cache_write_tokens  INTEGER,
     output_tokens       INTEGER,
     billed_chars        INTEGER
   )`,
  `CREATE INDEX IF NOT EXISTS translation_usage_by_time
     ON translation_usage (provider_id, created_at)`,
];

// Whole-work translation jobs (design 6.5), one per work and target.
const SCHEMA_V2: string[] = [
  `CREATE TABLE IF NOT EXISTS translation_job (
     work_id     INTEGER NOT NULL,
     target_lang TEXT    NOT NULL,
     provider_id TEXT    NOT NULL,
     model       TEXT    NOT NULL,
     chapters    TEXT    NOT NULL,
     next_index  INTEGER NOT NULL DEFAULT 0,
     state       TEXT    NOT NULL,
     error       TEXT,
     chars_done  INTEGER NOT NULL DEFAULT 0,
     created_at  INTEGER NOT NULL,
     updated_at  INTEGER NOT NULL,
     PRIMARY KEY (work_id, target_lang)
   )`,
];

// AO3 tag translations (design 11.1), one per tag and target. Tags repeat across
// works, so each is paid for once. `source` is 'provider' for now; glossary results
// are computed when shown and not stored. `glossary_key` is what the glossary gave the
// tag when it was sent (readerSession paragraphGlossaryKey, NULL for nothing): a row
// is used only while the glossary still gives the tag the same.
const SCHEMA_V3: string[] = [
  `CREATE TABLE IF NOT EXISTS tag_translation (
     tag          TEXT    NOT NULL,
     target_lang  TEXT    NOT NULL,
     translation  TEXT    NOT NULL,
     source       TEXT    NOT NULL,
     provider_id  TEXT,
     model        TEXT,
     glossary_key TEXT,
     created_at   INTEGER NOT NULL,
     PRIMARY KEY (tag, target_lang)
   )`,
];

// Titles and summaries of works in AO3 listings (search results), one per text, field
// and target, so a work met again in another search or list costs nothing. Keyed by
// the text itself: an edited title or summary is simply another row. `glossary_key`
// as for tags.
const SCHEMA_V4: string[] = [
  `CREATE TABLE IF NOT EXISTS result_translation (
     field        TEXT    NOT NULL,
     text         TEXT    NOT NULL,
     target_lang  TEXT    NOT NULL,
     translation  TEXT    NOT NULL,
     source       TEXT    NOT NULL,
     provider_id  TEXT,
     model        TEXT,
     glossary_key TEXT,
     created_at   INTEGER NOT NULL,
     PRIMARY KEY (field, text, target_lang)
   )`,
];

export class CacheError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CacheError';
  }
}

// --- Ids -----------------------------------------------------------------------------

// CO3 mixes string and integer ids, and gives one-shots the synthetic chapter id
// -workId. Everything is stored as an integer.
export function toIntId(value: unknown, what = 'id'): number {
  let n: number;
  if (typeof value === 'number') n = value;
  else if (typeof value === 'string' && /^\s*-?\d+\s*$/.test(value)) n = Number(value.trim());
  else throw new CacheError(`Invalid ${what}`);
  if (!Number.isSafeInteger(n)) throw new CacheError(`Invalid ${what}`);
  return n;
}

export interface ChapterKey {
  workId: number;
  chapterId: number;
  target: TargetLang;
}

export function chapterKey(workId: unknown, chapterId: unknown, target: TargetLang): ChapterKey {
  if (target !== 'zh-Hans' && target !== 'zh-Hant') throw new CacheError('Invalid target');
  return { workId: toIntId(workId, 'work id'), chapterId: toIntId(chapterId, 'chapter id'), target };
}

// Who translated a row: the preset id, or `custom:<config id>` for custom endpoints
// (two custom configurations are different services).
export function providerIdFor(config: { id: string; presetId: string }): string {
  return config.presetId === 'custom' ? `custom:${config.id}` : config.presetId;
}

// --- Source hash ---------------------------------------------------------------------

// The text as the reader sees it, normalised so that markup-free differences do not
// miss the cache: NFC, CR/CRLF to LF, runs of other whitespace (NBSP included) to
// one space, each line trimmed, then the whole trimmed. Line breaks are kept: they
// are part of the segment (section 6.1).
export function normaliseSource(text: string): string {
  return text
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map(line => line.replace(/[^\S\n]+/g, ' ').trim())
    .join('\n')
    .trim();
}

// cyrb53 by bryc (public domain): a 53-bit non-cryptographic string hash.
/* eslint-disable no-bitwise */
function cyrb53(str: string, seed = 0): number {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}
/* eslint-enable no-bitwise */

// `<hash in base 36>-<length in base 36>` of the normalised text. Keyed per chapter, so
// collisions are negligible.
export function segmentHash(text: string): string {
  const norm = normaliseSource(text);
  return `${cyrb53(norm).toString(36)}-${norm.length.toString(36)}`;
}

// --- Opening and schema --------------------------------------------------------------

async function userVersion(db: SqlDb): Promise<number> {
  const [res] = await db.executeSql('PRAGMA user_version');
  const row = res.rows.length ? res.rows.item(0) : null;
  const v = row ? Number(row.user_version) : 0;
  return Number.isFinite(v) ? v : 0;
}

// Creates or upgrades the schema. Idempotent: every statement is IF NOT EXISTS, so an
// older file gets only what it lacks. A file from a newer app version (higher
// user_version) is left as it is: its tables are a superset this code can read.
export async function migrateCache(db: SqlDb): Promise<void> {
  const version = await userVersion(db);
  if (version >= CACHE_SCHEMA_VERSION) return;
  await db.sqlBatch([
    ...[...SCHEMA_V1, ...SCHEMA_V2, ...SCHEMA_V3, ...SCHEMA_V4].map(sql => [sql, []] as [string, unknown[]]),
    [`PRAGMA user_version = ${CACHE_SCHEMA_VERSION}`, []],
  ]);
}

// One shared connection, opened and migrated on first use. If opening fails, the next
// call tries again.
let dbPromise: Promise<SqlDb> | null = null;

export function openCache(open: () => Promise<SqlDb>): Promise<SqlDb> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await open();
      await migrateCache(db);
      return db;
    })();
    dbPromise.catch(() => {
      dbPromise = null;
    });
  }
  return dbPromise;
}

export function _resetCacheForTests(): void {
  dbPromise = null;
}

// --- Segments ------------------------------------------------------------------------

export interface CachedSegment {
  segIndex: number;
  hash: string;
  translation: string;
  providerId: string;
  model: string;
  promptVersion: number;
  glossaryRev: string | null;
  createdAt: number;
}

function rowToSegment(r: any): CachedSegment {
  return {
    segIndex: Number(r.seg_index),
    hash: String(r.source_hash),
    translation: String(r.translation),
    providerId: String(r.provider_id),
    model: String(r.model),
    promptVersion: Number(r.prompt_version),
    glossaryRev: r.glossary_rev == null ? null : String(r.glossary_rev),
    createdAt: Number(r.created_at),
  };
}

function rowsOf<T>(res: SqlResult, map: (r: any) => T): T[] {
  const out: T[] = [];
  for (let i = 0; i < res.rows.length; i++) out.push(map(res.rows.item(i)));
  return out;
}

// Every cached translation of a chapter, by source hash. The caller matches its
// segments by hash, so edited paragraphs miss and moved ones hit. The only chapter of a
// work gets another id with the second one (moveChapter). Its rows can be under either:
// a session is open meanwhile, the move fails, or an older library is restored.
export async function lookupChapter(db: SqlDb, key: ChapterKey): Promise<Map<string, CachedSegment>> {
  const only = onlyChapterId(key.workId);
  const ids = key.chapterId === only ? [] : [key.chapterId, only];
  const [res] = await db.executeSql(
    `SELECT seg_index, source_hash, translation, provider_id, model, prompt_version,
            glossary_rev, created_at
       FROM translation_segment
      WHERE work_id = ? AND target_lang = ? ${ids.length ? 'AND chapter_id IN (?, ?)' : ''}
      ORDER BY created_at`,
    [key.workId, key.target, ...ids],
  );
  const map = new Map<string, CachedSegment>();
  for (const seg of rowsOf(res, rowToSegment)) map.set(seg.hash, seg);
  return map;
}

export interface TranslationRow {
  segIndex: number;
  hash: string;
  translation: string;
  glossaryRev?: string | null; // overrides meta.glossaryRev for this row
}

export interface WriteMeta {
  providerId: string;
  model: string;
  promptVersion: number;
  glossaryRev?: string | null;
  now: number;
  // Leave a row that is already there (a later translation of the same text) alone.
  keepExisting?: boolean;
  // Replace a row only if it was stored before this time (ms), as created_at counts:
  // a request sent at that time never overwrites a translation made after it.
  replaceOlderThan?: number;
}

const HASH_RE = /^[0-9a-z]{1,12}-[0-9a-z]{1,8}$/;

// Stores (or overwrites, for a retranslation) translations of one chapter, all in one
// transaction. Empty translations are refused: a blank row would hide the paragraph's
// translation for good.
export async function writeTranslations(
  db: SqlDb,
  key: ChapterKey,
  rows: TranslationRow[],
  meta: WriteMeta,
): Promise<void> {
  if (!rows.length) return;
  if (!meta.providerId || !meta.model) throw new CacheError('Missing provider or model');
  if (!Number.isSafeInteger(meta.promptVersion)) throw new CacheError('Invalid prompt version');
  if (!Number.isSafeInteger(meta.now)) throw new CacheError('Invalid time');
  const olderThan = meta.replaceOlderThan;
  if (olderThan !== undefined && !Number.isSafeInteger(olderThan)) throw new CacheError('Invalid time');
  const chapterId = idNow(key.chapterId);
  const statements: [string, unknown[]][] = rows.flatMap(row => {
    if (!Number.isSafeInteger(row.segIndex) || row.segIndex < 0) throw new CacheError('Invalid segment index');
    if (!HASH_RE.test(row.hash)) throw new CacheError('Invalid segment hash');
    if (typeof row.translation !== 'string' || !row.translation.trim()) {
      throw new CacheError('Empty translation');
    }
    // Android's SQLite (3.9 on API 24) has no upsert: an older row is deleted first,
    // in the same transaction, and the insert leaves a newer one alone.
    const removeOlder: [string, unknown[]][] =
      olderThan === undefined
        ? []
        : [
            [
              `DELETE FROM translation_segment
                WHERE work_id = ? AND chapter_id = ? AND source_hash = ? AND target_lang = ? AND created_at < ?`,
              [key.workId, chapterId, row.hash, key.target, olderThan],
            ],
          ];
    const keep = meta.keepExisting || olderThan !== undefined;
    return [
      ...removeOlder,
      [
        `INSERT OR ${keep ? 'IGNORE' : 'REPLACE'} INTO translation_segment
           (work_id, chapter_id, seg_index, source_hash, target_lang, translation,
            provider_id, model, prompt_version, glossary_rev, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          key.workId,
          chapterId,
          row.segIndex,
          row.hash,
          key.target,
          row.translation,
          meta.providerId,
          meta.model,
          meta.promptVersion,
          (row.glossaryRev !== undefined ? row.glossaryRev : meta.glossaryRev) ?? null,
          meta.now,
        ],
      ] as [string, unknown[]],
    ];
  });
  await db.sqlBatch(statements);
}

// The chapters of a work that have any translation into `target`, as CO3's string ids.
export async function translatedChapters(db: SqlDb, workId: unknown, target: TargetLang): Promise<Set<string>> {
  const [res] = await db.executeSql(
    'SELECT DISTINCT chapter_id FROM translation_segment WHERE work_id = ? AND target_lang = ?',
    [toIntId(workId, 'work id'), target],
  );
  return new Set(rowsOf(res, r => String(r.chapter_id)));
}

// For the only chapter of a work when it gets another id. Of two translations of a paragraph the later
// one stays, as in lookupChapter. A translation of the whole work that waits to be continued had this
// chapter alone.
export async function moveChapter(db: SqlDb, workId: unknown, from: unknown, to: unknown): Promise<void> {
  const [work, old, now] = [toIntId(workId, 'work id'), toIntId(from, 'chapter id'), toIntId(to, 'chapter id')];
  const alone = (id: number) => JSON.stringify([String(id)]);
  const hasLater = `EXISTS (
    SELECT 1 FROM translation_segment AS own
     WHERE own.work_id = translation_segment.work_id AND own.chapter_id = ?
       AND own.source_hash = translation_segment.source_hash
       AND own.target_lang = translation_segment.target_lang
       AND own.created_at >= translation_segment.created_at)`;
  // Each statement is right alone as well: a full phone can take back the one before (moveOnly).
  await db.sqlBatch([
    [
      `UPDATE OR REPLACE translation_segment SET chapter_id = ? WHERE work_id = ? AND chapter_id = ? AND NOT ${hasLater}`,
      [now, work, old, now],
    ],
    [`DELETE FROM translation_segment WHERE work_id = ? AND chapter_id = ? AND ${hasLater}`, [work, old, now]],
    ['UPDATE translation_job SET chapters = ? WHERE work_id = ? AND chapters = ?', [alone(now), work, alone(old)]],
  ]);
}

export async function deleteChapter(db: SqlDb, key: ChapterKey): Promise<void> {
  await db.executeSql(
    'DELETE FROM translation_segment WHERE work_id = ? AND chapter_id = ? AND target_lang = ?',
    [key.workId, key.chapterId, key.target],
  );
}

// Both target languages.
// Counts deletions of stored translations. A write of a request sent before one
// (readerSession's detached batches) is dropped, so deleted translations stay deleted.
let deletions = 0;
export function deletionCount(): number {
  return deletions;
}

export async function deleteWork(db: SqlDb, workId: unknown): Promise<void> {
  deletions++;
  await db.executeSql('DELETE FROM translation_segment WHERE work_id = ?', [toIntId(workId, 'work id')]);
}

// Translations only, tag and search-result translations included; usage history is
// kept (it is the reader's spending record).
export async function deleteAllTranslations(db: SqlDb): Promise<void> {
  deletions++;
  await db.sqlBatch([
    ['DELETE FROM translation_segment', []],
    ['DELETE FROM tag_translation', []],
    ['DELETE FROM result_translation', []],
  ]);
}

export interface WorkStorage {
  workId: number;
  segments: number;
  bytes: number; // UTF-8 bytes of the translated text
}

// Per-work size for the storage screen, largest first. Titles come from library.db.
export async function storageByWork(db: SqlDb): Promise<WorkStorage[]> {
  const [res] = await db.executeSql(
    `SELECT work_id, COUNT(*) AS segments, SUM(LENGTH(CAST(translation AS BLOB))) AS bytes
       FROM translation_segment
      GROUP BY work_id
      ORDER BY bytes DESC, work_id`,
  );
  return rowsOf(res, r => ({
    workId: Number(r.work_id),
    segments: Number(r.segments),
    bytes: Number(r.bytes ?? 0),
  }));
}

export interface TagStorage {
  tags: number; // rows, one per tag and target
  bytes: number; // UTF-8 bytes of the translated text
}

// The stored AO3 tag translations, for the storage screen.
export async function tagStorage(db: SqlDb): Promise<TagStorage> {
  const [res] = await db.executeSql(
    'SELECT COUNT(*) AS tags, SUM(LENGTH(CAST(translation AS BLOB))) AS bytes FROM tag_translation',
  );
  const row = res.rows.length ? res.rows.item(0) : null;
  return { tags: Number(row?.tags ?? 0), bytes: Number(row?.bytes ?? 0) };
}

// The stored translations of listed works' titles and summaries, for the storage
// screen.
export async function resultStorage(db: SqlDb): Promise<{ texts: number; bytes: number }> {
  const [res] = await db.executeSql(
    'SELECT COUNT(*) AS texts, SUM(LENGTH(CAST(translation AS BLOB))) AS bytes FROM result_translation',
  );
  const row = res.rows.length ? res.rows.item(0) : null;
  return { texts: Number(row?.texts ?? 0), bytes: Number(row?.bytes ?? 0) };
}

// --- Usage ---------------------------------------------------------------------------

export interface UsageRecord {
  providerId: string;
  model: string;
  workId?: unknown;
  chapterId?: unknown;
  sourceChars: number;
  usage?: Usage;
  now: number;
}

function optCount(v: number | undefined): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : null;
}

// One row per provider call that reached the provider, successful or not, so the
// usage screen and the estimate calibration see what was billed.
export async function recordUsage(db: SqlDb, rec: UsageRecord): Promise<void> {
  if (!rec.providerId || !rec.model) throw new CacheError('Missing provider or model');
  if (!Number.isSafeInteger(rec.now)) throw new CacheError('Invalid time');
  const sourceChars = optCount(rec.sourceChars);
  if (sourceChars == null) throw new CacheError('Invalid character count');
  const u = rec.usage ?? {};
  await db.executeSql(
    `INSERT INTO translation_usage
       (created_at, provider_id, model, work_id, chapter_id, source_chars, input_tokens,
        cached_input_tokens, cache_write_tokens, output_tokens, billed_chars)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      rec.now,
      rec.providerId,
      rec.model,
      rec.workId == null ? null : toIntId(rec.workId, 'work id'),
      rec.chapterId == null ? null : toIntId(rec.chapterId, 'chapter id'),
      sourceChars,
      optCount(u.inputTokens),
      optCount(u.cachedInputTokens),
      optCount(u.cacheWriteTokens),
      optCount(u.outputTokens),
      optCount(u.billedChars),
    ],
  );
}

export interface UsageTotals {
  providerId: string;
  model: string;
  calls: number;
  sourceChars: number;
  inputTokens: number;
  cachedInputTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  billedChars: number;
}

// Totals per provider and model for calls at or after `since` (ms), and before
// `until` when given: "today" and "this month" for the free allowances, and the
// usage screen's months. The caller computes the bounds in the reader's time zone.
export async function usageTotals(
  db: SqlDb,
  range: { since: number; until?: number; providerId?: string; workId?: number },
): Promise<UsageTotals[]> {
  const where = ['created_at >= ?'];
  const params: unknown[] = [range.since];
  if (range.until != null) {
    where.push('created_at < ?');
    params.push(range.until);
  }
  if (range.providerId) {
    where.push('provider_id = ?');
    params.push(range.providerId);
  }
  if (range.workId != null) {
    where.push('work_id = ?');
    params.push(range.workId);
  }
  const [res] = await db.executeSql(
    `SELECT provider_id, model, COUNT(*) AS calls,
            SUM(source_chars) AS source_chars,
            TOTAL(input_tokens) AS input_tokens,
            TOTAL(cached_input_tokens) AS cached_input_tokens,
            TOTAL(cache_write_tokens) AS cache_write_tokens,
            TOTAL(output_tokens) AS output_tokens,
            TOTAL(billed_chars) AS billed_chars
       FROM translation_usage
      WHERE ${where.join(' AND ')}
      GROUP BY provider_id, model
      ORDER BY provider_id, model`,
    params,
  );
  return rowsOf(res, r => ({
    providerId: String(r.provider_id),
    model: String(r.model),
    calls: Number(r.calls),
    sourceChars: Number(r.source_chars ?? 0),
    inputTokens: Number(r.input_tokens),
    cachedInputTokens: Number(r.cached_input_tokens),
    cacheWriteTokens: Number(r.cache_write_tokens),
    outputTokens: Number(r.output_tokens),
    billedChars: Number(r.billed_chars),
  }));
}

// For the estimate calibration (section 10): the last `limit` calls of a model that
// reported output tokens, newest first.
export async function recentOutputRatios(
  db: SqlDb,
  providerId: string,
  model: string,
  limit = 20,
): Promise<{ sourceChars: number; outputTokens: number }[]> {
  const [res] = await db.executeSql(
    `SELECT source_chars, output_tokens
       FROM translation_usage
      WHERE provider_id = ? AND model = ? AND output_tokens > 0 AND source_chars > 0
      ORDER BY created_at DESC, id DESC
      LIMIT ?`,
    [providerId, model, Math.max(1, Math.min(200, Math.floor(limit)))],
  );
  return rowsOf(res, r => ({ sourceChars: Number(r.source_chars), outputTokens: Number(r.output_tokens) }));
}
