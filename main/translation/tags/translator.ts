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
// glossary change applies at once without a revision check. A provider translation is
// kept with what the glossary gave the tag when it was sent (paragraphGlossaryKey) and
// used only while the glossary still gives the tag the same, so a glossary change (or
// another work's own glossary) reaches those too.
//
// Provider requests: the tags asked for within FLUSH_DELAY_MS (all the tags of a
// screen) go out together, one tag per segment, split only by the provider's batch
// limits. They run through the provider's shared scheduler, behind the open chapter's
// visible paragraphs, so rate limits and halting errors are shared with the reader.
// A tag already asked for is never sent twice at once. Nothing asks for approval. After
// a halting error (wrong key, payment, quota) no tag request is sent until the active
// provider changes, the app restarts, or the shared queue runs again (the reader
// resumed it, or a quota reset passed); tags then simply stay in the original. Tags a
// reply leaves out, or a provider declines, are sent again in smaller batches (6.2
// step 4), so one tag the provider declines does not hold back the others; a tag it
// declines on its own is not sent to that provider again this session (6.2 step 5).
// The switch is checked again right before each request leaves the queue.
//
// Nothing here logs: tags and translations reach only the provider the reader chose.

import { makeBatches, plainText, splitForRetry } from '../batch';
import { recordUsage, segmentHash, type SqlDb } from '../cache';
import { findTerms, type GlossaryEntry } from '../glossary/match';
import { paragraphGlossaryKey } from '../readerSession';
import type { Scheduler } from '../scheduler';
import {
  TranslationError,
  type AdapterKind,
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
// A tag that failed (no usable translation when sent alone, network trouble) is not
// sent again sooner.
export const RETRY_AFTER_MS = 10 * 60_000;
// Longer text is not a tag; longer translations are not kept.
export const MAX_TAG_CHARS = 300;
const MAX_TRANSLATION_CHARS = 300;

// The reader's halting errors (readerSession): the scheduler stops on all of them.
const HALTING: ReadonlySet<ErrorKind> = new Set<ErrorKind>(['auth', 'payment', 'quota', 'bad_request', 'not_found']);
// The provider declined the text (6.2 step 5), as an error rather than a result.
const DECLINING: ReadonlySet<ErrorKind> = new Set<ErrorKind>(['refusal', 'content_filter']);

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

// Where the translations of an update came from, for credit some engines' terms ask
// for (main/translation/attribution.ts). The credit follows the provider that made each
// translation, which for a stored one need not be the provider active now.
export interface TagSources {
  // Text -> the provider id (cache.providerIdFor) that made its translation, whether
  // stored or asked for this session. Texts translated from the language files or the
  // glossary are absent.
  madeBy: ReadonlyMap<string, string>;
}

export interface TagTranslator {
  // Resolves with every translation it found; onUpdate gets the same map as it grows
  // (local sources first, then each provider batch), and where its entries came from.
  translate(
    req: TagRequest,
    onUpdate?: (translations: TagTranslations, sources: TagSources) => void,
  ): Promise<TagTranslations>;
  // Drops translations held in memory, after the reader deleted the stored ones.
  forget(): void;
}

// A provider's translation, and the provider id that made it (null for a stored row
// with none).
interface Made {
  translation: string;
  providerId: string | null;
}

interface Pending {
  key: string;
  tag: string; // normalised
  gkey: string | null; // what the glossary gives the tag (glossaryKeyOf)
  target: TargetLang;
  entries: readonly GlossaryEntry[];
  provider: TagProvider;
  attempt: number; // retry round (6.2 step 4); 0 for the first request
  generation: number; // forget() calls before it was asked for
  settle: (made: Made | null) => void;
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

// What the glossary gives a tag, stored with its provider translation: a row made with
// other glossary terms (an older glossary, another work's own entries) is not used.
// Engines that take no terms get null (paragraphGlossaryKey).
function glossaryKeyOf(tag: string, entries: readonly GlossaryEntry[], kind: AdapterKind): string | null {
  if (!entries.length) return null;
  try {
    return paragraphGlossaryKey(tag, entries as GlossaryEntry[], kind);
  } catch {
    return null;
  }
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

  const memory = new Map<string, Made>(); // target + glossary key + tag -> translation
  let generation = 0; // forget() calls so far
  const inflight = new Map<string, Promise<Made | null>>(); // asked for, not yet answered
  const failedAt = new Map<string, number>();
  // Tags a provider declined on their own, with the scheduler of that provider: not
  // sent to it again until it changes (6.2 step 5).
  const declined = new Map<string, Scheduler>();
  let pending: Pending[] = [];
  let flushQueued = false;
  // The scheduler of the provider whose halting error stopped tag requests.
  let haltedOn: Scheduler | null = null;

  const keyOf = (target: TargetLang, tag: string, gkey: string | null) => `${target}\u0001${gkey ?? ''}\u0001${tag}`;

  async function isEnabled(): Promise<boolean> {
    try {
      return (await deps.enabled()) === true;
    } catch {
      return false;
    }
  }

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
    gkey: string | null,
    target: TargetLang,
    entries: readonly GlossaryEntry[],
    provider: TagProvider,
  ): Promise<Made | null> {
    const key = keyOf(target, tag, gkey);
    const known = memory.get(key);
    if (known) return Promise.resolve(known);
    const existing = inflight.get(key);
    if (existing) return existing;
    if (declined.get(key) === provider.scheduler) return Promise.resolve(null);
    const failed = failedAt.get(key);
    if (failed != null && now() - failed < RETRY_AFTER_MS) return Promise.resolve(null);
    if (halted(provider)) return Promise.resolve(null);
    let resolve!: (v: Made | null) => void;
    const promise = new Promise<Made | null>(r => {
      resolve = r;
    });
    inflight.set(key, promise);
    pending.push({
      key,
      tag,
      gkey,
      target,
      entries,
      provider,
      attempt: 0,
      generation,
      settle: made => {
        if (inflight.get(key) === promise) inflight.delete(key);
        resolve(made);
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
    const on = await isEnabled();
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
            sendBatch(provider, target, batch.map(s => list[s.index]));
          }
        } catch {
          settleAll(list, null); // settled ones stay as they are
        }
      }
    }
  }

  function sendBatch(provider: TagProvider, target: TargetLang, items: Pending[]): void {
    const segments: Segment[] = items.map((p, i) => ({ index: i, text: segmentText(p.tag), hash: '' }));
    const entries = unionEntries(items.map(p => p.entries));
    const terms = entries.length ? findTerms(items.map(p => p.tag).join('\n'), entries) : [];
    const sourceChars = items.reduce((n, p) => n + Array.from(p.tag).length, 0);
    // The terms are part of the key: the same tags with other terms are another request.
    const keyText = `${segments.map(s => s.text).join('\n')}\u0002${terms
      .map(h => `${h.source}\u0001${h.target ?? ''}`)
      .join('\n')}`;
    let submitted: Promise<BatchResult>;
    try {
      submitted = provider.scheduler.submit({
        key: `tags:${target}:${segmentHash(keyText)}`,
        chapterId: TAG_CHAPTER_ID,
        priority: TAG_PRIORITY,
        sourceChars,
        run: async signal => {
          // Turned off while the job waited in the queue: nothing is sent.
          if (!(await isEnabled())) throw new TranslationError('aborted');
          return provider.adapter.translateBatch({
            segments,
            target,
            work: NO_WORK,
            terms,
            previous: [],
            instructions: provider.instructions,
            signal,
            purpose: 'tags',
          });
        },
      });
    } catch (e) {
      submitted = Promise.reject(e);
    }
    submitted.then(
      result => onResult(provider, target, items, sourceChars, result).catch(() => settleAll(items, null)),
      error => onError(provider, target, items, error),
    );
  }

  function settleAll(items: Pending[], value: Made | null): void {
    for (const p of items) p.settle(value);
  }

  async function onResult(
    provider: TagProvider,
    target: TargetLang,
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
    const texts = items.map((_p, i) => cleanTranslation(result.translations.get(i)));
    // Asked for before the reader deleted the stored translations: shown, not kept.
    const keep = (p: Pending) => p.generation === generation;
    const rows = items.flatMap((p, i) =>
      texts[i] && keep(p) ? [{ tag: p.tag, translation: texts[i]!, glossaryKey: p.gkey }] : [],
    );
    if (db && rows.length) {
      try {
        await writeTagTranslations(db, rows, { target, source: 'provider', providerId: provider.providerId, model, now: now() });
      } catch {
        // Shown anyway; it is simply not cached.
      }
    }
    const missing: Pending[] = [];
    items.forEach((p, i) => {
      const text = texts[i];
      if (!text) {
        missing.push(p);
        return;
      }
      const made: Made = { translation: text, providerId: provider.providerId };
      if (keep(p)) memory.set(p.key, made);
      failedAt.delete(p.key);
      p.settle(made);
    });
    if (missing.length) {
      retryMissing(provider, target, items, missing, result.finish === 'refused' || result.finish === 'filtered');
    }
  }

  // Tags a batch did not return (6.2 step 4) are sent again in halves, then one by one
  // (splitForRetry), so a tag the provider declines or drops does not hold back the
  // others. Not split again: a tag sent alone; the only tag missing from a declined
  // batch; a batch with no usable translation at all that was not declined (the
  // provider is not answering in the format; smaller batches would only cost more).
  // A declined tag is then not sent to this provider again this session (6.2 step 5);
  // any other waits RETRY_AFTER_MS.
  function retryMissing(
    provider: TagProvider,
    target: TargetLang,
    batch: Pending[],
    missing: Pending[],
    declinedBatch: boolean,
  ): void {
    const final =
      batch.length === 1 ||
      (declinedBatch && missing.length === 1) ||
      (!declinedBatch && missing.length === batch.length);
    if (final) {
      for (const p of missing) {
        if (declinedBatch) declined.set(p.key, provider.scheduler);
        else failedAt.set(p.key, now());
        p.settle(null);
      }
      return;
    }
    const attempt = Math.max(...missing.map(p => p.attempt)) + 1;
    for (const p of missing) p.attempt = attempt;
    const positions: Segment[] = missing.map((_p, i) => ({ index: i, text: '', hash: '' }));
    for (const group of splitForRetry(positions, attempt)) {
      sendBatch(provider, target, group.map(s => missing[s.index]));
    }
  }

  function onError(provider: TagProvider, target: TargetLang, items: Pending[], error: unknown): void {
    const kind: ErrorKind = error instanceof TranslationError ? error.kind : 'bad_output';
    if (HALTING.has(kind)) haltedOn = provider.scheduler;
    if (DECLINING.has(kind)) {
      retryMissing(provider, target, items, items, true);
      return;
    }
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
    onUpdate?: (translations: TagTranslations, sources: TagSources) => void,
  ): Promise<TagTranslations> {
    const result = new Map<string, string>();
    const madeBy = new Map<string, string>();
    let emitQueued = false;
    const emit = () => {
      if (!onUpdate || emitQueued) return;
      emitQueued = true;
      Promise.resolve().then(() => {
        emitQueued = false;
        try {
          onUpdate(new Map(result), { madeBy: new Map(madeBy) });
        } catch {
          // A listener's failure must not stop the translations.
        }
      });
    };

    const tags = uniqueStrings(req.tags);
    const vocabulary = uniqueStrings(req.vocabulary);
    if (!tags.length && !vocabulary.length) return result;
    // Off (decision D4): nothing is read, sent or shown.
    if (!(await isEnabled())) return result;
    let context: TagContext;
    try {
      context = await deps.context();
    } catch {
      return result;
    }
    const target = context.target;
    // A provider's translation of `original`, with the provider that made it.
    const take = (original: string, made: Made) => {
      result.set(original, made.translation);
      if (made.providerId) madeBy.set(original, made.providerId);
    };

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
    // What the glossary gives each tag left (glossaryKeyOf); a stored translation made
    // with other terms is not used. Without a provider, keys are those of engines that
    // take terms.
    const kind: AdapterKind = context.provider?.adapter.kind ?? 'openai-compatible';
    const unresolved: { original: string; tag: string; gkey: string | null }[] = [];
    for (const r of rest) {
      let text: string | null = null;
      try {
        text = glossaryTagTranslation(r.tag, entries, target);
      } catch {
        text = null;
      }
      if (text) result.set(r.original, text);
      else unresolved.push({ ...r, gkey: glossaryKeyOf(r.tag, entries, kind) });
    }

    // 3. Memory, then the cache.
    const needed: typeof unresolved = [];
    for (const r of unresolved) {
      const known = memory.get(keyOf(target, r.tag, r.gkey));
      if (known) take(r.original, known);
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
          const row = cached.get(r.tag);
          // Made with other glossary terms than the tag now gets: asked for again.
          if (!row || row.glossaryKey !== r.gkey) continue;
          const made: Made = { translation: row.translation, providerId: row.providerId };
          memory.set(keyOf(target, r.tag, r.gkey), made);
          take(r.original, made);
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
        request(r.tag, r.gkey, target, entries, provider).then(made => {
          if (!made) return;
          take(r.original, made);
          emit();
        }),
      ),
    );
    return result;
  }

  function forget(): void {
    generation += 1;
    memory.clear();
    failedAt.clear();
    declined.clear();
  }

  return { translate, forget };
}
