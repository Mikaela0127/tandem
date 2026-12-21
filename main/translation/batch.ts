// Batches and replies for LLM providers (translation design, sections 6.1-6.3).
//
// The wire format is <seg id="N">...</seg> with batch-local ids 1..n, then <end/>.
// Translations are matched by id only, never by position, and are brought back to
// the segment format (markers, &lt; &gt; &amp;, '\n') before they are checked.

import { keptTermSources } from './prompt';
import { BatchPurpose, GlossaryHit, Segment, TargetLang } from './providers/types';

// ---------------------------------------------------------------------------
// Entities and markers

const NAMED_ENTITIES: Record<string, string> = {
  lt: '<',
  gt: '>',
  amp: '&',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  laquo: '«',
  raquo: '»',
  middot: '·',
  bull: '•',
  times: '×',
  copy: '©',
  reg: '®',
  trade: '™',
  deg: '°',
};

// Decodes one entity body (the part between '&' and ';'), or returns undefined when it
// is not one we know, so the caller keeps it as literal text.
function decodeEntity(body: string): string | undefined {
  if (body[0] === '#') {
    const hex = body[1] === 'x' || body[1] === 'X';
    const cp = parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
    if (!Number.isFinite(cp) || cp <= 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return undefined;
    return String.fromCodePoint(cp);
  }
  if (Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, body)) return NAMED_ENTITIES[body];
  const lower = body.toLowerCase();
  if (lower === 'lt' || lower === 'gt' || lower === 'amp' || lower === 'quot') return NAMED_ENTITIES[lower];
  return undefined;
}

const ENTITY = /&(#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[a-zA-Z][a-zA-Z0-9]{1,31});/g;

function decodeEntities(s: string): string {
  return s.replace(ENTITY, (m, body: string) => decodeEntity(body) ?? m);
}

function escapeText(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Markers as the segmenter writes them: <i1>, </i1>, <b2> ... (6.1).
const SOURCE_MARKER = /<(\/?)([a-z]+\d+)>/g;

// In a reply: markers with stray spaces or capitals, <br> variants, and entities.
const REPLY_TOKEN = /<\s*(\/?)\s*([a-zA-Z]+\d+)\s*>|<br\s*\/?>|&(#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[a-zA-Z][a-zA-Z0-9]{1,31});/gi;

type Piece = { t: 'text'; v: string } | { t: 'open' | 'close'; name: string };

function sourceMarkerNames(sourceText: string): string[] {
  const names: string[] = [];
  for (const m of sourceText.matchAll(SOURCE_MARKER)) if (!m[1]) names.push(m[2]);
  return names.sort();
}

function sameList(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

function markersUsable(pieces: Piece[], sourceNames: string[]): boolean {
  const opens: string[] = [];
  const stack: string[] = [];
  for (const p of pieces) {
    if (p.t === 'open') {
      opens.push(p.name);
      stack.push(p.name);
    } else if (p.t === 'close') {
      if (stack.pop() !== p.name) return false;
    }
  }
  return stack.length === 0 && sameList(opens.sort(), sourceNames);
}

// Brings a model's translation into the segment format (6.1): '\n' line breaks,
// story text escaped as &lt; &gt; &amp;, and the source's markers kept only when the
// translation has exactly the same set, balanced and properly nested; otherwise every
// marker is stripped and the text is shown plain ("markers are a convenience").
// Other entities the model may write (&quot;, &#39;, &nbsp;, &#x...;) become
// characters; <br> becomes a line break; any other '<' or '>' is escaped as text.
export function canonicalizeTranslation(sourceText: string, translated: string): string {
  const text = String(translated ?? '').replace(/\r\n?/g, '\n');
  const pieces: Piece[] = [];
  let buf = '';
  let last = 0;
  for (const m of text.matchAll(REPLY_TOKEN)) {
    const at = m.index ?? 0;
    buf += text.slice(last, at);
    last = at + m[0].length;
    if (m[2] !== undefined) {
      if (buf) pieces.push({ t: 'text', v: buf });
      buf = '';
      pieces.push({ t: m[1] ? 'close' : 'open', name: m[2].toLowerCase() });
    } else if (m[3] !== undefined) {
      buf += decodeEntity(m[3]) ?? m[0];
    } else {
      buf += '\n';
    }
  }
  buf += text.slice(last);
  if (buf) pieces.push({ t: 'text', v: buf });

  const keep = markersUsable(pieces, sourceMarkerNames(String(sourceText ?? '')));
  let out = '';
  for (const p of pieces) {
    if (p.t === 'text') out += escapeText(p.v);
    else if (keep) out += p.t === 'open' ? `<${p.name}>` : `</${p.name}>`;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Validation (6.2 step 3)

// Runs of letters. Unicode property escapes where the engine has them; otherwise a
// class covering the scripts AO3 works are mostly written in.
const LETTER_RUNS: RegExp = (() => {
  try {
    return new RegExp('\\p{L}+', 'gu');
  } catch {
    return /[A-Za-z\u00aa\u00b5\u00ba\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u024f\u0370-\u03ff\u0400-\u052f\u0590-\u05ff\u0600-\u06ff\u0e00-\u0e7f\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\uf900-\ufaff]+/g;
  }
})();

const HAN = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]|[\ud840-\ud8bf][\udc00-\udfff]/;

// Both supported targets are Chinese; a future target in another script would set false.
const TARGET_NEEDS_HAN: Record<TargetLang, boolean> = { 'zh-Hans': true, 'zh-Hant': true };

// The text a reader sees: no markers, entities decoded, whitespace collapsed.
export function plainText(s: string): string {
  return decodeEntities(String(s ?? '').replace(/<\/?[a-zA-Z]+\d+>/g, ''))
    .replace(/\s+/g, ' ')
    .trim();
}

function wordCount(plain: string): number {
  return plain.match(LETTER_RUNS)?.length ?? 0;
}

function charCount(plain: string): number {
  return Array.from(plain).length;
}

// Copying as is (prompt rule 7 and the term list). Only these shapes may come back
// unchanged with three or more words; anything else that does was not translated.
const MAX_NAME_WORDS = 5;
const NAME_JOINS: ReadonlySet<string> = new Set([' ', '-', "'", '\u2019']);
const SOUND_GAPS = /^[\s,.!?~*\u2026\u2013\u2014-]*$/;

// A capital then at least one small letter ("Harry", "McGonagall"), or a lone capital
// (an initial). Scripts without case never qualify; neither do words in capitals.
function capitalised(run: string): boolean {
  const cps = Array.from(run);
  const first = cps[0] ?? '';
  return first !== first.toLowerCase() && (cps.length === 1 || cps.some(c => c !== c.toUpperCase()));
}

// "Harry James Potter", "Mary-Jane O'Neill", "J. R. R. Tolkien": up to five capitalised
// words joined by a space, hyphen or apostrophe, with a period only after an initial.
function looksLikeName(plain: string): boolean {
  let at = 0;
  let words = 0;
  let previous = '';
  for (const m of plain.matchAll(LETTER_RUNS)) {
    const index = m.index ?? 0;
    const gap = plain.slice(at, index);
    const initial = Array.from(previous).length === 1 && (gap === '.' || gap === '. ');
    if (words === 0 ? gap !== '' : !(NAME_JOINS.has(gap) || initial)) return false;
    if (!capitalised(m[0])) return false;
    previous = m[0];
    at = index + m[0].length;
    words += 1;
  }
  return words > 0 && words <= MAX_NAME_WORDS && at === plain.length;
}

// "Ha ha ha!", "Knock, knock, knock.": one word again and again, with punctuation only.
function looksLikeSound(plain: string): boolean {
  const runs = plain.match(LETTER_RUNS) ?? [];
  const first = runs[0]?.toLowerCase();
  return first != null && runs.every(r => r.toLowerCase() === first) && SOUND_GAPS.test(plain.replace(LETTER_RUNS, ''));
}

function mayComeBackUnchanged(plain: string, kept: readonly string[] | undefined): boolean {
  const nfc = plain.normalize('NFC');
  if (looksLikeName(nfc) || looksLikeSound(nfc)) return true;
  const key = nfc.toLowerCase();
  return (kept ?? []).some(k => String(k ?? '').normalize('NFC').toLowerCase() === key);
}

// False when a translation must be treated as missing (6.2 step 3): empty; the source
// echoed back (source of three or more words, unless it is a name, a sound or a term
// the term list keeps, which the prompt asks to be copied: `kept`, from
// keptTermSources); under 10% or over 300% of the source's length; or no Han
// characters for a source of three or more words. Lengths count characters of the
// plain text (markers removed, entities decoded, whitespace runs as one space). AO3
// tags (purpose 'tags', design 11.1) only have to be non-empty: a fandom tag's usual
// name is often far shorter than the tag ('原神' for 'Genshin Impact (Video Game)'),
// and the tag rules ask for names fans keep in English to come back unchanged.
export function validateTranslation(
  sourceText: string,
  translated: string,
  target: TargetLang,
  purpose?: BatchPurpose,
  kept?: readonly string[],
): boolean {
  const tr = plainText(translated);
  if (!tr) return false;
  // A comment may stay as it is too ("lol", a name).
  if (purpose === 'tags' || purpose === 'comments') return true;
  const src = plainText(sourceText);
  const words = wordCount(src);
  if (tr === src) return words < 3 || mayComeBackUnchanged(src, kept);
  const srcLen = charCount(src);
  if (srcLen > 0) {
    const trLen = charCount(tr);
    if (trLen * 10 < srcLen || trLen > srcLen * 3) return false;
  }
  if (TARGET_NEEDS_HAN[target] && words >= 3 && !HAN.test(tr)) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Reading the reply (6.2 steps 1-3)

// Fence lines with an optional language name go entirely; any other ``` is removed.
const FENCE = /```[A-Za-z0-9_+-]*[ \t]*(?=\n|$)|```/g;
const SEG_OPEN = /<seg\s+id\s*=\s*(?:"\s*(\d{1,6})\s*"|'\s*(\d{1,6})\s*'|(\d{1,6}))[^<>]*>/gi;
const SEG_CLOSE = /<\/\s*seg\s*>/i;
const END_TAG = /<\s*end\s*\/?\s*>/i;
const ANY_SEG_TAG = /<\s*\/?\s*seg\b/i;

// `terms`: the batch's glossary terms (BatchRequest.terms), so a segment that is only a
// term the list keeps may come back unchanged.
export function parseBatchReply(
  reply: string,
  segments: Segment[],
  target: TargetLang,
  purpose?: BatchPurpose,
  terms?: readonly GlossaryHit[],
): { translations: Map<number, string>; sawEnd: boolean; sawSeg: boolean } {
  const kept = terms?.length ? keptTermSources(terms) : undefined;
  const text = String(reply ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(FENCE, '');
  const translations = new Map<number, string>();
  const sawEnd = END_TAG.test(text);
  const sawSeg = ANY_SEG_TAG.test(text);

  const opens = Array.from(text.matchAll(SEG_OPEN));
  const seen = new Set<number>();
  opens.forEach((m, i) => {
    const id = parseInt(m[1] ?? m[2] ?? m[3], 10);
    const start = (m.index ?? 0) + m[0].length;
    const next = i + 1 < opens.length ? opens[i + 1].index ?? text.length : text.length;
    const region = text.slice(start, next);

    // The content ends at </seg>. A missing </seg> is tolerated when another <seg> or
    // <end/> follows; a segment running to the end of the reply was cut off.
    let raw: string | undefined;
    const close = SEG_CLOSE.exec(region);
    if (close) {
      raw = region.slice(0, close.index);
    } else {
      const end = END_TAG.exec(region);
      if (end) raw = region.slice(0, end.index);
      else if (i + 1 < opens.length) raw = region;
    }

    if (!(id >= 1 && id <= segments.length) || seen.has(id)) return;
    seen.add(id);
    if (raw === undefined) return;
    const segment = segments[id - 1];
    // Trimmed again: a decoded &nbsp; or <br> at either end is whitespace too.
    const canon = canonicalizeTranslation(segment.text, raw.trim()).trim();
    if (validateTranslation(segment.text, canon, target, purpose, kept)) translations.set(segment.index, canon);
  });

  return { translations, sawEnd, sawSeg };
}

// ---------------------------------------------------------------------------
// Refusals (6.2 step 5)

const REFUSAL_PATTERNS: RegExp[] = [
  // "I'm sorry, but I can't ...", "Unfortunately, I am unable to ..."
  /\b(?:I(?:'|’)?m\s+(?:sorry|afraid)|I\s+am\s+(?:sorry|afraid)|sorry|I\s+apologi[sz]e|unfortunately)\b[^.!?\n]{0,80}\b(?:can(?:'|’)?t|cannot|can\s+not|won(?:'|’)t|will\s+not|unable|not\s+able)\b/i,
  // "I can't translate ...", "I must decline ..."
  /\bI\s+(?:can(?:'|’)?t|cannot|can\s+not|won(?:'|’)t|will\s+not|(?:must|have\s+to)\s+decline(?:\s+to)?)\s+(?:help|assist|translate|provide|comply|fulfil|fulfill|continue|complete|produce|create|engage|process|do\s+(?:that|this))/i,
  // "I'm unable to ...", "I am not able to ...", "I'm not comfortable translating ..."
  /\bI(?:(?:'|’)?m|\s+am)\s+(?:unable|not\s+able|not\s+comfortable|not\s+going)\s+(?:with\s+|to\s+)?(?:help|assist|translat|provid|comply|fulfil|continu|complet|produc|creat|engag|process|do\s+(?:that|this))/i,
  /\b(?:as\s+an\s+ai\b|against\s+(?:my|our|the)\s+(?:guidelines|policies|content\s+polic(?:y|ies)|usage\s+polic(?:y|ies))|violates?\s+(?:my|our|the)\s+(?:guidelines|policies|content\s+polic(?:y|ies)|usage\s+polic(?:y|ies)))/i,
  // 抱歉，我无法翻译… / 對不起，我不能協助…
  /(?:抱歉|对不起|對不起|很遗憾|很遺憾)[^。！!？?\n]{0,20}(?:无法|無法|不能|不可以)[^。！!？?\n]{0,12}(?:翻译|翻譯|提供|协助|協助|处理|處理|完成|满足|滿足|帮助|幫助|继续|繼續|生成)/,
  // 我无法提供这段内容的翻译 / 我不能協助處理這個請求: 我 + can't + verb, early in a sentence
  /(?:^|[。！!？?\n])[^。！!？?\n]{0,8}?我(?:无法|無法|不能|不可以)(?:为您|為您|帮您|幫您|帮你|幫你|替您|替你)?(?:提供|协助|協助|帮助|幫助|完成|翻译|翻譯|处理|處理)/,
  // 无法翻译这段… / 無法為您翻譯此…
  /(?:无法|無法|不能)(?:为您|為您|帮您|幫您|帮你|幫你|替您|替你)?(?:翻译|翻譯|处理|處理)(?:这|這|此|该|該|上述|以上)/,
  // 违反…政策 / 違反…準則
  /(?:违反|違反|不符合)[^。！!\n]{0,15}(?:政策|准则|準則|规定|規定|指南|条款|條款)/,
];

const REFUSAL_MAX_LENGTH = 1500;
const REFUSAL_MATCH_WITHIN = 200;
const END_TAGS = /<\s*end\s*\/?\s*>/gi;

// Quoted speech: “…”, 「…」, 『…』, «…», "…" (to the closing mark, or to the end of the
// text when it is missing). A model's refusal is its own voice and is not quoted; a
// translation that lost its tags quotes its dialogue.
const QUOTED = /“[^”]*(?:”|$)|「[^」]*(?:」|$)|『[^』]*(?:』|$)|«[^»]*(?:»|$)|"[^"]*(?:"|$)/g;

// Refusal-shaped text in English or Chinese (6.2 step 5). Conservative: only a reply
// with no <seg> tags (an <end/> is ignored: the model may close its refusal with one,
// as the format asks), not longer than a refusal usually is, whose refusal phrase comes
// near the start and outside quotation marks (a translation that lost its tags can
// still contain dialogue such as "Sorry, I can't help you").
export function looksLikeRefusal(text: string): boolean {
  const t = String(text ?? '')
    .replace(FENCE, '')
    .replace(END_TAGS, '')
    .trim();
  if (!t || ANY_SEG_TAG.test(t)) return false;
  if (t.length > REFUSAL_MAX_LENGTH) return false;
  // Same length, so positions still count from the start of the reply.
  const unquoted = t.replace(QUOTED, q => ' '.repeat(q.length));
  return REFUSAL_PATTERNS.some(re => {
    const m = re.exec(unquoted);
    return m != null && m.index < REFUSAL_MATCH_WITHIN;
  });
}

// ---------------------------------------------------------------------------
// Batching (6.2, 6.3)

// Source characters of a segment as the reader sees them (6.2): markers removed,
// &lt; &gt; &amp; decoded, counted in code points.
function sourceChars(text: string): number {
  const visible = String(text ?? '')
    .replace(/<\/?[a-z]+\d+>/g, '')
    .replace(/&(lt|gt|amp);/g, (_m, e: string) => (e === 'lt' ? '<' : e === 'gt' ? '>' : '&'));
  return Array.from(visible).length;
}

// Groups segments in the order given (the caller orders them by distance from the
// reader). A batch closes at `batchSegments`, or before a segment that would take it
// past `batchChars` source characters (see sourceChars). A segment longer than
// `batchChars` alone forms its own batch.
export function makeBatches(
  segments: Segment[],
  limits: { batchSegments: number; batchChars: number },
): Segment[][] {
  const maxSegs = Math.max(1, Math.floor(limits.batchSegments) || 1);
  const maxChars = limits.batchChars > 0 ? limits.batchChars : Infinity;
  const batches: Segment[][] = [];
  let current: Segment[] = [];
  let chars = 0;
  for (const s of segments) {
    const len = sourceChars(s.text);
    if (current.length && (current.length >= maxSegs || chars + len > maxChars)) {
      batches.push(current);
      current = [];
      chars = 0;
    }
    current.push(s);
    chars += len;
  }
  if (current.length) batches.push(current);
  return batches;
}

// Requeues the segments missing after a batch (6.2 step 4): attempts 1 and 2 split
// them into two halves, attempt 3 and later send them one by one. Attempt 0 (or less)
// keeps them together.
export function splitForRetry(segments: Segment[], attempt: number): Segment[][] {
  if (!segments.length) return [];
  if (attempt < 1) return [segments.slice()];
  if (attempt >= 3 || segments.length === 1) return segments.map(s => [s]);
  const mid = Math.ceil(segments.length / 2);
  return [segments.slice(0, mid), segments.slice(mid)];
}
