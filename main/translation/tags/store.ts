// The tag cache in translations.db (translation design 11.1): table tag_translation,
// created by migrateCache (schema version 3). One row per tag and target; rows are
// deleted only with all other translations (deleteAllTranslations).

import { CacheError, type SqlDb } from '../cache';
import type { TargetLang } from '../providers/types';

export type TagSource = 'glossary' | 'dictionary' | 'provider';

export interface TagRow {
  tag: string;
  translation: string;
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

// The cached translations of `tags` into `target`, by tag.
export async function lookupTagTranslations(
  db: SqlDb,
  tags: readonly string[],
  target: TargetLang,
): Promise<Map<string, string>> {
  checkTarget(target);
  const out = new Map<string, string>();
  const unique = [...new Set(tags.filter(t => typeof t === 'string' && t))];
  for (let i = 0; i < unique.length; i += LOOKUP_CHUNK) {
    const chunk = unique.slice(i, i + LOOKUP_CHUNK);
    const [res] = await db.executeSql(
      `SELECT tag, translation FROM tag_translation
        WHERE target_lang = ? AND tag IN (${chunk.map(() => '?').join(', ')})`,
      [target, ...chunk],
    );
    for (let r = 0; r < res.rows.length; r++) {
      const row = res.rows.item(r);
      out.set(String(row.tag), String(row.translation));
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
    return [
      `INSERT OR REPLACE INTO tag_translation
         (tag, target_lang, translation, source, provider_id, model, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [row.tag, meta.target, row.translation, meta.source, meta.providerId ?? null, meta.model ?? null, meta.now],
    ];
  });
  await db.sqlBatch(statements);
}
