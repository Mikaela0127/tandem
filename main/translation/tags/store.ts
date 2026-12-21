// The tag cache in translations.db (translation design 11.1): table tag_translation,
// created by migrateCache (schema version 3). One row per tag and target; rows are
// deleted only with all other translations (deleteAllTranslations).

import { CacheError, type SqlDb } from '../cache';
import type { TargetLang } from '../providers/types';

export type TagSource = 'glossary' | 'dictionary' | 'provider';

export interface TagRow {
  tag: string;
  translation: string;
  // What the glossary gave the tag when it was sent (paragraphGlossaryKey); null or
  // absent when it gave nothing.
  glossaryKey?: string | null;
}

export interface CachedTag {
  translation: string;
  glossaryKey: string | null;
  // Who made it (cache.providerIdFor), for credit lines; null for a row not made by a
  // provider.
  providerId: string | null;
}

export interface TagWriteMeta {
  target: TargetLang;
  source: TagSource;
  providerId?: string | null;
  model?: string | null;
  now: number;
}

// SQLite allows 999 parameters per statement in older builds.
const LOOKUP_CHUNK = 400;

function checkTarget(target: TargetLang): void {
  if (target !== 'zh-Hans' && target !== 'zh-Hant') throw new CacheError('Invalid target');
}

// The cached translations of `tags` into `target`, by tag, each with the glossary key
// it was made with (the caller uses a row only when the glossary still gives that key)
// and the provider that made it.
export async function lookupTagTranslations(
  db: SqlDb,
  tags: readonly string[],
  target: TargetLang,
): Promise<Map<string, CachedTag>> {
  checkTarget(target);
  const out = new Map<string, CachedTag>();
  const unique = [...new Set(tags.filter(t => typeof t === 'string' && t))];
  for (let i = 0; i < unique.length; i += LOOKUP_CHUNK) {
    const chunk = unique.slice(i, i + LOOKUP_CHUNK);
    const [res] = await db.executeSql(
      `SELECT tag, translation, glossary_key, provider_id FROM tag_translation
        WHERE target_lang = ? AND tag IN (${chunk.map(() => '?').join(', ')})`,
      [target, ...chunk],
    );
    for (let r = 0; r < res.rows.length; r++) {
      const row = res.rows.item(r);
      out.set(String(row.tag), {
        translation: String(row.translation),
        glossaryKey: row.glossary_key == null ? null : String(row.glossary_key),
        providerId: row.provider_id == null || row.provider_id === '' ? null : String(row.provider_id),
      });
    }
  }
  return out;
}

// Stores (or replaces) translations of tags, all in one transaction. Empty tags and
// translations are refused.
export async function writeTagTranslations(db: SqlDb, rows: readonly TagRow[], meta: TagWriteMeta): Promise<void> {
  if (!rows.length) return;
  checkTarget(meta.target);
  if (!Number.isSafeInteger(meta.now)) throw new CacheError('Invalid time');
  if (meta.source !== 'glossary' && meta.source !== 'dictionary' && meta.source !== 'provider') {
    throw new CacheError('Invalid source');
  }
  if (meta.source === 'provider' && (!meta.providerId || !meta.model)) {
    throw new CacheError('Missing provider or model');
  }
  const statements: [string, unknown[]][] = rows.map(row => {
    if (typeof row.tag !== 'string' || !row.tag.trim()) throw new CacheError('Empty tag');
    if (typeof row.translation !== 'string' || !row.translation.trim()) throw new CacheError('Empty translation');
    if (row.glossaryKey != null && typeof row.glossaryKey !== 'string') throw new CacheError('Invalid glossary key');
    return [
      `INSERT OR REPLACE INTO tag_translation
         (tag, target_lang, translation, source, provider_id, model, glossary_key, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.tag,
        meta.target,
        row.translation,
        meta.source,
        meta.providerId ?? null,
        meta.model ?? null,
        row.glossaryKey ?? null,
        meta.now,
      ],
    ];
  });
  await db.sqlBatch(statements);
}

// Titles and summaries of listed works (search results): the same rows as tags, in
// table result_translation (schema version 4), one set per field. Comments the reader
// had translated are kept there too.
export type ResultField = 'title' | 'summary' | 'comment';

function checkField(field: ResultField): void {
  if (field !== 'title' && field !== 'summary' && field !== 'comment') throw new CacheError('Invalid field');
}

export async function lookupResultTranslations(
  db: SqlDb,
  field: ResultField,
  texts: readonly string[],
  target: TargetLang,
): Promise<Map<string, CachedTag>> {
  checkField(field);
  checkTarget(target);
  const out = new Map<string, CachedTag>();
  const unique = [...new Set(texts.filter(t => typeof t === 'string' && t))];
  for (let i = 0; i < unique.length; i += LOOKUP_CHUNK) {
    const chunk = unique.slice(i, i + LOOKUP_CHUNK);
    const [res] = await db.executeSql(
      `SELECT text, translation, glossary_key, provider_id FROM result_translation
        WHERE field = ? AND target_lang = ? AND text IN (${chunk.map(() => '?').join(', ')})`,
      [field, target, ...chunk],
    );
    for (let r = 0; r < res.rows.length; r++) {
      const row = res.rows.item(r);
      out.set(String(row.text), {
        translation: String(row.translation),
        glossaryKey: row.glossary_key == null ? null : String(row.glossary_key),
        providerId: row.provider_id == null || row.provider_id === '' ? null : String(row.provider_id),
      });
    }
  }
  return out;
}

export async function writeResultTranslations(
  db: SqlDb,
  field: ResultField,
  rows: readonly TagRow[],
  meta: TagWriteMeta,
): Promise<void> {
  if (!rows.length) return;
  checkField(field);
  checkTarget(meta.target);
  if (!Number.isSafeInteger(meta.now)) throw new CacheError('Invalid time');
  if (meta.source !== 'provider' || !meta.providerId || !meta.model) {
    throw new CacheError('Missing provider or model');
  }
  const statements: [string, unknown[]][] = rows.map(row => {
    if (typeof row.tag !== 'string' || !row.tag.trim()) throw new CacheError('Empty text');
    if (typeof row.translation !== 'string' || !row.translation.trim()) throw new CacheError('Empty translation');
    return [
      `INSERT OR REPLACE INTO result_translation
         (field, text, target_lang, translation, source, provider_id, model, glossary_key, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [field, row.tag, meta.target, row.translation, meta.source, meta.providerId, meta.model, row.glossaryKey ?? null, meta.now],
    ];
  });
  await db.sqlBatch(statements);
}
