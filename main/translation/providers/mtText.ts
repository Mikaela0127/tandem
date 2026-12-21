// Text conversion and shared plumbing for the machine translation adapters
// (translation design, sections 5.4 and 6.3).
//
// Segments travel to DeepL and Microsoft as HTML with only escaped text and <br>; the
// inline formatting markers (<i1>...</i1>) are dropped for machine translation in
// step 1. Replies come back as HTML and are turned into the segment format again:
// '\n' line breaks and story text written as &lt; &gt; &amp;, so the reader only ever
// inserts text (5.4, "Machine translation output is HTML").

import { validateTranslation } from '../batch';
import { locateTerms, type GlossaryEntry } from '../glossary/match';
import { toTraditional } from '../opencc';
import {
  errorFromResponse,
  errorFromThrown,
  guardedFetch,
  kindForStatus,
  mergeHeaders,
  readProviderKey,
  readText,
  requestSecrets,
  tryParseJson,
} from './http';
import {
  AdapterDeps,
  BatchPurpose,
  ErrorSignal,
  GlossaryHit,
  Preset,
  Segment,
  TargetLang,
  TranslationError,
} from './types';

// ---------------------------------------------------------------------------
// Entities

const NAMED_ENTITIES: Record<string, string> = {
  lt: '<',
  gt: '>',
  amp: '&',
  quot: '"',
  apos: "'",
  nbsp: ' ', // a plain space: the reader shows text, not layout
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

const ENTITY = /&(#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[a-zA-Z][a-zA-Z0-9]{1,31});/g;

// One entity body (between '&' and ';') as a character, or undefined when unknown so
// the caller keeps the text literally.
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

function decodeEntities(s: string): string {
  return s.replace(ENTITY, (m, body: string) => decodeEntity(body) ?? m);
}

function escapeText(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Inline formatting markers as the segmenter writes them (6.1).
const MARKER = /<\/?[a-z]+\d+>/g;

// ---------------------------------------------------------------------------
// Segment <-> HTML

// Segment text -> the HTML sent to a machine translation API: markers stripped, the
// already-escaped text kept escaped, '\n' as <br>. Anything that would not be valid
// escaped text (a stray '<' or '>', a bare '&') is escaped here too, so the request is
// always well-formed HTML (Microsoft rejects HTML that is not).
//
// With `terms` (the batch's glossary hits), names and keep entries are written as
// protected spans the engine leaves alone (section 5.4): a name as its glossary
// translation (in Traditional characters for zh-Hant), a keep entry as written.
export function segmentToMtHtml(text: string, terms?: GlossaryHit[], target?: TargetLang): string {
  const html = String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(MARKER, '')
    .replace(/&(?!(?:lt|gt|amp);)/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\n/g, '<br>');
  return terms?.length ? protectTerms(html, terms, target) : html;
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Both forms: DeepL documents translate="no", Microsoft class="notranslate".
const protectedSpan = (text: string) => `<span translate="no" class="notranslate">${escapeHtml(text)}</span>`;

function protectTerms(html: string, terms: GlossaryHit[], target?: TargetLang): string {
  const entries: GlossaryEntry[] = [];
  terms.forEach((t, i) => {
    const kind = t.kind ?? (t.target === null ? 'keep' : 'term');
    if (kind === 'term') return;
    entries.push({
      id: i + 1,
      glossaryId: 0,
      source: t.source,
      target: t.target ?? t.source,
      kind,
      caseSensitive: t.caseSensitive ?? true,
      note: null,
    });
  });
  if (!entries.length) return html;
  // Text runs only: a term never spans a line break or an entity, and never
  // matches inside one.
  return html
    .split(/(<br>|&(?:lt|gt|amp);)/)
    .map((part, i) => {
      if (i % 2 === 1 || !part) return part;
      const text = part.normalize('NFC');
      let out = '';
      let at = 0;
      for (const span of locateTerms(text, entries)) {
        const shown =
          span.entry.kind === 'keep'
            ? text.slice(span.start, span.end)
            : target === 'zh-Hant'
              ? toTraditional(span.entry.target)
              : span.entry.target;
        out += text.slice(at, span.start) + protectedSpan(shown);
        at = span.end;
      }
      return out + text.slice(at);
    })
    .join('');
}

// Removes <!-- ... --> comments; an unclosed one stays as text. Done with indexOf, not
// /<!--[\s\S]*?-->/g: with many unclosed '<!--' that regex rescans to the end of the
// string for each one, which is quadratic and freezes the JS thread on a hostile reply.
function stripComments(s: string): string {
  let out = '';
  let at = 0;
  for (;;) {
    const open = s.indexOf('<!--', at);
    if (open < 0) break;
    const close = s.indexOf('-->', open + 4);
    // No '-->' after this opener means none after any later one either.
    if (close < 0) break;
    out += s.slice(at, open);
    at = close + 3;
  }
  return out + s.slice(at);
}

// HTML from a machine translation API -> the segment format: <br> variants become
// '\n'; protected <span translate="no"> is unwrapped and every other tag dropped
// (their text kept); entities are decoded, then '&', '<' and '>' re-escaped. Literal
// line breaks in HTML are whitespace, not breaks. Space runs collapse to one, spaces
// around a line break go, and the result is trimmed.
export function mtHtmlToSegment(html: string): string {
  let s = stripComments(String(html ?? ''));
  s = s.replace(/[\r\n\t\f]+/g, ' ');
  s = s.replace(/<br\b[^<>]*>/gi, '\n');
  // Any other start, end or self-closing tag, attributes included ('</br>' too). A '<'
  // not followed directly by a tag name is text, as in HTML.
  s = s.replace(/<\/?[A-Za-z][A-Za-z0-9:_-]*(?:\s[^<>]*)?\/?>/g, '');
  s = decodeEntities(s);
  s = s.replace(/[ \u00a0]+/g, ' ').replace(/ *\n */g, '\n').trim();
  return escapeText(s);
}

// Segment-format text as plain text: markers stripped and entities decoded, '\n' kept.
// Used for DeepL's `context` and for counting billed characters.
export function segmentPlainText(text: string): string {
  return decodeEntities(String(text ?? '').replace(/\r\n?/g, '\n').replace(MARKER, ''));
}

// Plain text from a translator that takes and returns plain text (on-device) -> the
// segment format: line endings as '\n', trimmed, '&', '<' and '>' escaped.
export function plainTextToSegment(text: string): string {
  return escapeText(String(text ?? '').replace(/\r\n?/g, '\n').trim());
}

// ---------------------------------------------------------------------------
// Shared adapter plumbing

// The key, read right before a request and never kept (section 12).
export function readMtKey(deps: AdapterDeps, signal?: AbortSignal): Promise<string> {
  return readProviderKey(deps, { signal });
}

// The target language code for this API, from the preset or the adapter's defaults.
export function mtTargetCode(
  preset: Preset,
  target: TargetLang,
  defaults: Record<TargetLang, string>,
): string {
  const code = preset.targetCodes?.[target] ?? defaults[target];
  if (!code || !/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(code)) {
    throw new TranslationError('bad_request', { providerMessage: `Unsupported target language ${target}` });
  }
  return code;
}

// Request headers: the preset's and the reader's extra headers (mergeHeaders drops
// any that would carry a key), then the adapter's own, which replace an extra header
// of the same name in any letter case.
export function mtHeaders(
  preset: Preset,
  extra: Record<string, string> | undefined,
  own: Record<string, string>,
): Record<string, string> {
  const ownNames = new Set(Object.keys(own).map(k => k.toLowerCase()));
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(mergeHeaders(preset.extraHeaders, extra))) {
    if (!ownNames.has(k.toLowerCase())) out[k] = v;
  }
  return { ...out, ...own };
}

// Sends one request and returns the parsed JSON body of a 2xx reply. Errors: thrown
// by fetch -> errorFromThrown; non-2xx -> errorFromResponse, with the preset's own
// signals checked before the adapter's documented defaults; a body that is not JSON
// -> 'bad_output'.
//
// A status that neither the preset nor the defaults name is mapped by its status
// alone (kindForStatus with an empty body). The body-word heuristics in kindForStatus
// (balance and billing words -> 'payment', context words -> 'context_length') are
// meant for LLM vendors: machine translation has no context window, DeepL and
// Microsoft report used-up allowances by status or code (456, 403001), and a gateway
// error page with a "Billing" link must stay a retryable 5xx, not stop the queue.
export async function mtPost(args: {
  preset: Preset;
  defaultSignals: ErrorSignal[];
  url: string;
  headers: Record<string, string>;
  body: string;
  signal: AbortSignal;
  key: string;
  deps: AdapterDeps;
  // What the reader sees of a non-2xx error body (errorFromResponse's `describe`),
  // for an API that echoes the request text in its errors.
  describeError?: (body: unknown) => string | undefined;
  // The reader's extra headers, whose values are redacted from errors too.
  extraHeaders?: Record<string, string>;
}): Promise<{ body: unknown; headers: { get(name: string): string | null } }> {
  const { preset, defaultSignals, url, headers, body, signal, key, deps, describeError } = args;
  const secrets = requestSecrets(key, args.extraHeaders);
  let res: Response;
  try {
    res = await guardedFetch(deps.fetch)(url, { method: 'POST', headers, body, signal });
  } catch (e) {
    throw errorFromThrown(e, signal, secrets);
  }
  const text = await readText(res);
  if (signal.aborted) throw errorFromThrown(new Error('aborted'), signal, secrets);
  if (!res.ok) {
    const now = (deps.now ?? Date.now)();
    throw errorFromResponse({
      preset: {
        ...preset,
        errors: [
          ...(preset.errors ?? []),
          ...defaultSignals,
          { kind: kindForStatus(res.status, ''), status: res.status },
        ],
      },
      status: res.status,
      bodyText: text,
      headers: res.headers,
      secrets,
      now,
      describe: describeError,
    });
  }
  const parsed = tryParseJson(text);
  if (parsed === undefined) {
    throw new TranslationError('bad_output', {
      status: res.status,
      providerMessage: 'The reply could not be read',
    });
  }
  return { body: parsed, headers: res.headers };
}

// Maps translations to segments by position (these APIs keep the input order, 6.3),
// converts each to the segment format and keeps it only when it passes the 6.2 step 3
// checks. A reply with a different number of items cannot be mapped by position and
// is treated as unreadable.
export function collectMtTranslations(
  segments: Segment[],
  texts: unknown[],
  target: TargetLang,
  purpose?: BatchPurpose,
): Map<number, string> {
  if (texts.length !== segments.length) {
    throw new TranslationError('bad_output', {
      providerMessage: `Expected ${segments.length} translations, got ${texts.length}`,
    });
  }
  const out = new Map<number, string>();
  segments.forEach((segment, i) => {
    const raw = texts[i];
    if (typeof raw !== 'string') return;
    const text = mtHtmlToSegment(raw);
    if (validateTranslation(segment.text, text, target, purpose)) out.set(segment.index, text);
  });
  return out;
}
