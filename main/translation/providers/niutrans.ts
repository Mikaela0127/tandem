// NiuTrans (小牛翻译) text translation adapter (translation design, sections 4.4, 5.4
// and 6.3).
//
// API (niutrans.com/documents/contents/trans_text, read 2026-12-20):
//   POST https://api.niutrans.com/NiuTransServer/translation
//   Content-Type: application/json (or x-www-form-urlencoded)
//   {from, to, apikey, src_text}
//   -> {from, to, tgt_text} on success
//   -> {error_code, error_msg, from, to, src_text} on failure
// The key is a body parameter, never a header or a query value, so it stays out of
// URLs. The API is plain text, not HTML: several texts are sent in one request as
// lines separated by '\n', and each line comes back translated on its own line
// (the documentation's FAQ on translating several texts in one request). A segment's
// own line breaks therefore become separate lines, and the result is mapped back by
// line count; nothing is ever assigned to a segment unless the counts agree.

import { testBatchRequest } from '../prompt';
import { joinUrl, matchSignal, pickErrorCode, redact, requestSecrets, resolveBaseUrl } from './http';
import {
  collectMtTranslations,
  mtHeaders,
  mtPost,
  mtTargetCode,
  readMtKey,
  segmentPlainText,
} from './mtText';
import {
  AdapterDeps,
  BatchRequest,
  BatchResult,
  ErrorSignal,
  Preset,
  ProviderConfig,
  Segment,
  TargetLang,
  TestResult,
  TranslationAdapter,
  TranslationError,
} from './types';

const TRANSLATE_PATH = '/NiuTransServer/translation';
const SOURCE_LANG = 'en';

const DEFAULT_TARGET_CODES: Record<TargetLang, string> = {
  'zh-Hans': 'zh',
  'zh-Hant': 'cht',
};

// NiuTrans's documented error codes (trans_text page, "错误码"), used after the
// preset's own signals. They arrive in the JSON body as `error_code`; the HTTP status
// of an error reply is not documented, so none of these names a status.
//   10000 input empty; 10001 too many requests (QPS); 10003 request too long;
//   10005 source not UTF-8; 13001 not enough character credit or no access;
//   13002 "apikey" must not be empty; 13003 content filtering; 13005 source and
//   target language the same; 13007 language not supported; 13008 request timed out;
//   14001-14004 sentence split, tokenisation, post-processing, alignment failures;
//   000000 bad request parameters; 000001 Content-Type multipart/form-data refused.
export const NIUTRANS_DEFAULT_SIGNALS: ErrorSignal[] = [
  { kind: 'bad_request', code: '10000' },
  { kind: 'rate_limit', code: '10001' },
  { kind: 'bad_request', code: '10003' },
  { kind: 'bad_request', code: '10005' },
  { kind: 'quota', code: '13001' },
  { kind: 'auth', code: '13002' },
  { kind: 'content_filter', code: '13003' },
  { kind: 'bad_request', code: '13005' },
  { kind: 'bad_request', code: '13007' },
  { kind: 'timeout', code: '13008' },
  { kind: 'overloaded', code: '14001' },
  { kind: 'overloaded', code: '14002' },
  { kind: 'overloaded', code: '14003' },
  { kind: 'overloaded', code: '14004' },
  { kind: 'bad_request', code: '000000' },
  { kind: 'bad_request', code: '000001' },
];

// The translate endpoint: the base URL as checked by resolveBaseUrl, with the
// documented path unless the (overridden) base already ends with it.
function niutransEndpoint(base: string): string {
  return base.toLowerCase().endsWith(TRANSLATE_PATH.toLowerCase()) ? base : joinUrl(base, TRANSLATE_PATH);
}

// The non-empty lines of a segment as plain text (markers stripped, entities
// decoded). Empty lines are not sent; they are put back from the source layout.
interface SegmentLines {
  segment: Segment;
  lines: string[]; // plain text, one per non-empty source line
  layout: boolean[]; // per source line: true = translated line goes here, false = empty
}

function splitSegment(segment: Segment): SegmentLines {
  const raw = segmentPlainText(segment.text).split('\n');
  const lines: string[] = [];
  const layout: boolean[] = [];
  for (const line of raw) {
    const t = line.replace(/\s+/g, ' ').trim();
    layout.push(t !== '');
    if (t) lines.push(t);
  }
  return { segment, lines, layout };
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Plain translated lines -> the HTML form collectMtTranslations reads (escaped text,
// <br> for line breaks), following the source's layout of empty lines.
function linesToHtml(layout: boolean[], translated: string[]): string {
  const out: string[] = [];
  let i = 0;
  for (const filled of layout) out.push(filled ? escapeHtml(translated[i++] ?? '') : '');
  return out.join('<br>');
}

function bodyCode(body: unknown): string | undefined {
  if (!body || typeof body !== 'object') return undefined;
  const v = (body as { error_code?: unknown }).error_code;
  return typeof v === 'string' || typeof v === 'number' ? String(v) : undefined;
}

// What the reader sees of a NiuTrans error: error_code and error_msg only. The rest of
// the body echoes the request (src_text), so it is never shown; a body without
// error_code shows nothing.
function errorText(body: unknown): string | undefined {
  const code = bodyCode(body);
  if (code === undefined) return undefined;
  const msg = (body as { error_msg?: unknown }).error_msg;
  return typeof msg === 'string' && msg ? `${code}: ${msg}` : `NiuTrans error ${code}`;
}

// The documented request limit is 5,000 ("支持请求长度：5000", error 10003 "request too
// long"); the page does not say whether it counts characters or bytes. Requests are
// capped at 4,500 UTF-8 bytes, which stays under the limit either way. makeBatches
// (batch.ts) puts a segment longer than batchChars into a batch of its own, and AO3
// has very long paragraphs, so the adapter must split, not trust the batch size.
export const NIUTRANS_MAX_REQUEST_BYTES = 4500;

function utf8Bytes(s: string): number {
  let n = 0;
  for (const ch of s) {
    const cp = ch.codePointAt(0) ?? 0;
    n += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
  }
  return n;
}

// Packs tokens (in order) into pieces of at most `cap` bytes; a token that is itself
// too long is split further by `split`.
function pack(tokens: string[], cap: number, split: (t: string) => string[]): string[] {
  const out: string[] = [];
  let cur = '';
  for (const t of tokens) {
    if (utf8Bytes(t) > cap) {
      if (cur) out.push(cur);
      cur = '';
      out.push(...split(t));
      continue;
    }
    if (cur && utf8Bytes(cur + t) > cap) {
      out.push(cur);
      cur = '';
    }
    cur += t;
  }
  if (cur) out.push(cur);
  return out;
}

function splitByCodePoints(s: string, cap: number): string[] {
  const out: string[] = [];
  let cur = '';
  for (const ch of s) {
    if (cur && utf8Bytes(cur + ch) > cap) {
      out.push(cur);
      cur = '';
    }
    cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

// One plain-text line -> pieces that each fit in a request: at sentence ends first,
// then between words, and only for a single "word" longer than the cap, anywhere.
// The translated pieces are joined back without a separator (Chinese targets).
export function splitLongLine(line: string, cap: number = NIUTRANS_MAX_REQUEST_BYTES): string[] {
  if (utf8Bytes(line) <= cap) return [line];
  const sentences = line.match(/[^.!?…]*[.!?…]+["'”’)\]]*\s*|[^.!?…]+$/g) ?? [];
  const tokens = sentences.join('') === line ? sentences : [line];
  return pack(tokens, cap, sentence => pack(sentence.match(/\S+\s*|\s+/g) ?? [sentence], cap, word => splitByCodePoints(word, cap)))
    .map(p => p.trim())
    .filter(Boolean);
}

// One line sent to NiuTrans: a piece of line `line` of part `part`.
interface Unit {
  part: number;
  line: number;
  text: string;
}

// Groups units, in order, into requests whose src_text (lines joined by '\n') stays
// within the cap.
function packRequests(units: Unit[], cap: number): Unit[][] {
  const out: Unit[][] = [];
  let cur: Unit[] = [];
  let bytes = 0;
  for (const u of units) {
    const b = utf8Bytes(u.text);
    if (cur.length && bytes + 1 + b > cap) {
      out.push(cur);
      cur = [];
      bytes = 0;
    }
    bytes += (cur.length ? 1 : 0) + b;
    cur.push(u);
  }
  if (cur.length) out.push(cur);
  return out;
}

type SendOutcome = { lines: string[] } | { filtered: string | undefined };

export function createNiuTransAdapter(
  preset: Preset,
  config: ProviderConfig,
  deps: AdapterDeps,
): TranslationAdapter {
  const model = config.model || preset.models[0]?.id || 'niutrans';
  const signals = (): ErrorSignal[] => [...(preset.errors ?? []), ...NIUTRANS_DEFAULT_SIGNALS];

  // One request. A moderation block comes back as an outcome, not an error: it is a
  // result for the reader, not a reason to stop the queue (6.2 step 5).
  async function send(url: string, to: string, srcText: string, signal: AbortSignal): Promise<SendOutcome> {
    const key = await readMtKey(deps, signal);
    const headers = mtHeaders(preset, config.extraHeaders, { 'Content-Type': 'application/json' });
    let reply: { body: unknown };
    try {
      reply = await mtPost({
        preset,
        defaultSignals: NIUTRANS_DEFAULT_SIGNALS,
        url,
        headers,
        body: JSON.stringify({ from: SOURCE_LANG, to, apikey: key, src_text: srcText }),
        signal,
        key,
        deps,
        describeError: errorText,
        extraHeaders: config.extraHeaders,
      });
    } catch (e) {
      if (e instanceof TranslationError && e.kind === 'content_filter') return { filtered: e.providerMessage };
      throw e;
    }

    const body = reply.body;
    const code = bodyCode(body);
    if (code !== undefined) {
      // An error reported in a 2xx body. The whole body is only matched against the
      // signals, never shown.
      const signalMatch = matchSignal(signals(), undefined, JSON.stringify(body), body);
      const secrets = requestSecrets(key, config.extraHeaders);
      const providerMessage = redact(errorText(body) ?? '', secrets);
      if (signalMatch?.kind === 'content_filter') return { filtered: providerMessage };
      throw new TranslationError(signalMatch?.kind ?? 'bad_request', {
        code: pickErrorCode([code], secrets),
        providerMessage,
      });
    }
    const tgt = body && typeof body === 'object' ? (body as { tgt_text?: unknown }).tgt_text : undefined;
    if (typeof tgt !== 'string') {
      throw new TranslationError('bad_output', { providerMessage: 'The reply has no tgt_text' });
    }
    return { lines: tgt.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n') };
  }

  async function translateBatch(req: BatchRequest): Promise<BatchResult> {
    const parts = req.segments.map(splitSegment).filter(p => p.lines.length > 0);
    if (!parts.length) {
      return { translations: new Map(), finish: 'complete', model, usage: { billedChars: 0 } };
    }
    const to = mtTargetCode(preset, req.target, DEFAULT_TARGET_CODES);
    const url = niutransEndpoint(resolveBaseUrl(preset, config));

    const units: Unit[] = [];
    parts.forEach((p, part) =>
      p.lines.forEach((text, line) => {
        for (const piece of splitLongLine(text)) units.push({ part, line, text: piece });
      }),
    );
    const unitsPerPart = parts.map((_p, i) => units.filter(u => u.part === i).length);

    // Translated pieces per part, per non-empty line.
    const pieces: string[][][] = parts.map(p => p.lines.map(() => []));
    const merged = new Map<number, string>(); // part -> HTML, when its lines were merged
    const failed = new Set<number>();
    let billedChars = 0;

    for (const group of packRequests(units, NIUTRANS_MAX_REQUEST_BYTES)) {
      const outcome = await send(url, to, group.map(u => u.text).join('\n'), req.signal);
      const groupParts = [...new Set(group.map(u => u.part))];
      if ('filtered' in outcome) {
        // The service names no line, so with several segments in the batch the
        // flagged one is unknown. A single segment is reported as blocked; otherwise
        // the request's segments are left out, so the caller retries them in smaller
        // batches (6.2 step 4) and only the flagged one ends up 'filtered'.
        if (parts.length === 1) {
          return { translations: new Map(), finish: 'filtered', model, reason: outcome.filtered, usage: { billedChars } };
        }
        for (const p of groupParts) failed.add(p);
        continue;
      }
      billedChars += group.reduce((n, u) => n + Array.from(u.text).length, 0);
      const { lines } = outcome;
      if (lines.length === group.length) {
        group.forEach((u, i) => pieces[u.part][u.line].push(lines[i].trim()));
      } else if (groupParts.length === 1 && unitsPerPart[groupParts[0]] === group.length) {
        // One whole segment whose lines were merged or split: keep the text, lose
        // the breaks only where the service lost them.
        merged.set(groupParts[0], lines.map(l => escapeHtml(l.trim())).filter(Boolean).join('<br>'));
      } else {
        // Lines cannot be matched to segments: leave these segments out, so the
        // caller retries them in smaller batches. Never assign by guesswork.
        for (const p of groupParts) failed.add(p);
      }
    }

    const keep = parts.map((_p, i) => i).filter(i => !failed.has(i));
    const htmlTexts = keep.map(
      i => merged.get(i) ?? linesToHtml(parts[i].layout, pieces[i].map(ps => ps.join(''))),
    );
    return {
      translations: collectMtTranslations(
        keep.map(i => parts[i].segment),
        htmlTexts,
        req.target,
        req.purpose,
      ),
      finish: 'complete',
      model,
      usage: { billedChars },
    };
  }

  async function test(target: TargetLang, signal: AbortSignal): Promise<TestResult> {
    const now = deps.now ?? Date.now;
    const started = now();
    let result: BatchResult;
    try {
      result = await translateBatch(testBatchRequest(target, signal));
    } catch (e) {
      // 13001 means "not enough character credit OR no access permission". During
      // translation it is treated as the day's credit used up ('quota'); in the setup
      // check the likelier cause is a key without the text translation service
      // switched on, so it is reported as a key/permission problem, with NiuTrans's
      // own message (which names both causes) kept.
      if (e instanceof TranslationError && e.code === '13001' && e.kind === 'quota') {
        throw new TranslationError('auth', { status: e.status, code: e.code, providerMessage: e.providerMessage });
      }
      throw e;
    }
    if (result.finish === 'filtered') {
      throw new TranslationError('content_filter', { providerMessage: result.reason });
    }
    const sample = result.translations.get(0);
    if (sample === undefined) {
      throw new TranslationError('bad_output', { providerMessage: 'The test sample came back without a usable translation' });
    }
    return { sample, ms: now() - started, usage: result.usage };
  }

  return { kind: 'niutrans', model, translateBatch, test };
}
