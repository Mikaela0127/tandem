// AO3 tag translation (translation design 11.1, decision D4). No React and no native
// imports: the app passes in the switch, the active provider, the cache database and
// the language files.
//
// Sources, in order:
//   0. ratings, archive warnings and categories: the language files, never a provider;
//   1. the reader's glossaries: name and term entries matching the whole tag;
//   2. relationship tags split on '/' and ' & ', every name found in the glossaries;
//   3. the tag cache in translations.db (and translations already read this session);
//   4. the active provider, for what is left.
// Glossary results are computed whenever tags are shown and never stored, so a
// glossary change applies at once without a revision check.
//
// Provider requests: the tags asked for within FLUSH_DELAY_MS (all the tags of a
// screen) go out together, one tag per segment, split only by the provider's batch
// limits. They run through the provider's shared scheduler, behind the open chapter's
// visible paragraphs, so rate limits and halting errors are shared with the reader.
// A tag already asked for is never sent twice at once. Nothing asks for approval. After
// a halting error (wrong key, payment, quota) no tag request is sent until the active
// provider changes, the app restarts, or the shared queue runs again (the reader
// resumed it, or a quota reset passed); tags then simply stay in the original.
//
// Nothing here logs: tags and translations reach only the provider the reader chose.

import { makeBatches, plainText } from '../batch';
import { recordUsage, segmentHash, type SqlDb } from '../cache';
import { findTerms, type GlossaryEntry } from '../glossary/match';
import type { Scheduler } from '../scheduler';
import {
  TranslationError,
  type BatchResult,
  type ErrorKind,
  type Limits,
  type Segment,
  type TargetLang,
  type TranslationAdapter,
  type WorkContext,
} from '../providers/types';
import { glossaryTagTranslation, normalizeTag } from './resolve';
import { lookupTagTranslations, writeTagTranslations } from './store';
import { fixedTagKey } from './vocabulary';

// Scheduler priority: the reader's visible paragraphs are 0, paragraphs further away
// count up from 1, whole-work jobs start at 1,000,000.
export const TAG_PRIORITY = 1;
// Scheduler "chapter" of tag requests; no reader cancels it.
export const TAG_CHAPTER_ID = 'ao3-tags';
// Requests within this window share one provider batch.
export const FLUSH_DELAY_MS = 50;
// A tag that failed (no usable translation, network trouble) is not sent again sooner.
export const RETRY_AFTER_MS = 10 * 60_000;
// Longer text is not a tag; longer translations are not kept.
export const MAX_TAG_CHARS = 300;
const MAX_TRANSLATION_CHARS = 300;

// The reader's halting errors (readerSession): the scheduler stops on all of them.
const HALTING: ReadonlySet<ErrorKind> = new Set<ErrorKind>(['auth', 'payment', 'quota', 'bad_request', 'not_found']);

const NO_WORK: WorkContext = { title: '', fandoms: [], relationships: [], characters: [] };

export interface TagProvider {
  adapter: TranslationAdapter;
  scheduler: Scheduler;
  limits: Pick<Limits, 'batchSegments' | 'batchChars'>;
  providerId: string; // cache and usage rows
  instructions?: string; // the reader's extra instructions for this provider
}

export interface TagContext {
  target: TargetLang;
  provider: TagProvider | null; // null when no provider is set up
}

export interface TagTranslatorDeps {
  enabled(): Promise<boolean>; // "Translate tags" in translation settings
  context(): Promise<TagContext>;
  db(): Promise<SqlDb>;
  // A language-file string (vocabulary.ts key) in the target language, or null.
  fixed(key: string, target: TargetLang): string | null;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
}

export interface TagRequest {
  tags: readonly string[]; // fandom, relationship, character and additional tags
  // Ratings, warnings and categories: only ever looked up in the language files.
  vocabulary?: readonly string[];
  // The glossary entries that apply, in priority order (GlossaryStore.loadForWork);
  // read only when the switch is on.
  glossary?: () => Promise<readonly GlossaryEntry[] | undefined>;
}

// Translation by the text the caller passed in. A text with no translation is absent.
export type TagTranslations = ReadonlyMap<string, string>;

export interface TagTranslator {
  // Resolves with every translation it found; onUpdate gets the same map as it grows
  // (local sources first, then each provider batch).
  translate(req: TagRequest, onUpdate?: (translations: TagTranslations) => void): Promise<TagTranslations>;
  // Drops translations held in memory, after the reader deleted the stored ones.
  forget(): void;
}

interface Pending {
  key: string;
  tag: string; // normalised
  target: TargetLang;
  entries: readonly GlossaryEntry[];
  provider: TagProvider;
  settle: (translation: string | null) => void;
}

function uniqueStrings(list: readonly unknown[] | undefined): string[] {
  return [...new Set((list ?? []).filter((x): x is string => typeof x === 'string' && x.trim() !== ''))];
}

// Tags as segments (6.1): '<', '>' and '&' escaped, so a tag can never look like a tag
// of the batch format.
function segmentText(tag: string): string {
  return tag.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function cleanTranslation(text: string | undefined): string | null {
  if (typeof text !== 'string') return null;
  const plain = plainText(text);
  if (!plain || Array.from(plain).length > MAX_TRANSLATION_CHARS) return null;
  return plain;
}

// The entries of several requests, in order, each once.
function unionEntries(lists: (readonly GlossaryEntry[])[]): GlossaryEntry[] {
  const seen = new Set<number>();
  const out: GlossaryEntry[] = [];
  for (const list of lists) {
    for (const e of list) {
      if (seen.has(e.id)) continue;
      seen.add(e.id);
      out.push(e);
    }
  }
  return out;
}

export function createTagTranslator(deps: TagTranslatorDeps): TagTranslator {
  const now = deps.now ?? (() => Date.now());
  const setTimer = deps.setTimer ?? ((fn: () => void, ms: number): unknown => setTimeout(fn, ms));

  const memory = new Map<string, string>(); // target + tag -> translation
  const inflight = new Map<string, Promise<string | null>>(); // asked for, not yet answered
  const failedAt = new Map<string, number>();
  let pending: Pending[] = [];
  let flushQueued = false;
  // The scheduler of the provider whose halting error stopped tag requests.
  let haltedOn: Scheduler | null = null;

  const keyOf = (target: TargetLang, tag: string) => `${target}\u0001${tag}`;

  function halted(provider: TagProvider): boolean {
    if (!haltedOn) return false;
    if (haltedOn !== provider.scheduler) {
      haltedOn = null; // another provider (or the same one reconfigured)
      return false;
    }
    let status: string;
    try {
      status = provider.scheduler.state().status;
    } catch {
      status = 'stopped';
    }
    if (status === 'running' || status === 'paused') {
      haltedOn = null; // the reader resumed the queue, or the quota reset
      return false;
    }
    return true;
  }

  function fixedText(key: string, target: TargetLang): string | null {
    try {
      const text = deps.fixed(key, target);
      return typeof text === 'string' && text.trim() ? text : null;
    } catch {
      return null;
    }
  }

  // --- provider requests -----------------------------------------------------------

  function request(
    tag: string,
    target: TargetLang,
    entries: readonly GlossaryEntry[],
    provider: TagProvider,
  ): Promise<string | null> {
    const key = keyOf(target, tag);
    const known = memory.get(key);
    if (known) return Promise.resolve(known);
    const existing = inflight.get(key);
    if (existing) return existing;
    const failed = failedAt.get(key);
    if (failed != null && now() - failed < RETRY_AFTER_MS) return Promise.resolve(null);
    if (halted(provider)) return Promise.resolve(null);
    let resolve!: (v: string | null) => void;
    const promise = new Promise<string | null>(r => {
      resolve = r;
    });
    inflight.set(key, promise);
    pending.push({
      key,
      tag,
      target,
      entries,
      provider,
      settle: translation => {
        if (inflight.get(key) === promise) inflight.delete(key);
        resolve(translation);
      },
    });
    if (!flushQueued) {
      flushQueued = true;
      setTimer(() => {
        flushQueued = false;
        flush().catch(() => undefined);
      }, FLUSH_DELAY_MS);
    }
    return promise;
  }

  async function flush(): Promise<void> {
    const items = pending;
    pending = [];
    // One group per provider queue and target (the provider may change between requests).
    const groups = new Map<Scheduler, Map<TargetLang, Pending[]>>();
    for (const p of items) {
      let byTarget = groups.get(p.provider.scheduler);
      if (!byTarget) groups.set(p.provider.scheduler, (byTarget = new Map()));
      const list = byTarget.get(p.target);
      if (list) list.push(p);
      else byTarget.set(p.target, [p]);
    }
    let on = false;
    try {
      on = (await deps.enabled()) === true;
    } catch {
      on = false;
    }
    for (const byTarget of groups.values()) {
      for (const [target, list] of byTarget) {
        // Turned off meanwhile, or halted: nothing is sent.
        if (!on || halted(list[0].provider)) {
          for (const p of list) p.settle(null);
          continue;
        }
        const provider = list[0].provider;
        const segments: Segment[] = list.map((p, i) => ({ index: i, text: segmentText(p.tag), hash: '' }));
        try {
          for (const batch of makeBatches(segments, provider.limits)) {
            sendBatch(provider, target, batch, batch.map(s => list[s.index]));
          }
        } catch {
          settleAll(list, null); // settled ones stay as they are
        }
      }
    }
  }

  function sendBatch(provider: TagProvider, target: TargetLang, segments: Segment[], items: Pending[]): void {
    const entries = unionEntries(items.map(p => p.entries));
    const terms = entries.length ? findTerms(items.map(p => p.tag).join('\n'), entries) : [];
    const sourceChars = items.reduce((n, p) => n + Array.from(p.tag).length, 0);
    let submitted: Promise<BatchResult>;
    try {
      submitted = provider.scheduler.submit({
        key: `tags:${target}:${segmentHash(segments.map(s => s.text).join('\n'))}`,
        chapterId: TAG_CHAPTER_ID,
        priority: TAG_PRIORITY,
        sourceChars,
        run: signal =>
          provider.adapter.translateBatch({
            segments,
            target,
            work: NO_WORK,
            terms,
            previous: [],
            instructions: provider.instructions,
            signal,
            purpose: 'tags',
          }),
      });
    } catch (e) {
      submitted = Promise.reject(e);
    }
    submitted.then(
      result => onResult(provider, target, segments, items, sourceChars, result).catch(() => settleAll(items, null)),
      error => onError(provider, items, error),
    );
  }

  function settleAll(items: Pending[], value: string | null): void {
    for (const p of items) p.settle(value);
  }

  async function onResult(
    provider: TagProvider,
    target: TargetLang,
    segments: Segment[],
    items: Pending[],
    sourceChars: number,
    result: BatchResult,
  ): Promise<void> {
    const model = result.model || provider.adapter.model;
    let db: SqlDb | null = null;
    try {
      db = await deps.db();
    } catch {
      db = null;
    }
    if (db) {
      try {
        await recordUsage(db, { providerId: provider.providerId, model, sourceChars, usage: result.usage, now: now() });
      } catch {
        // Usage is a record, not a reason to drop translations that were paid for.
      }
    }
    const texts = items.map((_p, i) => cleanTranslation(result.translations.get(segments[i].index)));
    const rows = items.flatMap((p, i) => (texts[i] ? [{ tag: p.tag, translation: texts[i]! }] : []));
    if (db && rows.length) {
      try {
        await writeTagTranslations(db, rows, { target, source: 'provider', providerId: provider.providerId, model, now: now() });
      } catch {
        // Shown anyway; it is simply not cached.
      }
    }
    items.forEach((p, i) => {
      const text = texts[i];
      if (text) {
        memory.set(p.key, text);
        failedAt.delete(p.key);
      } else {
        failedAt.set(p.key, now());
      }
      p.settle(text);
    });
  }

  function onError(provider: TagProvider, items: Pending[], error: unknown): void {
    const kind: ErrorKind = error instanceof TranslationError ? error.kind : 'bad_output';
    if (HALTING.has(kind)) haltedOn = provider.scheduler;
    // A halt or a provider change is not the tags' fault: they may be asked for again.
    const failed = !HALTING.has(kind) && kind !== 'aborted';
    for (const p of items) {
      if (failed) failedAt.set(p.key, now());
      p.settle(null);
    }
  }

  // --- translate ---------------------------------------------------------------------

  async function translate(
    req: TagRequest,
    onUpdate?: (translations: TagTranslations) => void,
  ): Promise<TagTranslations> {
    const result = new Map<string, string>();
    let emitQueued = false;
    const emit = () => {
      if (!onUpdate || emitQueued) return;
      emitQueued = true;
      Promise.resolve().then(() => {
        emitQueued = false;
        try {
          onUpdate(new Map(result));
        } catch {
          // A listener's failure must not stop the translations.
        }
      });
    };

    const tags = uniqueStrings(req.tags);
    const vocabulary = uniqueStrings(req.vocabulary);
    if (!tags.length && !vocabulary.length) return result;
    // Off (decision D4): nothing is read, sent or shown.
    let on = false;
    try {
      on = (await deps.enabled()) === true;
    } catch {
      on = false;
    }
    if (!on) return result;
    let context: TagContext;
    try {
      context = await deps.context();
    } catch {
      return result;
    }
    const target = context.target;

    // 0. AO3's fixed vocabulary.
    for (const text of vocabulary) {
      const key = fixedTagKey(text);
      const fixed = key ? fixedText(key, target) : null;
      if (fixed) result.set(text, fixed);
    }
    const rest: { original: string; tag: string }[] = [];
    for (const original of tags) {
      const tag = normalizeTag(original);
      if (!tag || Array.from(tag).length > MAX_TAG_CHARS) continue;
      const key = fixedTagKey(tag);
      if (key) {
        const fixed = fixedText(key, target);
        if (fixed) result.set(original, fixed);
        continue; // never through a provider, even without a language-file string
      }
      rest.push({ original, tag });
    }

    // 1-2. The reader's glossaries.
    let entries: readonly GlossaryEntry[] = [];
    if (rest.length && req.glossary) {
      try {
        entries = (await req.glossary()) ?? [];
      } catch {
        entries = []; // a glossary that cannot be read is no reason not to translate
      }
    }
    const unresolved: typeof rest = [];
    for (const r of rest) {
      let text: string | null = null;
      try {
        text = glossaryTagTranslation(r.tag, entries, target);
      } catch {
        text = null;
      }
      if (text) result.set(r.original, text);
      else unresolved.push(r);
    }

    // 3. Memory, then the cache.
    const needed: typeof rest = [];
    for (const r of unresolved) {
      const known = memory.get(keyOf(target, r.tag));
      if (known) result.set(r.original, known);
      else needed.push(r);
    }
    let db: SqlDb | null = null;
    if (needed.length) {
      try {
        db = await deps.db();
      } catch {
        db = null;
      }
    }
    if (db) {
      try {
        const cached = await lookupTagTranslations(db, needed.map(r => r.tag), target);
        for (const r of needed) {
          const text = cached.get(r.tag);
          if (!text) continue;
          memory.set(keyOf(target, r.tag), text);
          result.set(r.original, text);
        }
      } catch {
        // A failed lookup: the provider is asked.
      }
    }
    emit();

    // 4. The provider. Not without the database: a call whose usage cannot be recorded
    // is not made (the chapter reader does not start without it either).
    const toSend = needed.filter(r => !result.has(r.original));
    const provider = context.provider;
    if (!toSend.length || !provider || !db) return result;
    await Promise.all(
      toSend.map(r =>
        request(r.tag, target, entries, provider).then(text => {
          if (!text) return;
          result.set(r.original, text);
          emit();
        }),
      ),
    );
    return result;
  }

  function forget(): void {
    memory.clear();
    failedAt.clear();
  }

  return { translate, forget };
}
