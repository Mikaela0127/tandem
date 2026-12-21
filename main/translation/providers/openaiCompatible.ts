// Adapter for every vendor that speaks the Chat Completions format (translation
// design, section 5.2). Vendor differences live in the preset (section 4): base URL,
// auth header, token field, system role, temperature, extra body switches that turn
// reasoning off, where cached tokens are reported, and moderation signals.
//
// The key is read with deps.getKey() right before each request and lives only in that
// request's local variables; it is passed to redact() for every message shown to the
// reader (section 12).

import { looksLikeRefusal, parseBatchReply } from '../batch';
import { buildSystemParts, buildUserMessage, hasTermBlock, testBatchRequest } from '../prompt';
import {
  errorCodes,
  errorFromResponse,
  errorFromThrown,
  guardedFetch,
  joinUrl,
  matchSignal,
  mergeHeaders,
  readProviderKey,
  readText,
  redact,
  requestSecrets,
  resolveBaseUrl,
  tryParseJson,
} from './http';
import {
  AdapterDeps,
  BatchFinish,
  BatchRequest,
  BatchResult,
  ErrorSignal,
  ModelInfo,
  Preset,
  ProviderConfig,
  TargetLang,
  TestResult,
  TranslationAdapter,
  TranslationError,
  Usage,
} from './types';

const MAX_OUTPUT_TOKENS = 4096;
const DEFAULT_CHAT_PATH = '/chat/completions';

// Request fields the adapter relies on; extraBody may not replace them.
const PROTECTED_BODY_KEYS = new Set(['model', 'messages', 'stream']);
// Keys that would reach an object's prototype when merged.
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

// finish_reason values. 'sensitive' is Zhipu's moderation stop; 'max_tokens' is used
// by a few vendors instead of 'length'.
const FILTERED_FINISH = new Set(['content_filter', 'sensitive']);
const TRUNCATED_FINISH = new Set(['length', 'max_tokens']);
// Error codes/types that mean moderation even when the preset lists no signal: Azure
// OpenAI's error.code and Kimi's error.type are both 'content_filter' (HTTP 400).
const BUILT_IN_FILTER_CODES = new Set(['content_filter']);
// MiniMax base_resp.status_code for moderation: 1026 input, 1027 output. Such a reply
// comes with choices null, so it is read as an error body first.
const MINIMAX_FILTER_STATUS = new Set([1026, 1027]);

type Json = Record<string, unknown>;

const isPlainObject = (v: unknown): v is Json =>
  v != null && typeof v === 'object' && !Array.isArray(v);

// Deep merge for request bodies: plain objects merge key by key, anything else (arrays,
// primitives, null) replaces. Inputs are never modified.
function deepMerge(base: Json, over: Json | undefined): Json {
  const out: Json = { ...base };
  if (!over) return out;
  for (const [k, v] of Object.entries(over)) {
    if (UNSAFE_KEYS.has(k)) continue;
    const prev = out[k];
    out[k] = isPlainObject(prev) && isPlainObject(v) ? deepMerge(prev, v) : cloneJson(v);
  }
  return out;
}

function cloneJson(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(cloneJson);
  if (isPlainObject(v)) return deepMerge({}, v);
  return v;
}

function withoutProtected(extra: Record<string, unknown> | undefined): Json | undefined {
  if (!extra || !isPlainObject(extra)) return undefined;
  const out: Json = {};
  for (const [k, v] of Object.entries(extra)) if (!PROTECTED_BODY_KEYS.has(k)) out[k] = v;
  return out;
}

// Reads a dot path such as 'usage.prompt_tokens_details.cached_tokens'.
function getPath(obj: unknown, path: string | undefined): unknown {
  if (!path) return undefined;
  let cur: unknown = obj;
  for (const part of path.split('.')) {
    if (cur == null || typeof cur !== 'object' || UNSAFE_KEYS.has(part)) return undefined;
    cur = (cur as Json)[part];
  }
  return cur;
}

const count = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined;

function readUsage(body: Json, preset: Preset): Usage | undefined {
  const u = isPlainObject(body.usage) ? body.usage : undefined;
  const usage: Usage = {};
  const input = count(u?.prompt_tokens);
  const output = count(u?.completion_tokens);
  const cached = count(getPath(body, preset.response?.cachedInputPath));
  if (input !== undefined) usage.inputTokens = input;
  if (output !== undefined) usage.outputTokens = output;
  if (cached !== undefined) usage.cachedInputTokens = cached;
  return Object.keys(usage).length ? usage : undefined;
}

// message.content: a string, or an array of parts of which the text parts count.
// null/undefined (a reply that is only reasoning, or empty) reads as ''. Anything else
// is unreadable.
function readContent(content: unknown): string | undefined {
  if (content == null) return '';
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    let text = '';
    for (const part of content) {
      if (typeof part === 'string') text += part;
      else if (isPlainObject(part) && part.type === 'text' && typeof part.text === 'string') text += part.text;
    }
    return text;
  }
  return undefined;
}

// A 200 response whose body is an error object instead of a completion (some vendors
// do this). Returns the HTTP-like status to map it with, or undefined when the body is
// not an error.
function errorStatusOf200(body: Json): number | undefined {
  if (Array.isArray(body.choices) && body.choices.length > 0) return undefined;
  // vLLM and similar servers: {"object":"error","message":..,"type":..,"code":400}.
  if (body.object === 'error') {
    const n = typeof body.code === 'number' ? body.code : Number(body.code);
    return n >= 400 && n <= 599 ? n : 200;
  }
  const baseResp = isPlainObject(body.base_resp) ? body.base_resp : undefined;
  const baseCode = baseResp ? Number(baseResp.status_code) : 0;
  const hasError =
    (body.error != null && body.error !== false && body.error !== '') ||
    (Number.isFinite(baseCode) && baseCode !== 0);
  if (!hasError) return undefined;
  const err = isPlainObject(body.error) ? body.error : undefined;
  for (const v of [err?.status, err?.code, body.status, body.code]) {
    const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{3}$/.test(v) ? Number(v) : NaN;
    if (n >= 400 && n <= 599) return n;
  }
  return 200;
}

// MiniMax's moderation flags: on a normal reply, or on one with choices null and
// base_resp 1026/1027.
function minimaxFlagged(body: Json): boolean {
  if (body.input_sensitive === true || body.output_sensitive === true) return true;
  const baseResp = isPlainObject(body.base_resp) ? body.base_resp : undefined;
  return baseResp != null && MINIMAX_FILTER_STATUS.has(Number(baseResp.status_code));
}

// Keys of a choice that carry no model-written text. Everything else in a choice
// (message, delta, logprobs, legacy text) is left out of what preset signals see.
const CHOICE_META_KEYS = ['index', 'finish_reason', 'stop_reason', 'content_filter_results'];

// Preset moderation or refusal signals on an otherwise successful reply. They apply
// only when they name status 200 explicitly, and they are matched against the body
// without any model-written text, so story text can never trigger them. Returns the
// matched kind.
function signalOn200(
  preset: Preset,
  body: Json,
  headers: { get(name: string): string | null } | undefined,
): ErrorSignal['kind'] | undefined {
  const signals = (preset.errors ?? []).filter(
    s => s.status === 200 && (s.kind === 'content_filter' || s.kind === 'refusal'),
  );
  if (!signals.length) return undefined;
  const meta: Json = { ...body };
  if (Array.isArray(body.choices)) {
    meta.choices = body.choices.map(c => {
      const copy: Json = {};
      if (!isPlainObject(c)) return copy;
      for (const k of CHOICE_META_KEYS) if (k in c) copy[k] = c[k];
      return copy;
    });
  }
  return matchSignal(signals, 200, JSON.stringify(meta), meta, headers)?.kind;
}


export function createOpenAICompatibleAdapter(
  preset: Preset,
  config: ProviderConfig,
  deps: AdapterDeps,
): TranslationAdapter {
  const now = () => (deps.now ? deps.now() : Date.now());
  const modelId = config.model;
  const modelInfo: ModelInfo | undefined = preset.models.find(m => m.id === modelId);

  // Headers for one request. The key is a parameter, never kept.
  function headersFor(key: string, json: boolean): Record<string, string> {
    const extras = mergeHeaders(preset.extraHeaders, config.extraHeaders);
    const authName = preset.auth.header.toLowerCase();
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(extras)) {
      const lower = k.toLowerCase();
      if (lower === authName || lower === 'content-type') continue;
      out[k] = v;
    }
    if (json) out['Content-Type'] = 'application/json';
    // A keyless endpoint (some custom servers) gets no auth header at all.
    if (key) out[preset.auth.header] = `${preset.auth.prefix}${key}`;
    return out;
  }

  // An empty key is allowed only where a preset may be keyless (a custom endpoint or a
  // local server, as keyRequired in setup.ts, which cannot be imported here: it imports
  // registry.ts, which imports this file). Elsewhere a missing key is 'No API key',
  // and no chapter text is sent to a provider that would only answer 401.
  const allowEmpty = preset.group === 'custom' || preset.group === 'local';
  const readKey = (signal: AbortSignal): Promise<string> => readProviderKey(deps, { signal, allowEmpty });
  const send = guardedFetch(deps.fetch);

  function buildBody(req: BatchRequest): Json {
    const system = buildSystemParts(req.target, req.work, {
      instructions: req.instructions,
      // The term rules appear exactly when the user message has a <terms> block.
      hasTerms: hasTermBlock(req.terms),
      purpose: req.purpose,
    });
    const body: Json = {
      model: modelId,
      messages: [
        { role: preset.request?.systemRole ?? 'system', content: `${system.rules}\n\n${system.work}` },
        { role: 'user', content: buildUserMessage(req) },
      ],
      [preset.request?.maxTokensField ?? 'max_tokens']: MAX_OUTPUT_TOKENS,
    };
    // The reader's setting wins; without one (null or undefined) the preset's applies,
    // and a preset null means "do not send".
    const temperature = config.temperature ?? preset.request?.temperature;
    if (typeof temperature === 'number' && Number.isFinite(temperature) && !modelInfo?.noTemperature) {
      body.temperature = temperature;
    }
    body.stream = false;
    return deepMerge(
      deepMerge(body, withoutProtected(preset.request?.extraBody)),
      withoutProtected(modelInfo?.extraBody),
    );
  }

  function result(
    finish: BatchFinish,
    translations: Map<number, string>,
    usage: Usage | undefined,
    reason?: string,
  ): BatchResult {
    const out: BatchResult = { translations, finish, model: modelId };
    if (usage) out.usage = usage;
    if (reason) out.reason = reason;
    return out;
  }

  // Moderation and refusals reported as errors come back as results (6.2 step 5), so
  // the reader sees "blocked by moderation" for that batch; anything else is thrown.
  // A preset signal decides first; without one, a bad-request error whose code or type
  // is a built-in moderation code is filtered too.
  function errorOrResult(err: TranslationError, bodyText: string, matchedPreset: boolean): BatchResult {
    if (!matchedPreset && (err.kind === 'bad_request' || err.status === 200)) {
      const codes = errorCodes(tryParseJson(bodyText));
      if (codes.some(c => BUILT_IN_FILTER_CODES.has(c))) {
        return result('filtered', new Map(), undefined, err.providerMessage);
      }
    }
    if (err.kind === 'content_filter') return result('filtered', new Map(), undefined, err.providerMessage);
    if (err.kind === 'refusal') return result('refused', new Map(), undefined, err.providerMessage);
    throw err;
  }

  async function translateBatch(req: BatchRequest): Promise<BatchResult> {
    const base = resolveBaseUrl(preset, config);
    const url = joinUrl(base, preset.chatPath ?? DEFAULT_CHAT_PATH);
    const payload = JSON.stringify(buildBody(req));

    const key = await readKey(req.signal);
    const secrets = requestSecrets(key, config.extraHeaders);
    let res: Response;
    let bodyText: string;
    try {
      res = await send(url, {
        method: 'POST',
        headers: headersFor(key, true),
        body: payload,
        signal: req.signal,
      });
      bodyText = await readText(res);
    } catch (e) {
      throw errorFromThrown(e, req.signal, secrets);
    }
    // readText swallows a body read cut short by an abort; report the abort.
    if (req.signal?.aborted) throw errorFromThrown(new Error('aborted'), req.signal, secrets);

    const headers = res.headers;
    const mapError = (status: number): BatchResult =>
      errorOrResult(
        errorFromResponse({ preset, status, bodyText, headers, secrets, now: now() }),
        bodyText,
        matchSignal(preset.errors, status, bodyText, tryParseJson(bodyText), headers) != null,
      );
    if (res.status < 200 || res.status > 299) return mapError(res.status);

    // Fixed messages for unreadable replies: the body may hold translated or echoed
    // chapter text, which does not belong in an error line.
    const parsed = tryParseJson(bodyText);
    if (!isPlainObject(parsed)) {
      throw new TranslationError('bad_output', {
        status: res.status,
        providerMessage: 'The reply could not be read',
      });
    }
    const body = parsed;

    // MiniMax moderation: a filtered result, never an error that stops the queue.
    const hasChoices = Array.isArray(body.choices) && body.choices.length > 0;
    if (minimaxFlagged(body) && !hasChoices) {
      const baseResp = isPlainObject(body.base_resp) ? body.base_resp : undefined;
      const msg = typeof baseResp?.status_msg === 'string' ? redact(baseResp.status_msg, secrets) : undefined;
      return result('filtered', new Map(), readUsage(body, preset), msg);
    }

    const errorStatus = errorStatusOf200(body);
    if (errorStatus !== undefined) return mapError(errorStatus);

    const choice = Array.isArray(body.choices) ? body.choices[0] : undefined;
    const message = isPlainObject(choice) && isPlainObject(choice.message) ? choice.message : undefined;
    const content = message ? readContent(message.content) : undefined;
    if (!isPlainObject(choice) || content === undefined) {
      throw new TranslationError('bad_output', {
        status: res.status,
        providerMessage: 'The reply has no message content',
      });
    }

    const usage = readUsage(body, preset);
    const finishReason = typeof choice.finish_reason === 'string' ? choice.finish_reason.toLowerCase() : '';
    const parsedReply = parseBatchReply(content, req.segments, req.target, req.purpose, req.terms);
    const translations = parsedReply.translations;

    // 6.2 step 5: provider signals first, then refusal-shaped text.
    const signalKind = signalOn200(preset, body, headers);
    if (FILTERED_FINISH.has(finishReason) || minimaxFlagged(body) || signalKind === 'content_filter') {
      return result('filtered', translations, usage);
    }
    if (signalKind === 'refusal') return result('refused', translations, usage);
    if (!parsedReply.sawSeg) {
      const refusal = message && typeof message.refusal === 'string' ? message.refusal.trim() : '';
      if (refusal) return result('refused', translations, usage, redact(refusal, secrets));
      if (looksLikeRefusal(content)) return result('refused', translations, usage, redact(content.trim(), secrets));
    }
    // 6.2 step 2: a cut-off reply keeps what parsed.
    if (TRUNCATED_FINISH.has(finishReason) || !parsedReply.sawEnd) {
      return result('truncated', translations, usage);
    }
    return result('complete', translations, usage);
  }

  async function test(target: TargetLang, signal: AbortSignal): Promise<TestResult> {
    const started = now();
    const res = await translateBatch(testBatchRequest(target, signal));
    const ms = Math.max(0, now() - started);
    if (res.finish === 'refused') throw new TranslationError('refusal', { providerMessage: res.reason });
    if (res.finish === 'filtered') throw new TranslationError('content_filter', { providerMessage: res.reason });
    const sample = res.translations.get(0);
    if (sample === undefined) {
      throw new TranslationError('bad_output', {
        providerMessage: 'The reply held no usable translation of the test sample',
      });
    }
    const out: TestResult = { sample, ms };
    if (res.usage) out.usage = res.usage;
    return out;
  }

  async function listModels(signal: AbortSignal): Promise<string[]> {
    const base = resolveBaseUrl(preset, config);
    const url = joinUrl(base, preset.modelsPath as string);
    const key = await readKey(signal);
    const secrets = requestSecrets(key, config.extraHeaders);
    let res: Response;
    let bodyText: string;
    try {
      res = await send(url, { method: 'GET', headers: headersFor(key, false), signal });
      bodyText = await readText(res);
    } catch (e) {
      throw errorFromThrown(e, signal, secrets);
    }
    if (signal?.aborted) throw errorFromThrown(new Error('aborted'), signal, secrets);
    if (res.status < 200 || res.status > 299) {
      throw errorFromResponse({ preset, status: res.status, bodyText, headers: res.headers, secrets, now: now() });
    }
    const body = tryParseJson(bodyText);
    if (!isPlainObject(body) || !Array.isArray(body.data)) {
      throw new TranslationError('bad_output', { status: res.status, providerMessage: 'The reply has no model list' });
    }
    const ids: string[] = [];
    const seen = new Set<string>();
    for (const m of body.data) {
      const id = isPlainObject(m) && typeof m.id === 'string' ? m.id.trim() : '';
      if (id && !seen.has(id)) {
        seen.add(id);
        ids.push(id);
      }
    }
    return ids;
  }

  const adapter: TranslationAdapter = {
    kind: 'openai-compatible',
    model: modelId,
    translateBatch,
    test,
  };
  if (preset.modelsPath) adapter.listModels = listModels;
  return adapter;
}
