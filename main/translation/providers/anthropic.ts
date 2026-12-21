// Claude adapter (design 5.3), on the official SDK `@anthropic-ai/sdk`.
//
// One client per request: the key is read from the keychain right before the request
// and lives only as long as that request (section 12). The SDK never retries
// (maxRetries 0): the scheduler owns retries, pauses and backoff (6.4).
//
// Request shape (5.3, 7.1): two system text blocks, the rules and the work block, with
// cache_control on the second so the cached prefix covers both; one user message;
// max_tokens 4096; thinking / effort from the model entry. No temperature, top_p or
// top_k (400 under API version 2026-10-21) and no assistant prefill (400 on current
// models).
//
// No server-side refusal fallback (`fallbacks`) is sent for any model. Claude Haiku
// 5.5 has none (a fallback list is a 400), and on Claude Sonnet 5.5 the server-side
// fallback only retries "cyber" and "frontier_llm" declines on another model, not the
// "general_harms" declines that explicit fiction meets; switching model is also the
// reader's choice (6.2 step 5), and the cost and the cache would change with it.

import Anthropic from '@anthropic-ai/sdk';

import { looksLikeRefusal, parseBatchReply } from '../batch';
import { buildSystemParts, buildUserMessage, hasTermBlock, testBatchRequest } from '../prompt';
import {
  errorCodes,
  errorFromThrown,
  guardedFetch,
  matchSignal,
  mergeHeaders,
  parseRetryAfter,
  pickErrorCode,
  readProviderKey,
  redact,
  requestSecrets,
  resetAtFor,
  resolveBaseUrl,
  tryParseJson,
} from './http';
import {
  AdapterDeps,
  BatchFinish,
  BatchRequest,
  BatchResult,
  ErrorKind,
  ModelInfo,
  Preset,
  ProviderConfig,
  TargetLang,
  TestResult,
  TranslationAdapter,
  TranslationError,
  Usage,
} from './types';

export const ANTHROPIC_MAX_TOKENS = 4096;
// The SDK's own per-request limit; the scheduler's timeout (6.4) is never longer.
export const ANTHROPIC_TIMEOUT_MS = 120_000;
// Translation needs little reasoning (5.3); used when a listed model entry names no
// effort.
export const DEFAULT_EFFORT = 'low';

type HeaderReader = { get(name: string): string | null };

// The request body for one batch. Exported for tests and for the request preview;
// it holds no key.
export function buildAnthropicBody(
  model: string,
  modelInfo: ModelInfo | undefined,
  req: Pick<BatchRequest, 'segments' | 'target' | 'work' | 'terms' | 'previous' | 'instructions' | 'purpose'>,
): Anthropic.MessageCreateParamsNonStreaming {
  const parts = buildSystemParts(req.target, req.work, {
    instructions: req.instructions,
    hasTerms: hasTermBlock(req.terms),
    purpose: req.purpose,
  });
  // The API rejects an empty text block. The work part always has its heading line,
  // but if it were ever empty the cache breakpoint moves to the rules block.
  const system: Anthropic.TextBlockParam[] = parts.work
    ? [
        { type: 'text', text: parts.rules },
        { type: 'text', text: parts.work, cache_control: { type: 'ephemeral' } },
      ]
    : [{ type: 'text', text: parts.rules, cache_control: { type: 'ephemeral' } }];

  const body: Anthropic.MessageCreateParamsNonStreaming = {
    model,
    max_tokens: ANTHROPIC_MAX_TOKENS,
    system,
    messages: [{ role: 'user', content: buildUserMessage(req) }],
  };
  // Thinking only as the preset's model entry says (Sonnet 5.5: between_tools; Haiku
  // 5.5: adaptive by default, disabled accepted at effort high or below).
  // A model id the preset does not list (one picked from listModels) gets the API
  // defaults for both: older models such as Claude Haiku 4.5 return a 400 for any
  // `effort`, and `between_tools` / `disabled` are model-specific.
  if (!modelInfo) return body;
  const thinking = modelInfo.anthropic?.thinking;
  if (thinking) body.thinking = { ...thinking } as Anthropic.ThinkingConfigParam;
  body.output_config = { effort: modelInfo.anthropic?.effort ?? DEFAULT_EFFORT };
  return body;
}

// The SDK appends /v1/messages itself, so a base URL that already ends in /v1 (as
// copied from the API reference) would double it.
function sdkBaseUrl(resolved: string): string {
  return resolved.replace(/\/v1$/i, '');
}

function joinText(content: unknown): string {
  if (!Array.isArray(content)) return '';
  // Read blocks by type: a reply can begin with thinking blocks (empty under the
  // default display), which are never part of the translation.
  return content
    .filter((b): b is { type: 'text'; text: string } => !!b && b.type === 'text' && typeof b.text === 'string')
    .map(b => b.text)
    .join('');
}

function num(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

function readUsage(usage: unknown): Usage | undefined {
  if (!usage || typeof usage !== 'object') return undefined;
  const u = usage as Record<string, unknown>;
  // Anthropic's input_tokens excludes cache reads and writes, which are reported
  // separately; cost formulas add the three (section 10).
  const out: Usage = {
    inputTokens: num(u.input_tokens),
    outputTokens: num(u.output_tokens),
    cachedInputTokens: num(u.cache_read_input_tokens),
    cacheWriteTokens: num(u.cache_creation_input_tokens),
  };
  for (const k of Object.keys(out) as (keyof Usage)[]) if (out[k] === undefined) delete out[k];
  return Object.keys(out).length ? out : undefined;
}

// When a 429 carries no retry-after, the anthropic-ratelimit-*-reset headers (RFC 3339)
// of the limits that ran out say when to try again.
const RATE_LIMIT_KINDS = ['requests', 'tokens', 'input-tokens', 'output-tokens'];
function rateLimitResetMs(headers: HeaderReader | undefined, now: number): number | undefined {
  if (!headers) return undefined;
  let wait: number | undefined;
  for (const kind of RATE_LIMIT_KINDS) {
    if (headers.get(`anthropic-ratelimit-${kind}-remaining`)?.trim() !== '0') continue;
    const reset = headers.get(`anthropic-ratelimit-${kind}-reset`);
    const at = reset ? Date.parse(reset) : NaN;
    if (!Number.isFinite(at)) continue;
    const ms = Math.max(0, at - now);
    wait = wait === undefined ? ms : Math.max(wait, ms);
  }
  return wait;
}

// Classified by error.type, then by status only. The API's messages are for people
// and can change, so they are never matched here (claude-api skill, error-codes.md):
// "prompt is too long" stays a bad_request, and a proxy page that merely mentions
// "billing" stays what its status says. A preset's `errors` signals can still match
// text on purpose; they are checked before this.
function kindForType(type: string | null | undefined, status: number): ErrorKind {
  switch (type) {
    case 'authentication_error':
    case 'permission_error':
      return 'auth';
    case 'billing_error':
      return 'payment';
    case 'not_found_error':
      return 'not_found';
    case 'rate_limit_error':
      return 'rate_limit';
    case 'overloaded_error':
    case 'api_error':
    case 'timeout_error':
      return 'overloaded';
    case 'request_too_large':
      return 'context_length'; // 413: the caller splits the batch
    case 'invalid_request_error':
    case 'conflict_error':
      return 'bad_request';
    default:
      return kindForHttpStatus(status);
  }
}

// For bodies that are not the API's JSON (a gateway's HTML page) or carry a type
// this code does not know.
function kindForHttpStatus(status: number): ErrorKind {
  if (status === 401 || status === 403) return 'auth';
  if (status === 402) return 'payment';
  if (status === 404) return 'not_found';
  if (status === 408) return 'timeout';
  if (status === 413) return 'context_length';
  if (status === 429) return 'rate_limit';
  if (status >= 500) return 'overloaded';
  return 'bad_request';
}


const HEADER_NAME = /^[A-Za-z0-9-]+$/;

// The header that carries the key, from preset.auth (design 5.3: `x-api-key`). The
// SDK's own `apiKey` option sends `Authorization: Bearer <key>`, which some
// Anthropic-compatible gateways refuse, so the preset's header replaces it: SDK
// defaultHeaders are applied after its auth headers, and `null` removes one.
function authHeaders(preset: Preset, key: string): Record<string, string | null> {
  const name = (preset.auth?.header ?? '').trim();
  const header = HEADER_NAME.test(name) ? name : 'x-api-key';
  const value = `${preset.auth?.prefix ?? ''}${key}`;
  if (header.toLowerCase() === 'authorization') return { Authorization: value };
  return { [header]: value, Authorization: null };
}

// Maps whatever messages.create threw. Never keeps the SDK error (its request and
// headers stay with it); the reader sees only redacted text.
export function errorFromAnthropic(
  e: unknown,
  ctx: { preset: Preset; signal?: AbortSignal; secrets: (string | undefined | null)[]; now: number },
): TranslationError {
  if (e instanceof TranslationError) return e;
  // The SDK wraps whatever its fetch threw; guardedFetch's refusal keeps its kind.
  const cause = (e as { cause?: unknown } | null)?.cause;
  if (cause instanceof TranslationError) return cause;
  if (ctx.signal?.aborted) return errorFromThrown(e, ctx.signal, ctx.secrets);
  if (e instanceof Anthropic.APIUserAbortError) return new TranslationError('aborted');
  if (e instanceof Anthropic.CredentialsError) {
    return new TranslationError('auth', { providerMessage: redact(e.message, ctx.secrets) });
  }
  if (e instanceof Anthropic.APIConnectionTimeoutError) return new TranslationError('timeout');
  if (e instanceof Anthropic.APIConnectionError) {
    return new TranslationError('network', { providerMessage: redact(e.message, ctx.secrets) });
  }
  if (e instanceof Anthropic.APIError && typeof e.status === 'number') {
    const status = e.status;
    const headers = (e.headers ?? undefined) as HeaderReader | undefined;
    const body: unknown = e.error;
    // A body that was not JSON (a proxy's HTML page) is only in the message.
    const bodyText = body !== undefined ? JSON.stringify(body) : String(e.message ?? '');
    const signal = matchSignal(ctx.preset.errors, status, bodyText, body ?? tryParseJson(bodyText), headers);
    let kind: ErrorKind;
    if (signal) kind = signal.kind;
    // The usage tier's monthly spend cap: a 429 that no retry will clear.
    else if (e.errorCode === 'enforced_spend_limit_reached') kind = 'payment';
    else kind = kindForType(e.type, status);
    let retryAfterMs = parseRetryAfter(headers, ctx.now);
    if (retryAfterMs === undefined && kind === 'rate_limit') retryAfterMs = rateLimitResetMs(headers, ctx.now);
    return new TranslationError(kind, {
      status,
      // Identifier-shaped codes only: e.errorCode is any string a gateway put in
      // error.details.error_code, and a flat {"error": "..."} body is a message.
      code: pickErrorCode([e.errorCode, e.type, ...errorCodes(body)], ctx.secrets),
      retryAfterMs,
      resetAt: kind === 'quota' ? resetAtFor(ctx.preset, ctx.now) : undefined,
      providerMessage: redact(bodyText, ctx.secrets),
    });
  }
  // JSON.parse of a 2xx body that is not JSON. Checked by name, not instanceof: the
  // error can come from another realm (the fetch polyfill's, or Jest's), where
  // `instanceof SyntaxError` is false.
  const thrown = e as { name?: unknown; message?: unknown } | null;
  if (e instanceof SyntaxError || thrown?.name === 'SyntaxError') {
    return new TranslationError('bad_output', {
      providerMessage: redact(String(thrown?.message ?? ''), ctx.secrets),
    });
  }
  // The SDK's own checks before or around a request (an invalid header value, an
  // option it refuses, an API error with no status): nothing a retry would fix, and
  // not a network failure.
  if (e instanceof Anthropic.AnthropicError) {
    return new TranslationError('bad_request', { providerMessage: redact(e.message, ctx.secrets) });
  }
  return errorFromThrown(e, ctx.signal, ctx.secrets);
}

function refusalReason(details: unknown, secrets: string[]): string | undefined {
  if (!details || typeof details !== 'object') return undefined;
  const d = details as { category?: unknown; explanation?: unknown };
  const parts = [d.category, d.explanation].filter((p): p is string => typeof p === 'string' && p.trim() !== '');
  return parts.length ? redact(parts.join(': '), secrets) : undefined;
}

export function createAnthropicAdapter(
  preset: Preset,
  config: ProviderConfig,
  deps: AdapterDeps,
): TranslationAdapter {
  const model = config.model;
  const modelInfo = preset.models.find(m => m.id === model);
  const now = () => (deps.now ? deps.now() : Date.now());

  // Every failure here is a TranslationError: a keychain read that fails (locked
  // device, cancelled prompt) is an auth problem the reader can fix, not a network
  // error for the scheduler to retry.
  const readKey = (signal: AbortSignal): Promise<string> => readProviderKey(deps, { signal });

  // A fresh client holding this request's key; dropped when the request ends.
  async function withClient<T>(
    signal: AbortSignal,
    run: (client: Anthropic, secrets: string[]) => Promise<T>,
  ): Promise<T> {
    // Checked before the key is read: a bad URL must never receive it.
    const baseURL = sdkBaseUrl(resolveBaseUrl(preset, config));
    const key = await readKey(signal);
    const secrets = requestSecrets(key, config.extraHeaders);
    try {
      const client = new Anthropic({
        // Also stops the SDK reading ANTHROPIC_API_KEY or credential files; the
        // header that actually carries the key comes from authHeaders().
        apiKey: key,
        baseURL,
        fetch: guardedFetch(deps.fetch),
        maxRetries: 0,
        timeout: ANTHROPIC_TIMEOUT_MS,
        // The preset's and reader's extra headers can never carry a key
        // (mergeHeaders drops those names), so the auth header cannot be replaced.
        defaultHeaders: { ...mergeHeaders(preset.extraHeaders, config.extraHeaders), ...authHeaders(preset, key) },
        webhookKey: null,
        // No SDK logger output (request bodies and translated text stay off device
        // logs) and no tracing spans. One exception the SDK does not gate on
        // logLevel: messages.create writes a warning with the model id to the
        // device log when the id is in its deprecated-model table (none of the
        // preset's models are). Only the id is printed, never the key or any text.
        logLevel: 'off',
        openTelemetry: false,
      });
      return await run(client, secrets);
    } catch (e) {
      throw errorFromAnthropic(e, { preset, signal, secrets, now: now() });
    }
  }

  async function translateBatch(req: BatchRequest): Promise<BatchResult> {
    const body = buildAnthropicBody(model, modelInfo, req);
    return withClient(req.signal, async (client, secrets) => {
      const message: unknown = await client.messages.create(body, { signal: req.signal });
      if (!message || typeof message !== 'object' || !Array.isArray((message as { content?: unknown }).content)) {
        throw new TranslationError('bad_output', { providerMessage: 'The reply has no content' });
      }
      const m = message as Anthropic.Message;
      const usage = readUsage(m.usage);
      const base = { model, ...(usage ? { usage } : {}) };

      // Check stop_reason before reading content. A refusal's partial output (if
      // any) is discarded, as the API docs advise.
      if (m.stop_reason === 'refusal') {
        const reason = refusalReason(m.stop_details, secrets);
        return { ...base, translations: new Map(), finish: 'refused', ...(reason ? { reason } : {}) };
      }

      const text = joinText(m.content);
      const parsed = parseBatchReply(text, req.segments, req.target, req.purpose, req.terms);
      if (!parsed.sawSeg && looksLikeRefusal(text)) {
        return {
          ...base,
          translations: new Map(),
          finish: 'refused',
          reason: redact(text.trim(), secrets),
        };
      }

      let finish: BatchFinish;
      if (m.stop_reason === 'end_turn' || m.stop_reason === 'stop_sequence') {
        finish = parsed.sawEnd ? 'complete' : 'truncated';
      } else {
        // max_tokens, model_context_window_exceeded, and anything unexpected: keep
        // what parsed; the caller requeues the rest (6.2 step 2).
        finish = 'truncated';
      }
      return { ...base, translations: parsed.translations, finish };
    });
  }

  async function test(target: TargetLang, signal: AbortSignal): Promise<TestResult> {
    const start = now();
    const result = await translateBatch(testBatchRequest(target, signal));
    const sample = result.translations.get(0);
    if (sample === undefined) {
      if (result.finish === 'refused') {
        throw new TranslationError('refusal', { providerMessage: result.reason });
      }
      throw new TranslationError('bad_output', { providerMessage: 'The test sample came back without a usable translation' });
    }
    return { sample, ms: Math.max(0, now() - start), ...(result.usage ? { usage: result.usage } : {}) };
  }

  async function listModels(signal: AbortSignal): Promise<string[]> {
    return withClient(signal, async client => {
      const ids: string[] = [];
      for await (const info of client.models.list({ limit: 100 }, { signal })) {
        if (info && typeof info.id === 'string') ids.push(info.id);
        if (ids.length >= 500) break;
      }
      return ids;
    });
  }

  return {
    kind: 'anthropic',
    model,
    translateBatch,
    test,
    listModels,
  };
}
