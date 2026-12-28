// Translation of one open chapter (translation design 6.2, 8, 9): the React Native side
// of the reader bridge. No React and no native imports; the screen passes in the
// adapter, scheduler, cache database and a `send` function that delivers commands to
// the WebView.
//
// Flow: the page reports its segments; cached translations are applied at once; the
// rest are batched nearest the reader's position first, a few batches at a time so a
// scroll re-orders what is left; each finished batch is written to the cache, its
// usage recorded, and applied. Segments a batch did not return are retried in smaller
// batches before they are marked failed. With an `approve` dep, a chapter's segments
// are offered to it before the first one is sent (design 10): when it says no, they
// wait for approve(). With a `credit` dep, every apply command also says whether the
// chapter now shows a translation whose engine's terms ask for a credit line, by the
// provider each shown translation was made by (cached ones included).

import { makeBatches, plainText } from './batch';
import { PROMPT_VERSION } from './prompt';
import {
  lookupChapter,
  deletionCount,
  recordUsage,
  segmentHash,
  writeTranslations,
  type CachedSegment,
  type ChapterKey,
  type SqlDb,
  type TranslationRow,
} from './cache';
import { idNow } from '../storage/chapterIds';
import { isRetried, MAX_TRIES, type CancelOptions, type Scheduler } from './scheduler';
import { findTerms, type GlossaryEntry } from './glossary/match';
import { toTraditional } from './opencc';
import {
  TranslationError,
  type BatchResult,
  type Limits,
  type Segment,
  type AdapterKind,
  type TranslationAdapter,
  type WorkContext,
} from './providers/types';

export type SegmentKind = 'body' | 'title' | 'summary' | 'notes';
export type SegState = 'waiting' | 'failed' | 'declined' | 'done';
// On the wire 'none' removes a paragraph's status line without changing its state.
// 'stale': translated with a glossary that would now give the paragraph other terms.
export type WireState = 'waiting' | 'failed' | 'declined' | 'stale' | 'none';

// Commands to the WebView (translationScript.js); the screen adds the chapter key.
// `credit` is present only with deps.credit: whether any translation the page shows
// after this apply needs the credit line.
export type BridgeCommand =
  | { cmd: 'apply'; items: { seg: number; text: string }[]; credit?: boolean }
  | { cmd: 'state'; items: { seg: number; state: WireState }[] };

// Segments still to translate: source characters as the reader sees them, and the
// number of segments sent (a long paragraph counts once per part).
export interface PendingWork {
  chars: number;
  segments: number;
}

export interface SessionProgress {
  total: number; // segments to translate in this chapter
  done: number; // translated or found in the cache
  failed: number;
  declined: number;
  // Batches queued or in flight; false while waiting for approval. In a stopped chapter: those for
  // paragraphs that the reader has asked for since.
  running: boolean;
  error: TranslationError | null; // a stop: wrong key, no balance, quota used up
  stopped: boolean; // the reader pressed stop
  approval: PendingWork | null; // waiting for approve() before anything is sent
  stale: number; // done paragraphs translated with an older prompt or glossary (section 9)
}

export interface SessionDeps {
  adapter: TranslationAdapter;
  scheduler: Scheduler;
  limits: Pick<Limits, 'concurrency' | 'batchSegments' | 'batchChars'>;
  db: SqlDb;
  providerId: string;
  send: (command: BridgeCommand) => void;
  onProgress: (progress: SessionProgress) => void;
  now?: () => number;
  // Asked before a segment list (after the cache) or a whole-chapter retranslation is
  // sent; false keeps it queued until approve(). Single paragraphs never ask.
  approve?: (pending: PendingWork) => boolean;
  // Asked before each request, also one for what was approved or asked for by hand: true keeps it back until
  // ask().
  hold?: () => boolean;
  // Per glossary: names checked in finished paragraphs, and how many of them the
  // translation did not use (section 11; counted, never fixed automatically).
  onTermCheck?: (counts: Map<number, TermCheck>) => void;
  // Added to every batch's priority: a whole-work job runs behind the open chapter.
  priorityBase?: number;
  // Keeps a job's scheduler entries apart from the reader's for the same chapter, so
  // one never cancels the other's requests.
  tagPrefix?: string;
  // What is stored for a paragraph while its request is out stays. For a job: it fills in what has no
  // translation, and the reader can have chosen another engine since.
  keepExisting?: boolean;
  // Whether translations made by this provider (a cache row's provider id, or
  // providerId above) must be shown with a credit line (main/translation/attribution.ts).
  // With it, apply commands carry `credit`; the credit then follows the translations on
  // the page, not the provider active now.
  credit?: (providerId: string) => boolean;
}

// Why a segment list would be ignored, or null when it is usable.
export function segmentListProblem(raw: unknown): string | null {
  if (!Array.isArray(raw)) return 'not a list';
  if (raw.length > MAX_SEGMENTS) return 'too many segments';
  let total = 0;
  for (const item of raw) {
    const text = (item as any)?.text;
    if (typeof text === 'string') total += text.length;
  }
  return total > MAX_TOTAL_CHARS ? 'too long' : null;
}

export interface TermCheck {
  checked: number;
  missed: number;
}

// Engines that take no glossary terms.
const NO_GLOSSARY: ReadonlySet<AdapterKind> = new Set(['niutrans', 'on-device']);

// What the glossary gives one paragraph, as a short key stored with its translation
// (cache glossary_rev): the paragraph is stale when the glossary would now give it
// something else. The key does not depend on the engine, so switching between
// engines that take terms marks nothing stale; engines that take none store none.
export function paragraphGlossaryKey(
  source: string,
  entries: GlossaryEntry[],
  adapterKind: AdapterKind,
): string | null {
  if (NO_GLOSSARY.has(adapterKind)) return null;
  const hits = findTerms(plainText(source), entries, Infinity);
  if (!hits.length) return null;
  return segmentHash(
    hits
      .map(h => `${h.kind}\u0001${h.source}\u0001${h.target ?? ''}`)
      .sort()
      .join('\u0002'),
  );
}

// Did the translation use each glossary name of its source? Machine translation
// gets names protected (5.4); an LLM only gets them listed, so it may not.
export function checkTerms(
  pairs: { source: string; translation: string }[],
  entries: GlossaryEntry[],
  target: ChapterKey['target'],
): Map<number, TermCheck> {
  const counts = new Map<number, TermCheck>();
  for (const { source, translation } of pairs) {
    const done = plainText(translation);
    for (const hit of findTerms(plainText(source), entries, Infinity)) {
      if (hit.kind !== 'name' || !hit.target) continue;
      const c = counts.get(hit.glossaryId) ?? { checked: 0, missed: 0 };
      c.checked += 1;
      const used =
        done.includes(hit.target) || (target === 'zh-Hant' && done.includes(toTraditional(hit.target)));
      if (!used) c.missed += 1;
      counts.set(hit.glossaryId, c);
    }
  }
  return counts;
}

export interface SessionInput {
  key: ChapterKey;
  work: WorkContext;
  instructions?: string;
  kinds?: ReadonlySet<SegmentKind>; // which parts to translate; all by default
  // The work's glossary entries in priority order and their revision
  // (GlossaryStore.loadForWork); none in step 1.
  glossary?: { entries: GlossaryEntry[]; rev: number };
}

export interface ReaderSession {
  onSegments(raw: unknown): Promise<void>;
  onVisible(first: unknown, last: unknown): void;
  retry(seg: unknown): void;
  retryFailed(): void; // the paragraphs progress().failed counts
  retranslate(seg: unknown): void;
  retranslateChapter(): void;
  retranslateStale(): void; // the paragraphs progress().stale counts
  stop(): void;
  resume(): void;
  approve(): void;
  ask(): void; // offers what waits for approve() to deps.approve once more, or sends what deps.hold kept back
  dispose(): void;
  texts(seg: unknown): { source: string; translation: string } | null;
  progress(): SessionProgress;
  // A changed glossary applies to batches sent from now on; done paragraphs stay.
  setGlossary(glossary: SessionInput['glossary']): void;
}

const KINDS: ReadonlySet<string> = new Set(['body', 'title', 'summary', 'notes']);
const MAX_SEGMENTS = 20_000;
const MAX_SEGMENT_CHARS = 100_000;
// All segments of one chapter together; the longest AO3 chapters are well under this.
const MAX_TOTAL_CHARS = 5_000_000;
// Longer paragraphs are split at sentence ends and translated as parts (6.1).
export const PART_CHARS = 2_500;
const APPLY_CHUNK = 50;
// Retry rounds for segments a batch did not return (6.2 step 4): batches of half the
// size, then a quarter, then one segment each; after that the segment is failed.
const MAX_ATTEMPTS = 4;
// Halting errors: nothing more is sent until the reader acts (design 4.4, 6.4). 'rate_limit' comes
// only when the scheduler has given up after several pauses, and refuses everything until resume().
const HALTING = new Set(['auth', 'payment', 'bad_request', 'not_found', 'quota', 'rate_limit']);
const DECLINING = new Set(['refusal', 'content_filter']);

interface Part {
  id: number; // index sent to the adapter; unique in the session
  seg: number;
  text: string;
  attempt: number;
  // How often it was sent and came to nothing for a reason that has nothing to do with it (MAX_TRIES).
  // The scheduler counts that by request; a paragraph that goes to another session and back has several.
  tries: number;
  // What it was sent in last. Queued anew since, it does not come back from there.
  batch: Part[] | null;
}

interface SegInfo {
  seg: number;
  kind: SegmentKind;
  source: string;
  hash: string;
  parts: Part[];
  partTexts: (string | null)[];
  translation: string | null;
  state: SegState | 'pending' | 'skipped';
  byHand: boolean; // the reader has asked for this one: it goes without the question about the cost
  // Sent again only as its translation is out of date: one made since as it would be made here will do.
  outdated: boolean;
  // The glossary key its translation was made with, and its prompt version.
  gkey: string | null;
  promptVersion: number;
  // The provider id of the translation the page shows for it, or null for none.
  by: string | null;
}

// Splits text longer than `max` characters at sentence ends outside markers, falling
// back to spaces, so every part has balanced markers. Text with no usable break stays
// whole.
export function splitLongText(text: string, max = PART_CHARS): string[] {
  if (text.length <= max) return [text];
  const sentenceEnds: number[] = [];
  const spaces: number[] = [];
  let depth = 0;
  const re = /<(\/?)i\d+>|([.!?…。！？]["'”’)\]]*)(\s+)|(\s+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m[0].startsWith('<')) depth += m[1] ? -1 : 1;
    else if (depth === 0 && m[2]) sentenceEnds.push(m.index + m[2].length + m[3].length);
    else if (depth === 0 && m[4]) spaces.push(m.index + m[4].length);
  }
  const parts: string[] = [];
  let start = 0;
  while (text.length - start > max) {
    const limit = start + max;
    const pick = (list: number[]) => {
      let best = -1;
      for (const p of list) if (p > start + max / 4 && p <= limit) best = p;
      return best;
    };
    let cut = pick(sentenceEnds);
    if (cut < 0) cut = pick(spaces);
    if (cut < 0) break;
    parts.push(text.slice(start, cut).trim());
    start = cut;
  }
  parts.push(text.slice(start).trim());
  return parts.filter(p => p.length);
}

function plainChars(text: string): number {
  return Array.from(plainText(text)).length;
}

function asSeg(v: unknown): number | null {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v < 1_000_000 ? v : null;
}

// The requests that are out, of every session. The one that sent a request can be gone when its answer
// comes (keepDetached), and a job can translate the chapter that is open: what one has sent, the others
// wait for, and then take from the cache.
interface Sent {
  by: string;
  db: SqlDb;
  chapter: () => string;
  engine: string; // the provider and its model
  told: string; // what these were told apart from the text
  parts: Map<string, number>; // their names (nameOf), and the index each has in the request
}
const sentNow = new Map<string, Sent>(); // by request key
const sessions = new Set<(sent: Sent, result?: BatchResult) => void>();
// Rejects a request that is not to be sent as it is when its turn has come: another session has sent some
// of it, or that has been tried often enough.
const NOT_LIKE_THIS = new TranslationError('aborted');

// After its translations are stored, or when none will come of it.
function ended(requestKey: string, result?: BatchResult) {
  const sent = sentNow.get(requestKey);
  if (!sent) return;
  sentNow.delete(requestKey);
  for (const tell of [...sessions]) tell(sent, result);
}

let sessionCount = 0;

export function createReaderSession(input: SessionInput, deps: SessionDeps): ReaderSession {
  const now = deps.now ?? (() => Date.now());
  const key = input.key;
  // Asked each time: the only chapter of a work gets another id when the second one comes.
  const chapter = () => `${key.workId}:${idNow(key.chapterId)}:${key.target}`;
  // What this session's requests are known and cancelled by: its own, so a second session
  // of the same chapter (the reader opened on it twice) never cancels them.
  const cancelTag = `${deps.tagPrefix ?? ''}${chapter()}#${++sessionCount}`;
  // For what was asked for by hand, in requests of its own: "Not now", as the answer to the question
  // about the cost, is not about that.
  const handTag = `${cancelTag}!`;
  const kinds = input.kinds ?? KINDS;
  let glossary = input.glossary;
  const segs = new Map<number, SegInfo>();
  const order: number[] = []; // segment indexes in page order
  const partsById = new Map<number, Part>();
  let nextPartId = 1;
  let queue: Part[] = []; // parts waiting to be sent
  let inFlight = 0;
  let disposed = false;
  let stopped = false;
  const asked = new Set<number>(); // paragraphs that go although the chapter is stopped
  let halt: TranslationError | null = null;
  let view = { first: 0, last: 0 };
  let force = new Set<number>(); // segments to translate even if cached
  // Bumped by stop/retranslate so stale results are dropped, by tag.
  const generation = { [cancelTag]: 0, [handTag]: 0 };
  let listGen = 0; // bumped by each segment list, so an older list waiting on the cache stops
  let approved = false; // the current list or chapter retranslation was approved
  let awaiting: PendingWork | null = null; // waiting for approve()
  // Parts that other sessions' requests were out for and that were not looked at since, with what came if
  // it was made as here. The cache has it too, but neither one part of a paragraph nor on a full phone.
  // Some can come before the page's list.
  const arrived = new Map<string, string | undefined>();
  let looking = false;
  let held = new Set<number>(); // paragraphs whose status line says so while they wait for another session

  const maxInFlight = Math.max(1, Math.min(8, Math.floor(deps.limits.concurrency) || 1) * 2);

  const goes = (p: Part) => !stopped || asked.has(p.seg);
  const alone = (seg: number) => asked.has(seg) && segs.get(seg)?.byHand === true;
  // To be translated anew, whatever there is.
  const anew = (seg: number) => force.has(seg) && !segs.get(seg)!.outdated;
  const askedLeft = () => [...asked].some(seg => segs.get(seg)?.state === 'pending');

  function progress(): SessionProgress {
    let total = 0;
    let done = 0;
    let failed = 0;
    let declined = 0;
    let stale = 0;
    for (const s of segs.values()) {
      if (s.state === 'skipped') continue;
      total += 1;
      if (s.state === 'done') {
        done += 1;
        if (staleness(s)) stale += 1;
      }
      else if (s.state === 'failed') failed += 1;
      else if (s.state === 'declined') declined += 1;
    }
    return {
      total,
      done,
      failed,
      declined,
      running: !halt && !awaiting && (stopped ? askedLeft() : queue.length > 0 || inFlight > 0),
      error: halt,
      stopped,
      approval: awaiting ? { ...awaiting } : null,
      stale,
    };
  }

  // The glossary key for a paragraph under the current glossary. Without a glossary
  // (none loaded, or it failed to load), or with an engine that takes no terms,
  // nothing is glossary-stale: retranslating would not bring the terms in.
  function currentKey(source: string): string | null | undefined {
    if (!glossary || NO_GLOSSARY.has(deps.adapter.kind)) return undefined;
    return paragraphGlossaryKey(source, glossary.entries, deps.adapter.kind);
  }

  function staleness(s: Pick<SegInfo, 'source' | 'gkey' | 'promptVersion'>): 'prompt' | 'glossary' | null {
    if (s.promptVersion !== PROMPT_VERSION) return 'prompt';
    const current = currentKey(s.source);
    return current !== undefined && current !== s.gkey ? 'glossary' : null;
  }

  // Glossary-stale paragraphs get a chip; a prompt change only counts (it touches every
  // paragraph, so the menu offers it for the chapter).
  function sendStale(list: SegInfo[], clearOthers: boolean) {
    const items: { seg: number; state: WireState }[] = [];
    for (const s of list) {
      if (s.state !== 'done') continue;
      if (staleness(s) === 'glossary') items.push({ seg: s.seg, state: 'stale' });
      else if (clearOthers) items.push({ seg: s.seg, state: 'none' });
    }
    if (items.length) send({ cmd: 'state', items });
  }

  function report() {
    if (disposed) return;
    const { running } = progress();
    const queued = new Set(queue.map(p => p.seg));
    const waiting = new Set(running ? queue.filter(p => goes(p) && sentElsewhere(p)).map(p => p.seg) : []);
    setStates([...waiting].filter(seg => !held.has(seg)), 'waiting');
    setStates([...held].filter(seg => !waiting.has(seg) && queued.has(seg)), 'none');
    held = waiting;
    deps.onProgress(progress());
  }

  // deps.credit by provider id, asked once per provider.
  const creditBy = new Map<string, boolean>();
  function needsCredit(providerId: string): boolean {
    let c = creditBy.get(providerId);
    if (c === undefined) {
      try {
        c = deps.credit!(providerId) === true;
      } catch {
        c = false;
      }
      creditBy.set(providerId, c);
    }
    return c;
  }

  // An apply command for `items`, after their segments' `by` was set: with deps.credit,
  // it says whether any translation the page then shows needs the credit line.
  function applyCommand(items: { seg: number; text: string }[]): BridgeCommand {
    if (!deps.credit) return { cmd: 'apply', items };
    let credit = false;
    for (const s of segs.values()) {
      if (s.by != null && needsCredit(s.by)) {
        credit = true;
        break;
      }
    }
    return { cmd: 'apply', items, credit };
  }

  function send(command: BridgeCommand) {
    if (disposed) return;
    if (command.items.length <= APPLY_CHUNK) {
      deps.send(command);
      return;
    }
    for (let i = 0; i < command.items.length; i += APPLY_CHUNK) {
      deps.send({ ...command, items: command.items.slice(i, i + APPLY_CHUNK) } as BridgeCommand);
    }
  }

  // 'failed' and 'declined' change the segment's state; 'waiting' and 'none' only
  // change what the page shows, and not for a paragraph that has failed: another part
  // of it may still be on its way.
  function setStates(list: number[], state: WireState) {
    const items: { seg: number; state: WireState }[] = [];
    for (const seg of list) {
      const s = segs.get(seg);
      if (!s) continue;
      if (state === 'failed' || state === 'declined') s.state = state;
      else if (s.state === 'failed' || s.state === 'declined') continue;
      items.push({ seg, state });
    }
    if (items.length) send({ cmd: 'state', items });
  }

  // True while a part still belongs to the current segment list (a re-init replaces
  // every part, so late results of old requests are recognised and dropped).
  function live(p: Part): boolean {
    return segs.get(p.seg)?.parts.includes(p) === true;
  }

  // The parts of a batch that nothing else has been done about since.
  const leftOf = (batch: Part[]) => batch.filter(p => live(p) && p.batch === batch);

  // Parts that were in flight go back to the queue, without a status line.
  function backToPending(parts: Part[]) {
    queue.push(...parts.filter(p => segs.get(p.seg)!.state === 'pending' && !queue.includes(p)));
    setStates([...new Set(parts.map(p => p.seg))], 'none');
  }

  function cancel(tags: string[], options?: CancelOptions) {
    for (const tag of tags) {
      generation[tag] += 1;
      deps.scheduler.cancelChapter(tag, options);
    }
  }

  function enqueue(s: SegInfo) {
    s.byHand = false;
    s.outdated = false;
    s.translation = force.has(s.seg) ? s.translation : null;
    s.partTexts = s.parts.map(() => null);
    s.state = 'pending';
    for (const p of s.parts) {
      p.attempt = 0;
      p.tries = 0;
      p.batch = null;
      queue.push(p);
    }
  }

  function distance(seg: number): number {
    if (seg >= view.first && seg <= view.last) return 0;
    // Text ahead of the reader matters more than text behind.
    return seg > view.last ? seg - view.last : (view.first - seg) * 2 + 1;
  }

  function previousContext(firstSeg: number) {
    const out: { source: string; translation: string }[] = [];
    const at = order.indexOf(firstSeg);
    for (let i = at - 1; i >= 0 && out.length < 2; i--) {
      const s = segs.get(order[i]);
      if (s?.translation && s.kind === 'body') out.unshift({ source: s.source, translation: s.translation });
    }
    return out;
  }

  const hashOf = (p: Part) => segs.get(p.seg)!.hash;
  const nameOf = (p: Part) => `${hashOf(p)}/${segs.get(p.seg)!.parts.indexOf(p)}`;
  const engine = `${deps.providerId}\n${deps.adapter.model}`;
  const told = () => JSON.stringify([input.instructions, glossary?.rev]);

  const isOthers = (sent: Sent) => sent.by !== cancelTag && sent.db === deps.db && sent.chapter() === chapter();

  // Whether another session's request has brought this part's paragraph, or is out for it. What the
  // reader asks for by hand is sent all the same, and so is what another engine has: that can be the slow
  // one that the reader has just replaced.
  function sentElsewhere(p: Part): boolean {
    if (anew(p.seg) || segs.get(p.seg)!.byHand) return false;
    if (arrived.has(nameOf(p))) return true;
    return [...sentNow.values()].some(
      sent =>
        isOthers(sent) &&
        sent.engine === engine &&
        sent.parts.has(nameOf(p)) &&
        (!force.has(p.seg) || sent.told === told()),
    );
  }

  function onEnded(sent: Sent, result?: BatchResult) {
    if (!isOthers(sent)) return;
    const same = sent.engine === engine && sent.told === told();
    for (const [name, index] of sent.parts) arrived.set(name, same ? result?.translations.get(index) : undefined);
    if (queue.some(p => sent.parts.has(nameOf(p)))) pump();
  }
  sessions.add(onEnded);

  async function takeArrived() {
    looking = true;
    // The others are in batches that wait for their turn, and are looked at then.
    const texts = new Map<Part, string>();
    for (const p of queue) {
      const text = arrived.get(nameOf(p));
      if (text) texts.set(p, text);
      arrived.delete(nameOf(p));
    }
    const list = listGen;
    const used = glossary;
    const cached = await lookupChapter(deps.db, key).catch(() => new Map<string, CachedSegment>());
    looking = false;
    if (disposed) return;
    if (list === listGen) {
      const queued = new Set(queue.map(p => p.seg));
      const fits = (s: SegInfo) => {
        const hit = cached.get(s.hash);
        return !!hit && !staleness({ source: s.source, gkey: hit.glossaryRev ?? null, promptVersion: hit.promptVersion });
      };
      showCached(
        [...queued].filter(seg => !anew(seg)).map(seg => segs.get(seg)!).filter(s => !s.outdated || fits(s)),
        cached,
      );
      queue = queue.filter(p => segs.get(p.seg)!.state === 'pending');
      const finished = [...texts].filter(([p]) => queue.includes(p) && !anew(p.seg) && fill(p, texts.get(p)!));
      queue = queue.filter(p => !texts.has(p) || anew(p.seg));
      if (!queue.some(p => goes(p) && !alone(p.seg))) awaiting = null;
      await finish(finished.map(([p]) => segs.get(p.seg)!), used, deps.adapter.model);
      report();
    }
    pump();
  }

  // Puts the translation of a part in its place. True if it was the last one of its paragraph.
  function fill(p: Part, text: string): boolean {
    const s = segs.get(p.seg)!;
    s.partTexts[s.parts.indexOf(p)] = text;
    if (!s.partTexts.every(t => t != null)) return false;
    // Parts are Chinese sentences: joined without a separator.
    s.translation = s.partTexts.join('');
    s.state = 'done';
    return true;
  }

  function pump() {
    if (disposed || halt || looking || (stopped && !askedLeft())) return;
    if (queue.some(p => goes(p) && arrived.has(nameOf(p)))) {
      takeArrived();
      return;
    }
    const holds = deps.hold?.() === true;
    const free = (p: Part) => !holds && goes(p) && (!awaiting || alone(p.seg));
    if (awaiting && !queue.some(free)) return;
    const given = new Set(queue.filter(p => free(p) && p.tries >= MAX_TRIES).map(p => p.seg));
    if (given.size) {
      queue = queue.filter(p => !given.has(p.seg));
      setStates([...given], 'failed');
    }
    while (inFlight < maxInFlight) {
      const ready = queue.filter(p => free(p) && !sentElsewhere(p));
      if (!ready.length) break;
      ready.sort((a, b) => distance(a.seg) - distance(b.seg) || a.seg - b.seg || a.id - b.id);
      // Retried parts travel only with parts of the same round, in smaller batches.
      const round = ready[0].attempt;
      const pool = ready.filter(p => p.attempt === round && alone(p.seg) === alone(ready[0].seg));
      const batchSegments =
        round >= 3 ? 1 : Math.max(1, Math.floor(deps.limits.batchSegments / 2 ** round));
      const asSegments: Segment[] = pool.map(p => ({ index: p.id, text: p.text, hash: '' }));
      const [first] = makeBatches(asSegments, { batchSegments, batchChars: deps.limits.batchChars });
      const batch = first.map(s => partsById.get(s.index)!);
      const ids = new Set(batch.map(p => p.id));
      queue = queue.filter(p => !ids.has(p.id));
      sendBatch(batch);
    }
    report();
  }

  function sendBatch(batch: Part[]) {
    inFlight += 1;
    for (const p of batch) p.batch = batch;
    const tag = alone(batch[0].seg) ? handTag : cancelTag;
    const gen = generation[tag];
    const current = () => gen === generation[tag];
    const segments: Segment[] = batch.map(p => ({ index: p.id, text: p.text, hash: segs.get(p.seg)!.hash }));
    const sourceChars = segments.reduce((n, s) => n + plainChars(s.text), 0);
    setStates([...new Set(batch.map(p => p.seg))], 'waiting');
    const priority = (deps.priorityBase ?? 0) + Math.min(...batch.map(p => distance(p.seg)));
    // The glossary the batch is sent with, recorded with its translations.
    let used = glossary;
    // What the batch's segments were when sent, for a result that comes back after this
    // session let go of it (see keepDetached).
    const sentAt = now();
    const deletionsAtSend = deletionCount();
    const sent = [...new Set(batch.map(p => p.seg))].map(seg => {
      const s = segs.get(seg)!;
      return { seg, hash: s.hash, source: s.source, partIds: s.parts.map(q => q.id), forced: force.has(seg) };
    });
    const keep = (result: BatchResult) => keepSent(sent, sentAt, deletionsAtSend, result, used);
    const requestKey = `${cancelTag}:${batch.map(p => `${hashOf(p)}/${p.id}`).join(',')}`;
    const parts = new Map(batch.map(p => [nameOf(p), p.id]));
    deps.scheduler
      .submit({
        key: requestKey,
        chapterId: tag,
        priority,
        sourceChars,
        run: async signal => {
          if (deps.hold?.() || batch.some(p => live(p) && (sentElsewhere(p) || p.tries >= MAX_TRIES))) throw NOT_LIKE_THIS;
          used = glossary;
          sentNow.set(requestKey, { by: cancelTag, db: deps.db, chapter, engine, told: told(), parts });
          const cameToNothing = (counts: boolean) => {
            if (counts) for (const p of batch) p.tries += 1;
            ended(requestKey);
          };
          // An engine may not hear that it was stopped, or that its time is up.
          signal.addEventListener('abort', () => cameToNothing(true));
          try {
            return await deps.adapter.translateBatch({
              segments,
              target: key.target,
              work: input.work,
              terms: used ? findTerms(segments.map(s => plainText(s.text)).join('\n'), used.entries) : [],
              previous: previousContext(batch[0].seg),
              instructions: input.instructions,
              signal,
            });
          } catch (e) {
            // Else the next attempt can be out already.
            if (!signal.aborted) cameToNothing(isRetried(e));
            throw e;
          }
        },
        onDetachedResult: result => {
          keepDetached(sourceChars, result, keep)
            .catch(() => undefined)
            .finally(() => ended(requestKey, result));
        },
      })
      .then(
        result => onResult(current, batch, sourceChars, result, used, keep).finally(() => ended(requestKey, result)),
        error => (error === NOT_LIKE_THIS ? backToPending(leftOf(batch)) : onError(current, batch, error)),
      )
      .finally(() => {
        inFlight -= 1;
        pump();
      });
  }

  async function onResult(
    current: () => boolean,
    batch: Part[],
    sourceChars: number,
    result: BatchResult,
    used: SessionInput['glossary'],
    keep: (result: BatchResult) => Promise<void>,
  ) {
    try {
      await recordUsage(deps.db, {
        providerId: deps.providerId,
        model: result.model || deps.adapter.model,
        workId: key.workId,
        chapterId: key.chapterId,
        sourceChars,
        usage: result.usage,
        now: now(),
      });
    } catch {
      // Usage is a record, not a reason to drop translations that were paid for.
    }
    if (disposed) {
      await keep(result);
      return;
    }
    const finished: SegInfo[] = [];
    const missing: Part[] = [];
    for (const p of batch) {
      if (!live(p)) continue;
      const s = segs.get(p.seg)!;
      if (s.state === 'done' && !force.has(s.seg)) continue;
      const text = result.translations.get(p.id);
      if (text) {
        if (fill(p, text)) {
          finished.push(s);
          queue = queue.filter(q => q.seg !== s.seg);
        }
      } else if (p.batch === batch) {
        missing.push(p);
      }
    }
    await finish(finished, used, result.model || deps.adapter.model);
    if (missing.length) {
      if (current()) {
        requeueMissing(missing, result.finish === 'refused' || result.finish === 'filtered');
      } else {
        backToPending(missing);
      }
    }
    report();
  }

  // Stores and shows paragraphs whose last part has come.
  async function finish(finished: SegInfo[], used: SessionInput['glossary'], model: string) {
    if (finished.length) {
      try {
        await writeTranslations(
          deps.db,
          key,
          finished.map(s => {
            s.gkey = used ? paragraphGlossaryKey(s.source, used.entries, deps.adapter.kind) : null;
            s.promptVersion = PROMPT_VERSION;
            return { segIndex: s.seg, hash: s.hash, translation: s.translation!, glossaryRev: s.gkey };
          }),
          {
            providerId: deps.providerId,
            model,
            promptVersion: PROMPT_VERSION,
            now: now(),
            keepExisting: deps.keepExisting,
          },
        );
      } catch {
        // Shown anyway; it is simply not cached.
      }
      if (used?.entries.length && deps.onTermCheck) {
        try {
          const counts = checkTerms(
            finished.map(s => ({ source: s.source, translation: s.translation! })),
            used.entries,
            key.target,
          );
          if (counts.size) deps.onTermCheck(counts);
        } catch {
          // A count, never a reason to hold back finished paragraphs.
        }
      }
      for (const s of finished) {
        force.delete(s.seg);
        s.by = deps.providerId;
      }
      send(applyCommand(finished.map(s => ({ seg: s.seg, text: s.translation! }))));
      // The glossary may have changed while the batch was out.
      sendStale(finished, false);
    }
  }

  // A batch that was already sent when the session left the chapter or got a new
  // segment list still finishes (cancelChapter with finishSent). It was paid for, so its
  // usage is recorded and its whole segments are cached by hash for the next opening.
  // A translation stored since is kept; a forced retranslation replaces only one stored
  // before the batch was sent. Rows are dated by when the batch was sent, so of two such
  // batches the later one wins. Nothing is stored if the reader deleted translations
  // after it was sent.
  async function keepDetached(
    sourceChars: number,
    result: BatchResult,
    keep: (result: BatchResult) => Promise<void>,
  ) {
    try {
      await recordUsage(deps.db, {
        providerId: deps.providerId,
        model: result.model || deps.adapter.model,
        workId: key.workId,
        chapterId: key.chapterId,
        sourceChars,
        usage: result.usage,
        now: now(),
      });
    } catch {
      // A record only.
    }
    await keep(result);
  }

  async function keepSent(
    sent: { seg: number; hash: string; source: string; partIds: number[]; forced: boolean }[],
    sentAt: number,
    deletionsAtSend: number,
    result: BatchResult,
    used: SessionInput['glossary'],
  ) {
    const model = result.model || deps.adapter.model;
    const rows = { keep: [] as TranslationRow[], replace: [] as TranslationRow[] };
    for (const s of sent) {
      const texts = s.partIds.map(id => result.translations.get(id));
      if (!texts.every(t => typeof t === 'string' && t.trim())) continue;
      const row = {
        segIndex: s.seg,
        hash: s.hash,
        translation: texts.join(''),
        glossaryRev: used ? paragraphGlossaryKey(s.source, used.entries, deps.adapter.kind) : null,
      };
      (s.forced ? rows.replace : rows.keep).push(row);
    }
    if (deletionCount() !== deletionsAtSend) return;
    const meta = { providerId: deps.providerId, model, promptVersion: PROMPT_VERSION, now: sentAt };
    try {
      await writeTranslations(deps.db, key, rows.keep, { ...meta, keepExisting: true });
      if (deletionCount() !== deletionsAtSend) return;
      await writeTranslations(deps.db, key, rows.replace, { ...meta, replaceOlderThan: sentAt });
    } catch {
      // Not cached: the next opening sends these again.
    }
  }

  function requeueMissing(missing: Part[], declined: boolean) {
    const failedSegs: number[] = [];
    for (const p of missing) {
      p.attempt += 1;
      // A refusal of a single segment is final: the provider declined that text.
      if (p.attempt >= MAX_ATTEMPTS || (declined && missing.length === 1)) failedSegs.push(p.seg);
      else if (!queue.includes(p)) queue.push(p);
    }
    if (failedSegs.length) {
      const unique = [...new Set(failedSegs)];
      queue = queue.filter(p => !unique.includes(p.seg));
      setStates(unique, declined ? 'declined' : 'failed');
    }
    const retried = [...new Set(missing.filter(p => queue.includes(p)).map(p => p.seg))];
    if (retried.length) setStates(retried, 'none');
  }

  function onError(current: () => boolean, batch: Part[], error: unknown) {
    if (disposed) return;
    const e = error instanceof TranslationError ? error : new TranslationError('bad_output');
    const left = leftOf(batch);
    if (!current()) {
      // Stopped, superseded or cancelled by this session: back to pending, without a
      // status line.
      backToPending(left);
    } else if (e.kind === 'aborted') {
      // Aborted by something other than this session, whose own stop, cancel and new
      // list bump the generation first: a disposed scheduler, or an engine that gave up
      // by itself. Sending again may be refused at once, every time, so the paragraphs
      // fail instead of going back to the queue; the reader can retry them.
      const failed = [...new Set(left.map(p => p.seg))];
      queue = queue.filter(p => !failed.includes(p.seg));
      setStates(failed, 'failed');
    } else if (HALTING.has(e.kind)) {
      halt = e;
      backToPending(left);
    } else if (DECLINING.has(e.kind)) {
      requeueMissing(left, true);
    } else if (e.kind === 'context_length' || e.kind === 'bad_output') {
      requeueMissing(left, false);
    } else {
      // Network trouble or timeouts after the scheduler's own retries: the reader can
      // retry each paragraph from its chip.
      setStates([...new Set(left.map(p => p.seg))], 'failed');
    }
    report();
  }

  // Sends the queue. Work not yet approved is first offered to deps.approve; if it
  // says no (or throws), nothing is sent until approve().
  function proceed() {
    awaiting = null;
    const going = queue.filter(goes);
    // Stopped before the list came: nothing is sent, but resume must be offered.
    if (stopped && !going.length) {
      report();
      return;
    }
    // In a stopped chapter the answer is for what is asked for now, not for the rest.
    const asking = going.filter(p => !alone(p.seg));
    if (deps.approve && (stopped || !approved) && !disposed && !halt && asking.length) {
      const pending: PendingWork = { chars: 0, segments: asking.length };
      for (const p of asking) pending.chars += plainChars(p.text);
      let ok = false;
      try {
        ok = deps.approve({ ...pending }) === true;
      } catch {
        ok = false;
      }
      if (!ok) {
        awaiting = pending;
        report();
        // Of it another session can have finished some, or all; and what was asked for by hand goes.
        pump();
        return;
      }
      if (!stopped) approved = true;
    }
    pump();
  }

  function showCached(list: SegInfo[], cached: Map<string, CachedSegment>) {
    const hits = list.filter(s => cached.has(s.hash));
    for (const s of hits) {
      const hit = cached.get(s.hash)!;
      s.translation = hit.translation;
      s.state = 'done';
      s.gkey = hit.glossaryRev ?? null;
      s.promptVersion = hit.promptVersion;
      s.by = hit.providerId;
      force.delete(s.seg);
    }
    if (hits.length) {
      send(applyCommand(hits.map(s => ({ seg: s.seg, text: s.translation! }))));
      sendStale(hits, false);
    }
  }

  async function onSegments(raw: unknown) {
    if (disposed || segmentListProblem(raw) || !Array.isArray(raw)) return;
    // A later list replaces this one, even while this one waits for the cache.
    const list = ++listGen;
    approved = false;
    awaiting = null;
    cancel([cancelTag, handTag], { finishSent: true });
    segs.clear();
    order.length = 0;
    partsById.clear();
    queue = [];
    for (const item of raw) {
      const seg = asSeg((item as any)?.seg);
      const text = (item as any)?.text;
      const kind = (item as any)?.kind;
      if (seg == null || segs.has(seg) || typeof text !== 'string' || !text.trim()) continue;
      if (text.length > MAX_SEGMENT_CHARS || !KINDS.has(kind)) continue;
      const parts = splitLongText(text).map(t => {
        const p: Part = { id: nextPartId++, seg, text: t, attempt: 0, tries: 0, batch: null };
        partsById.set(p.id, p);
        return p;
      });
      segs.set(seg, {
        seg,
        kind,
        source: text,
        hash: segmentHash(text),
        parts,
        partTexts: parts.map(() => null),
        translation: null,
        state: kinds.has(kind) ? 'pending' : 'skipped',
        byHand: false,
        outdated: false,
        gkey: null,
        promptVersion: PROMPT_VERSION,
        by: null,
      });
      order.push(seg);
    }
    order.sort((a, b) => a - b);
    held.clear();
    asked.clear();
    let cached = new Map<string, CachedSegment>();
    try {
      cached = await lookupChapter(deps.db, key);
    } catch {
      // No cache: everything is translated again.
    }
    if (disposed || list !== listGen) return;
    const wanted = order.map(seg => segs.get(seg)!).filter(s => s.state !== 'skipped');
    showCached(wanted.filter(s => !force.has(s.seg)), cached);
    for (const s of wanted) if (s.state !== 'done') enqueue(s);
    proceed();
  }

  function requeueSegment(seg: number, forced: boolean) {
    const s = segs.get(seg);
    if (!s || s.state === 'skipped') return;
    if (s.state === 'pending') return; // queued or in flight already
    if (forced) force.add(seg);
    asked.add(seg);
    enqueue(s);
    s.byHand = true;
    pump();
  }

  return {
    onSegments,
    onVisible(first, last) {
      const f = asSeg(first);
      const l = asSeg(last);
      if (f == null || l == null) return;
      view = { first: Math.min(f, l), last: Math.max(f, l) };
    },
    retry(seg) {
      const n = asSeg(seg);
      const s = n == null ? null : segs.get(n);
      if (s && (s.state === 'failed' || s.state === 'declined')) requeueSegment(n!, false);
    },
    // Not by hand, as retry(): what a job has out for them meanwhile is waited for, and as they can be
    // the whole chapter, the reader is asked about the cost again.
    retryFailed() {
      const failed = [...segs.values()].filter(s => s.state === 'failed');
      if (!failed.length) return;
      for (const s of failed) {
        const { outdated } = s;
        enqueue(s);
        s.outdated = outdated; // what another reader has out for it is waited for, as it was before
      }
      setStates(failed.map(s => s.seg), 'none');
      approved = false;
      proceed();
    },
    retranslate(seg) {
      const n = asSeg(seg);
      if (n != null && segs.get(n)?.state === 'done') requeueSegment(n, true);
    },
    retranslateChapter() {
      cancel([cancelTag, handTag]);
      queue = [];
      for (const seg of order) {
        const s = segs.get(seg)!;
        if (s.state === 'skipped') continue;
        force.add(seg);
        enqueue(s);
      }
      // What was on its way is not: the reader may say no.
      setStates(order, 'none');
      stopped = false;
      approved = false;
      proceed();
    },
    stop() {
      if (stopped && !asked.size) return;
      stopped = true;
      // As the answer to the question about the cost it is not about what was asked for by hand, unless
      // that has met an error.
      const stay = awaiting && !halt ? [...asked].filter(seg => alone(seg) && segs.get(seg)!.state === 'pending') : [];
      asked.clear();
      for (const seg of stay) asked.add(seg);
      halt = null;
      if (awaiting) approved = false; // what it was about is in the queue with the rest
      awaiting = null;
      cancel(stay.length ? [cancelTag] : [cancelTag, handTag]);
      report();
    },
    resume() {
      // After an error goes on what was going on: in a stopped chapter only what was asked for since, if
      // anything of that is left.
      if (!halt) stopped = false;
      if (awaiting) approved = false;
      halt = null;
      for (const p of partsById.values()) p.tries = 0;
      deps.scheduler.resume();
      proceed();
    },
    approve() {
      if (disposed || !awaiting) return;
      awaiting = null;
      if (!stopped) approved = true;
      if (halt) report();
      else pump();
    },
    // `approve` can have more than one reason to say no: once the first is settled, it is asked for the next.
    ask() {
      if (disposed || halt) return;
      if (awaiting) proceed();
      else if (queue.length) pump();
    },
    dispose() {
      if (disposed) return;
      cancel([cancelTag, handTag], { finishSent: true });
      disposed = true;
      sessions.delete(onEnded);
    },
    setGlossary(next) {
      // What came was made with the old one; the cache says of each paragraph whether that matters.
      if (next?.rev !== glossary?.rev) for (const name of arrived.keys()) arrived.set(name, undefined);
      glossary = next;
      sendStale([...segs.values()], true);
      report();
    },
    retranslateStale() {
      let any = false;
      for (const seg of order) {
        const s = segs.get(seg)!;
        if (s.state !== 'done' || !staleness(s)) continue;
        force.add(seg);
        asked.add(seg);
        enqueue(s);
        s.outdated = true;
        any = true;
      }
      if (!any) return;
      // Nothing is asked while an error stands, so the question is still due whatever comes next.
      if (!stopped || halt) approved = false;
      proceed();
    },
    texts(seg) {
      const n = asSeg(seg);
      const s = n == null ? null : segs.get(n);
      if (!s) return null;
      return { source: plainText(s.source), translation: s.translation ? plainText(s.translation) : '' };
    },
    progress,
  };
}
