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

// What \p{L} and \p{Script=Han} take, for a RegExp without the u flag. The script in the reader's
// page is made with these too (reader/translationScript.js), and an old web view on Android knows
// no \p. From Unicode 17: gaps of unassigned code points are closed, and the old scripts above
// U+FFFF are taken whole, with their signs.
export const LETTER = '[A-Za-z\\u00aa\\u00b5\\u00ba\\u00c0-\\u00d6\\u00d8-\\u00f6\\u00f8-\\u02c1\\u02c6-\\u02d1\\u02e0-\\u02e4\\u02ec\\u02ee\\u0370-\\u0374\\u0376-\\u037d\\u037f\\u0386\\u0388-\\u03f5\\u03f7-\\u0481\\u048a-\\u0559\\u0560-\\u0588\\u05d0-\\u05f2\\u0620-\\u064a\\u066e-\\u066f\\u0671-\\u06d3\\u06d5\\u06e5-\\u06e6\\u06ee-\\u06ef\\u06fa-\\u06fc\\u06ff\\u0710\\u0712-\\u072f\\u074d-\\u07a5\\u07b1\\u07ca-\\u07ea\\u07f4-\\u07f5\\u07fa\\u0800-\\u0815\\u081a\\u0824\\u0828\\u0840-\\u0858\\u0860-\\u0887\\u0889-\\u088f\\u08a0-\\u08c9\\u0904-\\u0939\\u093d\\u0950\\u0958-\\u0961\\u0971-\\u0980\\u0985-\\u09b9\\u09bd\\u09ce\\u09dc-\\u09e1\\u09f0-\\u09f1\\u09fc\\u0a05-\\u0a39\\u0a59-\\u0a5e\\u0a72-\\u0a74\\u0a85-\\u0ab9\\u0abd\\u0ad0-\\u0ae1\\u0af9\\u0b05-\\u0b39\\u0b3d\\u0b5c-\\u0b61\\u0b71\\u0b83-\\u0bb9\\u0bd0\\u0c05-\\u0c39\\u0c3d\\u0c58-\\u0c61\\u0c80\\u0c85-\\u0cb9\\u0cbd\\u0cdc-\\u0ce1\\u0cf1-\\u0cf2\\u0d04-\\u0d3a\\u0d3d\\u0d4e\\u0d54-\\u0d56\\u0d5f-\\u0d61\\u0d7a-\\u0d7f\\u0d85-\\u0dc6\\u0e01-\\u0e30\\u0e32-\\u0e33\\u0e40-\\u0e46\\u0e81-\\u0eb0\\u0eb2-\\u0eb3\\u0ebd-\\u0ec6\\u0edc-\\u0f00\\u0f40-\\u0f6c\\u0f88-\\u0f8c\\u1000-\\u102a\\u103f\\u1050-\\u1055\\u105a-\\u105d\\u1061\\u1065-\\u1066\\u106e-\\u1070\\u1075-\\u1081\\u108e\\u10a0-\\u10fa\\u10fc-\\u135a\\u1380-\\u138f\\u13a0-\\u13fd\\u1401-\\u166c\\u166f-\\u167f\\u1681-\\u169a\\u16a0-\\u16ea\\u16f1-\\u1711\\u171f-\\u1731\\u1740-\\u1751\\u1760-\\u1770\\u1780-\\u17b3\\u17d7\\u17dc\\u1820-\\u1884\\u1887-\\u18a8\\u18aa-\\u191e\\u1950-\\u19c9\\u1a00-\\u1a16\\u1a20-\\u1a54\\u1aa7\\u1b05-\\u1b33\\u1b45-\\u1b4c\\u1b83-\\u1ba0\\u1bae-\\u1baf\\u1bba-\\u1be5\\u1c00-\\u1c23\\u1c4d-\\u1c4f\\u1c5a-\\u1c7d\\u1c80-\\u1cbf\\u1ce9-\\u1cec\\u1cee-\\u1cf3\\u1cf5-\\u1cf6\\u1cfa-\\u1dbf\\u1e00-\\u1fbc\\u1fbe\\u1fc2-\\u1fcc\\u1fd0-\\u1fdb\\u1fe0-\\u1fec\\u1ff2-\\u1ffc\\u2071\\u207f\\u2090-\\u209c\\u2102\\u2107\\u210a-\\u2113\\u2115\\u2119-\\u211d\\u2124\\u2126\\u2128\\u212a-\\u212d\\u212f-\\u2139\\u213c-\\u213f\\u2145-\\u2149\\u214e\\u2183-\\u2184\\u2c00-\\u2ce4\\u2ceb-\\u2cee\\u2cf2-\\u2cf3\\u2d00-\\u2d6f\\u2d80-\\u2dde\\u2e2f\\u3005-\\u3006\\u3031-\\u3035\\u303b-\\u303c\\u3041-\\u3096\\u309d-\\u309f\\u30a1-\\u30fa\\u30fc-\\u318e\\u31a0-\\u31bf\\u31f0-\\u31ff\\u3400-\\u4dbf\\u4e00-\\ua48c\\ua4d0-\\ua4fd\\ua500-\\ua60c\\ua610-\\ua61f\\ua62a-\\ua66e\\ua67f-\\ua69d\\ua6a0-\\ua6e5\\ua717-\\ua71f\\ua722-\\ua788\\ua78b-\\ua801\\ua803-\\ua805\\ua807-\\ua80a\\ua80c-\\ua822\\ua840-\\ua873\\ua882-\\ua8b3\\ua8f2-\\ua8f7\\ua8fb\\ua8fd-\\ua8fe\\ua90a-\\ua925\\ua930-\\ua946\\ua960-\\ua97c\\ua984-\\ua9b2\\ua9cf\\ua9e0-\\ua9e4\\ua9e6-\\ua9ef\\ua9fa-\\uaa28\\uaa40-\\uaa42\\uaa44-\\uaa4b\\uaa60-\\uaa76\\uaa7a\\uaa7e-\\uaaaf\\uaab1\\uaab5-\\uaab6\\uaab9-\\uaabd\\uaac0\\uaac2-\\uaadd\\uaae0-\\uaaea\\uaaf2-\\uaaf4\\uab01-\\uab5a\\uab5c-\\uab69\\uab70-\\uabe2\\uac00-\\ud7fb\\uf900-\\ufb1d\\ufb1f-\\ufb28\\ufb2a-\\ufbb1\\ufbd3-\\ufd3d\\ufd50-\\ufd8f\\ufd92-\\ufdc7\\ufdf0-\\ufdfb\\ufe70-\\ufefc\\uff21-\\uff3a\\uff41-\\uff5a\\uff66-\\uffdc]|\\ud835[\\udc00-\\udfcb]|[\\ud800-\\ud833\\ud837-\\ud83b\\ud840-\\ud8bf][\\udc00-\\udfff]';
export const HAN = '[\\u2e80-\\u2fd5\\u3005\\u3007\\u3021-\\u3029\\u3038-\\u303b\\u3400-\\u4dbf\\u4e00-\\u9fff\\uf900-\\ufaff]|[\\ud840-\\ud8bf][\\udc00-\\udfff]';

const LETTER_RUNS = new RegExp(`(?:${LETTER})+`, 'g');
const HAS_HAN = new RegExp(HAN);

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
  if (TARGET_NEEDS_HAN[target] && words >= 3 && !HAS_HAN.test(tr)) return false;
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
