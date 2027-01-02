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
// limits and by glossary (a batch carries the terms of all its tags, so tags of works
// with different glossaries never share one). They run through the provider's shared
// scheduler, behind the open chapter's visible paragraphs, so rate limits and halting
// errors are shared with the reader. A tag already asked for is never sent twice at
// once, and one no screen waits for any more (TagRequest.signal) is not sent, or is
// taken back while it waits in the queue. Nothing asks for approval. After a halting
// error (wrong key, payment, quota, a queue stopped by repeated rate limits) no tag
// request is sent until the active provider changes, the app restarts, or the shared
// queue runs again (the reader resumed it, or a quota reset passed); tags then simply
// stay in the original. Tags a reply leaves out, or a provider declines, are sent again
// in smaller batches (6.2 step 4), so one tag the provider declines does not hold back
// the others; a tag it declines on its own is not sent to that provider, model and
// instructions again for DECLINED_FOR_MS, across restarts when the app passes a
// declinedStore (6.2 step 5). The switch is checked again right before each request
// leaves the queue.
//
// Nothing here logs: tags and translations reach only the provider the reader chose.

import { makeBatches, plainText, splitForRetry } from '../batch';
import { recordUsage, segmentHash, type SqlDb } from '../cache';
import { findTerms, type GlossaryEntry } from '../glossary/match';
import { paragraphGlossaryKey } from '../readerSession';
import { workLanguage } from '../resultLanguage';
import type { Scheduler } from '../scheduler';
import {
  TranslationError,
  type AdapterKind,
  type BatchPurpose,
  type BatchResult,
  type ErrorKind,
  type Limits,
  type Segment,
  type TargetLang,
  type TranslationAdapter,
  type WorkContext,
} from '../providers/types';
import { glossaryTagTranslation, normalizeTag } from './resolve';
import {
  lookupResultTranslations,
  lookupTagTranslations,
  writeResultTranslations,
  writeTagTranslations,
  type CachedTag,
  type ResultField,
  type TagRow,
  type TagWriteMeta,
} from './store';
import { fixedTagKey } from './vocabulary';

// Scheduler priority: the reader's visible paragraphs are 0, paragraphs further away
// count up from 1, whole-work jobs start at 1,000,000.
export const TAG_PRIORITY = 1;
// Scheduler "chapter" of tag requests: each batch gets `${TAG_CHAPTER_ID}:<n>`, so that
// a batch no screen waits for any more can be taken back alone. No reader cancels them.
export const TAG_CHAPTER_ID = 'ao3-tags';
// Requests within this window share one provider batch.
export const FLUSH_DELAY_MS = 50;
// A tag that failed (no usable translation when sent alone, network trouble) is not
// sent again sooner.
export const RETRY_AFTER_MS = 10 * 60_000;
// Longer text is not a tag; longer translations are not kept.
export const MAX_TAG_CHARS = 300;
const MAX_TRANSLATION_CHARS = 300;
// A declined tag is asked for again after this long, in case the provider's rules
// changed; at most MAX_DECLINED are kept (the oldest go first).
export const DECLINED_FOR_MS = 30 * 24 * 60 * 60_000;
const MAX_DECLINED = 1000;

// The reader's halting errors (readerSession), and 'rate_limit': the scheduler stops on
// all of them. A tag job meets 'rate_limit' only when the scheduler stopped after
// repeated rate limits (it requeues the job otherwise), so it waits for resume like the
// others instead of counting as the tags' failure.
const HALTING: ReadonlySet<ErrorKind> = new Set<ErrorKind>([
  'auth',
  'payment',
  'quota',
  'bad_request',
  'not_found',
  'rate_limit',
]);
// The provider declined the text (6.2 step 5), as an error rather than a result.
const DECLINING: ReadonlySet<ErrorKind> = new Set<ErrorKind>(['refusal', 'content_filter']);

const NO_WORK: WorkContext = { title: '', fandoms: [], relationships: [], characters: [] };

// What kind of short text a translator handles: AO3 tags (the default), or the titles
// or summaries of listed works (search results). The same requests, batching, caching
// and halting rules apply to each; the prompt, the table, the limits and the queue
// priority differ.
export interface TextKind {
  purpose: BatchPurpose;
  priority: number; // scheduler priority (TAG_PRIORITY for tags)
  chapterId: string; // prefix of each batch's scheduler "chapter"
  keyPrefix: string; // prefix of scheduler keys
  maxChars: number; // longer text is not sent
  maxTranslationChars: number; // longer translations are not kept
  vocabulary: boolean; // AO3's fixed vocabulary comes from the language files
  normalize(text: string): string;
  // A provider's translation as plain text, as it is shown and stored.
  clean(text: string): string;
  lookup(db: SqlDb, texts: readonly string[], target: TargetLang): Promise<Map<string, CachedTag>>;
  write(db: SqlDb, rows: readonly TagRow[], meta: TagWriteMeta): Promise<void>;
}

export const TAG_KIND: TextKind = {
  purpose: 'tags',
  priority: TAG_PRIORITY,
  chapterId: TAG_CHAPTER_ID,
  keyPrefix: 'tags',
  maxChars: MAX_TAG_CHARS,
  maxTranslationChars: MAX_TRANSLATION_CHARS,
  vocabulary: true,
  normalize: normalizeTag,
  clean: plainText,
  lookup: lookupTagTranslations,
  write: writeTagTranslations,
};

// Search results go behind tags and ahead of whole-work jobs.
export const RESULTS_PRIORITY = 2;
// AO3 caps a summary at 1,250 characters; a title at 255. Comments come in parts
// (commentText.ts).
const MAX_RESULT_CHARS = 1500;
const MAX_RESULT_TITLE_CHARS = 300;

// A summary keeps its line breaks; a title is one line.
function normalizeSummary(text: string): string {
  return String(text ?? '')
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Plain text line by line, so a summary keeps its paragraphs.
function plainLines(text: string): string {
  return normalizeSummary(String(text ?? '').split(/\r\n?|\n/).map(plainText).join('\n'));
}

export function resultKind(field: ResultField): TextKind {
  return {
    purpose: field === 'comment' ? 'comments' : 'results',
    priority: RESULTS_PRIORITY,
    chapterId: `ao3-results-${field}`,
    keyPrefix: `results-${field}`,
    // AO3 allows titles of up to 255 characters.
    maxChars: field === 'title' ? MAX_RESULT_TITLE_CHARS : MAX_RESULT_CHARS,
    maxTranslationChars: (field === 'title' ? MAX_RESULT_TITLE_CHARS : MAX_RESULT_CHARS) * 2,
    vocabulary: false,
    normalize: field === 'title' ? normalizeTag : normalizeSummary,
    clean: field === 'title' ? plainText : plainLines,
    lookup: (db, texts, target) => lookupResultTranslations(db, field, texts, target),
    write: (db, rows, meta) => writeResultTranslations(db, field, rows, meta),
  };
}

// Engines that only read English (machine translation and on-device models); the
// others are language models and read any source.
const ENGLISH_ONLY: ReadonlySet<AdapterKind> = new Set<AdapterKind>([
  'deepl',
  'google-v2',
  'microsoft',
  'niutrans',
  'on-device',
]);

// Whether an engine translates only English, so other works are not sent to it.
export function readsOnlyEnglish(kind: AdapterKind): boolean {
  return ENGLISH_ONLY.has(kind);
}

// Whether an engine is of no use for a work that AO3 lists in this language. A Chinese work is none of
// these: what is Chinese in a chapter is left out before anything is sent.
export function cannotRead(kind: AdapterKind, language: unknown): boolean {
  return readsOnlyEnglish(kind) && !!language && language !== 'Unknown' && workLanguage({ language }) === 'und';
}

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
  // Keeps the declined tags across restarts: `load` gives the text `save` was last
  // given, or null. Without it they are kept for the session only.
  declinedStore?: DeclinedTagStore;
  // What is translated; tags when absent.
  kind?: TextKind;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
}

export interface DeclinedTagStore {
  load(): Promise<string | null>;
  save(text: string): Promise<void>;
}

export interface TagRequest {
  tags: readonly string[]; // fandom, relationship, character and additional tags
  // Ratings, warnings and categories: only ever looked up in the language files.
  vocabulary?: readonly string[];
  // The glossary entries that apply, in priority order (GlossaryStore.loadForWork);
  // read only when the switch is on.
  glossary?: () => Promise<readonly GlossaryEntry[] | undefined>;
  // Aborted when the screen that asked no longer shows the tags. A tag no request waits
  // for any more is not sent; one still waiting in the scheduler's queue is taken back.
  // One already sent is left to finish: it may be billed, so its result is kept.
  signal?: AbortSignal;
  // The texts' language (BCP 47, e.g. AO3's lang attribute). Engines that read only
  // English are not asked for text in another or an unknown language; when absent,
  // every engine is.
  sourceLanguage?: string;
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
  // Drops translations held in memory, after the reader deleted the stored ones, and
  // the declined tags (kept ones included): every tag may be asked for again.
  // Done once the kept ones are replaced.
  forget(): Promise<void>;
  // Texts that failed may be asked for again at once: the reader asked by hand.
  retryFailed(): void;
}

// A provider's translation, and the provider id that made it (null for a stored row
// with none).
interface Made {
  translation: string;
  providerId: string | null;
}

// One provider request of tags, as submitted to the scheduler.
interface Batch {
  chapterId: string; // its own scheduler "chapter" (TAG_CHAPTER_ID)
  scheduler: Scheduler;
  items: Pending[];
  started: boolean; // the scheduler ran it: no longer taken back
}

interface Pending {
  key: string;
  tag: string; // normalised
  gkey: string | null; // what the glossary gives the tag (glossaryKeyOf)
  target: TargetLang;
  entries: readonly GlossaryEntry[];
  glossary: string; // glossaryGroupOf(entries)
  provider: TagProvider;
  attempt: number; // retry round (6.2 step 4); 0 for the first request
  generation: number; // forget() calls before it was asked for
  wanted: number; // translate() calls waiting for it that have not given up
  batch: Batch | null; // the batch it was last submitted in
  settled: boolean;
  promise: Promise<Made | null>;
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

function cleanTranslation(text: string | undefined, max: number, clean: (t: string) => string): string | null {
  if (typeof text !== 'string') return null;
  const plain = clean(text);
  if (!plain || Array.from(plain).length > max) return null;
  return plain;
}

function isEnglish(lang: string): boolean {
  return /^en(-|$)/i.test(String(lang ?? '').trim());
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

// Names a glossary (its entries, in priority order) by everything that decides the
// terms a batch is sent with. Tags of different glossaries never share a batch: one tag
// would otherwise get another work's terms, and be stored as made without them.
function glossaryGroupOf(entries: readonly GlossaryEntry[]): string {
  return JSON.stringify(entries.map(e => [e.id, e.kind, e.caseSensitive, e.source, e.target]));
}

// The declined tags kept by a declinedStore, those older than DECLINED_FOR_MS left out.
function parseDeclined(text: string | null, t: number): [string, number][] {
  let raw: any;
  try {
    raw = text ? JSON.parse(text) : null;
  } catch {
    return [];
  }
  if (!raw || raw.v !== 1 || !Array.isArray(raw.tags)) return [];
  const out: [string, number][] = [];
  for (const item of raw.tags) {
    if (!Array.isArray(item) || typeof item[0] !== 'string' || typeof item[1] !== 'number') continue;
    if (!Number.isFinite(item[1]) || t - item[1] >= DECLINED_FOR_MS) continue;
    out.push([item[0], item[1]]);
  }
  return out.slice(-MAX_DECLINED);
}

export function createTagTranslator(deps: TagTranslatorDeps): TagTranslator {
  const spec = deps.kind ?? TAG_KIND;
  const now = deps.now ?? (() => Date.now());
  const setTimer = deps.setTimer ?? ((fn: () => void, ms: number): unknown => setTimeout(fn, ms));

  const memory = new Map<string, Made>(); // target + glossary key + tag -> translation
  let generation = 0; // forget() calls so far
  const inflight = new Map<string, Pending>(); // asked for, not yet answered
  const failedAt = new Map<string, number>();
  // Tags a provider declined on their own (declinedKey -> when), oldest first: not sent
  // to that provider, model and instructions again (6.2 step 5).
  const declined = new Map<string, number>();
  let declinedLoad: Promise<void> | null = null;
  let declinedSave: Promise<void> = Promise.resolve();
  let pending: Pending[] = [];
  let flushQueued = false;
  let batches = 0;
  // The scheduler of the provider whose halting error stopped tag requests.
  let haltedOn: Scheduler | null = null;

  const keyOf = (target: TargetLang, tag: string, gkey: string | null) => `${target}\u0001${gkey ?? ''}\u0001${tag}`;
  const declinedKey = (provider: TagProvider, key: string) =>
    `${provider.providerId}\u0001${provider.adapter.model}\u0001${segmentHash(provider.instructions ?? '')}\u0001${key}`;

  // Reads the declined tags kept from earlier sessions, once, before the first request
  // (so nothing was declined this session yet).
  function loadDeclined(): Promise<void> {
    if (!declinedLoad) {
      const store = deps.declinedStore;
      const gen = generation;
      declinedLoad = (async () => {
        let text: string | null = null;
        try {
          text = store ? await store.load() : null;
        } catch {
          text = null;
        }
        if (gen !== generation) return; // forget() replaced them meanwhile
        for (const [k, at] of parseDeclined(text, now())) declined.set(k, at);
      })();
    }
    return declinedLoad;
  }

  function saveDeclined(): void {
    while (declined.size > MAX_DECLINED) declined.delete(declined.keys().next().value as string);
    const store = deps.declinedStore;
    if (!store) return;
    const text = JSON.stringify({ v: 1, tags: [...declined] });
    // In order, so that an older list never overwrites a newer one.
    declinedSave = declinedSave.then(() => store.save(text)).catch(() => undefined);
  }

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
    glossary: string,
    provider: TagProvider,
    signal: AbortSignal | undefined,
  ): Promise<Made | null> {
    const key = keyOf(target, tag, gkey);
    const known = memory.get(key);
    if (known) return Promise.resolve(known);
    const existing = inflight.get(key);
    if (existing) {
      want(existing, signal);
      return existing.promise;
    }
    const dkey = declinedKey(provider, key);
    const declinedAt = declined.get(dkey);
    if (declinedAt != null) {
      if (now() - declinedAt < DECLINED_FOR_MS) return Promise.resolve(null);
      declined.delete(dkey);
    }
    const failed = failedAt.get(key);
    if (failed != null && now() - failed < RETRY_AFTER_MS) return Promise.resolve(null);
    if (halted(provider)) return Promise.resolve(null);
    let resolve!: (v: Made | null) => void;
    const promise = new Promise<Made | null>(r => {
      resolve = r;
    });
    const p: Pending = {
      key,
      tag,
      gkey,
      target,
      entries,
      glossary,
      provider,
      attempt: 0,
      generation,
      wanted: 0,
      batch: null,
      settled: false,
      promise,
      settle: made => {
        if (p.settled) return;
        p.settled = true;
        if (inflight.get(key) === p) inflight.delete(key);
        resolve(made);
      },
    };
    inflight.set(key, p);
    pending.push(p);
    want(p, signal);
    if (!flushQueued) {
      flushQueued = true;
      setTimer(() => {
        flushQueued = false;
        flush().catch(() => undefined);
      }, FLUSH_DELAY_MS);
    }
    return promise;
  }

  // Counts a translate() call waiting for `p`. One without a signal never gives up.
  function want(p: Pending, signal: AbortSignal | undefined): void {
    p.wanted += 1;
    signal?.addEventListener('abort', () => giveUp(p), { once: true });
  }

  // A translate() call stopped waiting for `p`. When none waits any more, `p` is not
  // sent, or its batch is taken back from the scheduler's queue if no tag of it is
  // wanted either. Not counted as a failure: it may be asked for again at once.
  function giveUp(p: Pending): void {
    p.wanted -= 1;
    if (p.wanted > 0 || p.settled) return;
    const batch = p.batch;
    if (!batch) {
      // Not submitted yet: waiting for the flush, or in it while the switch is read.
      const i = pending.indexOf(p);
      if (i >= 0) pending.splice(i, 1);
      p.settle(null);
      return;
    }
    if (batch.started || batch.items.some(q => q.wanted > 0)) return;
    try {
      batch.scheduler.cancelChapter(batch.chapterId);
    } catch {
      // Left in the queue: it is answered and kept as usual.
      return;
    }
    settleAll(batch.items, null);
  }

  async function flush(): Promise<void> {
    const items = pending;
    pending = [];
    // One group per provider queue (the provider may change between requests), target
    // and glossary.
    const groups = new Map<Scheduler, Map<string, Pending[]>>();
    for (const p of items) {
      let byKey = groups.get(p.provider.scheduler);
      if (!byKey) groups.set(p.provider.scheduler, (byKey = new Map()));
      const k = `${p.target}\u0001${p.glossary}`;
      const list = byKey.get(k);
      if (list) list.push(p);
      else byKey.set(k, [p]);
    }
    const on = await isEnabled();
    for (const byKey of groups.values()) {
      for (const all of byKey.values()) {
        // Given up on while the switch was read: not sent.
        const list = all.filter(p => !p.settled);
        if (!list.length) continue;
        // Turned off meanwhile, or halted: nothing is sent.
        if (!on || halted(list[0].provider)) {
          for (const p of list) p.settle(null);
          continue;
        }
        const provider = list[0].provider;
        const target = list[0].target;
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

  // `items` share a provider, target and glossary (flush).
  function sendBatch(provider: TagProvider, target: TargetLang, items: Pending[]): void {
    const segments: Segment[] = items.map((p, i) => ({ index: i, text: segmentText(p.tag), hash: '' }));
    const entries = items[0].entries as GlossaryEntry[];
    const terms = entries.length ? findTerms(items.map(p => p.tag).join('\n'), entries) : [];
    const sourceChars = items.reduce((n, p) => n + Array.from(p.tag).length, 0);
    // The terms are part of the key: the same tags with other terms are another request.
    const keyText = `${segments.map(s => s.text).join('\n')}\u0002${terms
      .map(h => `${h.source}\u0001${h.target ?? ''}`)
      .join('\n')}`;
    batches += 1;
    const batch: Batch = { chapterId: `${spec.chapterId}:${batches}`, scheduler: provider.scheduler, items, started: false };
    for (const p of items) p.batch = batch;
    let submitted: Promise<BatchResult>;
    try {
      submitted = provider.scheduler.submit({
        key: `${spec.keyPrefix}:${target}:${segmentHash(keyText)}`,
        chapterId: batch.chapterId,
        priority: spec.priority,
        sourceChars,
        run: async signal => {
          batch.started = true;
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
            purpose: spec.purpose,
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
    const texts = items.map((_p, i) => cleanTranslation(result.translations.get(i), spec.maxTranslationChars, spec.clean));
    // Asked for before the reader deleted the stored translations: shown, not kept.
    const keep = (p: Pending) => p.generation === generation;
    const rows = items.flatMap((p, i) =>
      texts[i] && keep(p) ? [{ tag: p.tag, translation: texts[i]!, glossaryKey: p.gkey }] : [],
    );
    if (db && rows.length) {
      try {
        await spec.write(db, rows, { target, source: 'provider', providerId: provider.providerId, model, now: now() });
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
  // A declined tag is then not sent to this provider, model and instructions again for
  // DECLINED_FOR_MS (6.2 step 5); any other waits RETRY_AFTER_MS. Tags no screen waits
  // for any more are not sent again.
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
      let added = false;
      for (const p of missing) {
        // Asked for before forget(): not kept, as its translation would not be.
        if (declinedBatch && p.generation === generation) {
          declined.set(declinedKey(provider, p.key), now());
          added = true;
        } else if (!declinedBatch) failedAt.set(p.key, now());
        p.settle(null);
      }
      if (added) saveDeclined();
      return;
    }
    const wanted = missing.filter(p => {
      if (p.wanted > 0) return true;
      p.settle(null);
      return false;
    });
    if (!wanted.length) return;
    const attempt = Math.max(...wanted.map(p => p.attempt)) + 1;
    for (const p of wanted) p.attempt = attempt;
    const positions: Segment[] = wanted.map((_p, i) => ({ index: i, text: '', hash: '' }));
    for (const group of splitForRetry(positions, attempt)) {
      sendBatch(provider, target, group.map(s => wanted[s.index]));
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
    for (const text of spec.vocabulary ? vocabulary : []) {
      const key = fixedTagKey(text);
      const fixed = key ? fixedText(key, target) : null;
      if (fixed) result.set(text, fixed);
    }
    const rest: { original: string; tag: string }[] = [];
    for (const original of tags) {
      const tag = spec.normalize(original);
      if (!tag || Array.from(tag).length > spec.maxChars) continue;
      const key = spec.vocabulary ? fixedTagKey(tag) : null;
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
        const cached = await spec.lookup(db, needed.map(r => r.tag), target);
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
    if (readsOnlyEnglish(provider.adapter.kind) && req.sourceLanguage !== undefined && !isEnglish(req.sourceLanguage)) {
      return result;
    }
    await loadDeclined();
    // The screen stopped showing the tags meanwhile: nothing is asked for.
    const signal = req.signal;
    if (signal?.aborted) return result;
    const glossary = glossaryGroupOf(entries);
    await Promise.all(
      toSend.map(r =>
        request(r.tag, r.gkey, target, entries, glossary, provider, signal).then(made => {
          if (!made) return;
          take(r.original, made);
          emit();
        }),
      ),
    );
    return result;
  }

  function forget(): Promise<void> {
    generation += 1;
    memory.clear();
    failedAt.clear();
    declined.clear();
    // The kept list is replaced by the empty one: nothing older is to be read.
    declinedLoad = Promise.resolve();
    saveDeclined();
    return declinedSave;
  }

  function retryFailed(): void {
    failedAt.clear();
  }

  return { translate, forget, retryFailed };
}
