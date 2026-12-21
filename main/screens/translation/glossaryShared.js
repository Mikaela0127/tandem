// The glossary store for screens and the reader. The glossary lives in library.db
// (translation design 11, D1). A backup, export or import reopens the database, so
// the store follows the current connection. ensureSchema is idempotent and covers a
// database restored from an older backup.

import { database } from '../../storage/Database';
import { GlossaryStore } from '../../translation/glossary/store';

let cachedStore = null;

export async function glossaryStore() {
  const db = await database.open();
  if (!cachedStore || cachedStore.db !== db) {
    const store = new GlossaryStore(db);
    await store.ensureSchema();
    cachedStore = { db, store };
  }
  return cachedStore.store;
}

// The label of a glossary's scope for lists.
export function scopeLabel(t, g, workTitle) {
  if (g.scope === 'global') return t('glossary_scope_global');
  if (g.scope === 'fandom') return t('glossary_scope_fandom_named', { fandom: g.scopeKey ?? '' });
  return workTitle
    ? t('glossary_scope_work_named', { title: workTitle })
    : t('glossary_scope_work_id', { id: g.scopeKey ?? '' });
}

// The share of glossary names the translation used, once there are enough checks.
export function adherence(stats) {
  if (!stats || stats.checked < 10) return null;
  return Math.round(((stats.checked - stats.missed) / stats.checked) * 100);
}
