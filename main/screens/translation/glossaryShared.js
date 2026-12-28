// The glossary store for screens and the reader. The glossary lives in library.db
// (translation design 11, D1). A backup, export or import reopens the database, so
// the store follows the current connection. ensureSchema is idempotent and covers a
// database restored from an older backup.

import { database } from '../../storage/Database';
import { GlossaryStore } from '../../translation/glossary/store';
import { authorWish } from '../../translation/authorWishes';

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

// A glossary that cannot be read is no reason not to translate. CO3 stores a work's
// tags without their kind, so every tag is offered as a fandom: a fandom glossary's
// key is an AO3 fandom tag, which no other kind of tag repeats.
export async function loadGlossary(workId, tags) {
  try {
    const store = await glossaryStore();
    return await store.loadForWork({ workId: String(workId), fandoms: tags });
  } catch {
    return undefined;
  }
}

// Work context for the prompt from CO3's stored work, plus its tags and language, and what its author
// says in the tags or the summary against translating it. Tags are stored without their type, so only
// relationship tags (with '/' or ' & ') are recognised.
export async function workContext(workDAO, workId, fallbackTitle) {
  let work = null;
  try {
    work = await workDAO?.get(String(workId));
  } catch {
    work = null;
  }
  const tags = Array.isArray(work?.tags) ? work.tags.filter(x => typeof x === 'string') : [];
  return {
    tags,
    title: String(work?.title || fallbackTitle || ''),
    fandoms: [],
    relationships: tags.filter(x => /\/| & /.test(x)).slice(0, 20),
    characters: [],
    rating: typeof work?.rating === 'string' ? work.rating : undefined,
    language: work?.language,
    wish: authorWish({ summary: work?.descriptionHTML || work?.description, tags }),
  };
}
