// HTTP helpers shared by the adapters: base URL checks, error mapping, Retry-After,
// and the redactor that keeps keys out of anything shown to the reader (section 12).

import {
  AdapterDeps,
  ErrorKind,
  ErrorSignal,
  Preset,
  ProviderConfig,
  TranslationError,
} from './types';

const MAX_PROVIDER_MESSAGE = 500;

// Removes every secret, and any Authorization / x-api-key style header value, from
// text before it is shown or stored.
export function redact(text: string, secrets: (string | undefined | null)[] = []): string {
  let out = String(text ?? '');
  for (const s of secrets) {
    // A secret under 8 characters is a placeholder (keyless local servers accept
    // 'x'); splitting it out of every word would make the message unreadable.
    if (!s || s.trim().length < 8) continue;
    // The key as given and trimmed, and as an error body that echoes it inside a JSON
    // string writes it: '"' and '\' escaped, and '/' as '\/' on some servers. Longest
    // first, so a shorter form never breaks up a longer one before it is matched.
    // Also as a URL query would carry it (percent-encoded).
    const forms = new Set<string>();
    for (const v of [s, s.trim()]) {
      const json = JSON.stringify(v).slice(1, -1);
      forms.add(v).add(json).add(json.replace(/\//g, '\\/'));
      try {
        forms.add(encodeURIComponent(v));
      } catch {
        // A value with a lone UTF-16 surrogate has no percent-encoded form (it throws);
        // the other forms above still apply. API keys are ASCII.
      }
    }
    for (const f of [...forms].sort((a, b) => b.length - a.length)) out = out.split(f).join('[redacted]');
  }
  // Header-shaped values: "Authorization: Bearer xyz", "x-api-key: xyz", JSON forms
  // ("apikey": "xyz" is NiuTrans's body field).
  out = out.replace(
    /((?:authorization|x-api-key|api[-_]?key|x-goog-api-key|ocp-apim-subscription-key)["']?\s*[:=]\s*["']?)(?:(?:bearer|basic|token|apikey|key|digest|deepl-auth-key)\s+)?[^\s"',}]+/gi,
    '$1[redacted]',
  );
  // "Basic" is left to the header-shaped rule above: on its own it is an English word.
  out = out.replace(/\b(bearer|deepl-auth-key)\s+[A-Za-z0-9._~+/:=-]{8,}/gi, '$1 [redacted]');
  // Common key shapes even without a header name (sk-..., sk-ant-..., gsk_...).
  out = out.replace(/\b(?:sk-ant-|sk-|gsk_|xai-)[A-Za-z0-9_-]{12,}/g, '[redacted]');
  if (out.length > MAX_PROVIDER_MESSAGE) out = `${out.slice(0, MAX_PROVIDER_MESSAGE)}…`;
  return out;
}

// What a provider's answer says to a person, for a place with room for one line; undefined for data or a
// page that says nothing. Not parsed: redact() may have cut the answer, also within an escaped sign. Words
// are given back as they are.
export function messageIn(answer: string): string | undefined {
  if (!/^\s*(?:\d{3}\s+)?[{[<]/.test(answer)) return answer;
  const said = /"(?:message|error_msg|msg|detail|error)"\s*:\s*"((?:[^"\\]|\\.)+)/
    .exec(answer)?.[1]
    .replace(/\\(?:u[0-9a-f]{0,3})?…$/i, '…');
  if (said === undefined) return undefined;
  try {
    return redact(JSON.parse(`"${said}"`));
  } catch {
    return said;
  }
}

// What redact() must remove for a request: the key, and the values of the reader's
// own extra headers, which may hold gateway tokens (preset headers are public).
export function requestSecrets(key: string | undefined | null, extraHeaders?: Record<string, string> | null): string[] {
  return [key, ...Object.values(extraHeaders ?? {})].filter((v): v is string => typeof v === 'string');
}

// Retry-After as milliseconds: seconds or an HTTP date; also retry-after-ms.
export function parseRetryAfter(
  headers: { get(name: string): string | null } | undefined | null,
  now: number = Date.now(),
): number | undefined {
  if (!headers) return undefined;
  const ms = headers.get('retry-after-ms');
  if (ms != null && ms.trim() !== '') {
    const n = Number(ms);
    if (Number.isFinite(n) && n >= 0) return Math.round(n);
  }
  const ra = headers.get('retry-after');
  if (ra == null || ra.trim() === '') return undefined;
  const secs = Number(ra);
  if (Number.isFinite(secs)) return secs >= 0 ? Math.round(secs * 1000) : undefined;
  const date = Date.parse(ra);
  if (Number.isFinite(date)) return Math.max(0, date - now);
  return undefined;
}

const SAFE_FIELD_DEFAULT = /^[A-Za-z0-9_-]{1,128}$/;
const HOST_LABEL = '[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?';
// The last label must start with a letter, which rules out IPv4 literals.
const TOP_LABEL = '[A-Za-z](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?';
const STRICT_HTTPS_URL = new RegExp(
  `^https://((?:${HOST_LABEL}\\.)+${TOP_LABEL})(?::([0-9]{1,5}))?(/[A-Za-z0-9._~!$&'()*+,;=:%/-]*)?$`,
);

// Model ids seen across vendors: letters, digits and . _ : / @ - (for example
// '@cf/zai-org/glm-4.7-flash', 'qwen/qwen3.8-27b', 'claude-haiku-5-5').
export const MODEL_ID = /^[A-Za-z0-9@][A-Za-z0-9._:/@-]{0,199}$/;

// The host a configuration sends its key to ("Your key will be sent to <host>").
export function hostOf(baseUrl: string): string {
  const m = STRICT_HTTPS_URL.exec(baseUrl);
  return m ? m[1].toLowerCase() : '';
}

// The URL every request of this configuration goes to. Only https is allowed in
// step 1 (decision 5 in 13.4: no plain-HTTP local servers yet). Placeholders such as
// {accountId} are filled from config.values after checking them against the field's
// pattern, so a value can never change the host or add a path or query.
export function resolveBaseUrl(preset: Preset, config: ProviderConfig): string {
  let raw = (config.baseUrl && config.baseUrl.trim()) || preset.baseUrl;
  raw = raw.replace(/\{([A-Za-z0-9_]+)\}/g, (_m, name: string) => {
    const value = config.values?.[name];
    if (value == null || value === '') {
      throw new TranslationError('bad_request', { providerMessage: `Missing ${name}` });
    }
    const field = preset.fields?.find(f => f.name === name);
    const pattern = field ? new RegExp(`^(?:${field.pattern})$`) : SAFE_FIELD_DEFAULT;
    if (!pattern.test(value) || !SAFE_FIELD_DEFAULT.test(value)) {
      throw new TranslationError('bad_request', { providerMessage: `Invalid ${name}` });
    }
    return encodeURIComponent(value);
  });
  // Checked with our own strict pattern, not URL: React Native's URL is a loose
  // regex polyfill that never throws and differs from WHATWG parsing in Node, so a
  // check built on it would pass different strings in the app than in tests.
  // Host: DNS labels only (no IP literals, no userinfo); path: no query, fragment,
  // backslash, '@', whitespace or control characters.
  const match = STRICT_HTTPS_URL.exec(raw);
  const port = match && match[2] != null ? Number(match[2]) : undefined;
  if (!match || (port != null && (port < 1 || port > 65535))) {
    throw new TranslationError('bad_request', {
      providerMessage: 'The base URL must be https://host/path with no credentials or query',
    });
  }
  return raw.replace(/\/+$/, '');
}

// Joins a base URL and a path without doubling or losing slashes.
export function joinUrl(base: string, path: string): string {
  if (!path) return base;
  return `${base.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}

// Header values from the preset and the reader's config. A header that would carry
// or replace the key, or that fetch should set, is refused.
export const FORBIDDEN_EXTRA_HEADERS: ReadonlySet<string> = new Set([
  'host',
  'content-length',
  'cookie',
  'authorization',
  'x-api-key',
  'api-key',
  'x-goog-api-key',
  'ocp-apim-subscription-key',
]);

export function mergeHeaders(
  ...sources: (Record<string, string> | undefined)[]
): Record<string, string> {
  // Header names are case-insensitive: a later source replaces an earlier value
  // whatever its case, so the reader's override wins over the preset's.
  const out = new Map<string, [string, string]>();
  for (const src of sources) {
    if (!src) continue;
    for (const [k, v] of Object.entries(src)) {
      const name = k.trim();
      if (!/^[A-Za-z0-9-]+$/.test(name)) continue;
      if (FORBIDDEN_EXTRA_HEADERS.has(name.toLowerCase())) continue;
      // Visible Latin-1 and spaces/tabs only: anything else makes fetch throw
      // before the request is sent, which would read as a network failure.
      if (typeof v !== 'string' || !/^[\t\x20-\x7e\xa0-\xff]*$/.test(v)) continue;
      out.set(name.toLowerCase(), [name, v]);
    }
  }
  return Object.fromEntries(Array.from(out.values()));
}

// Reads a response body as text without throwing.
export async function readText(res: { text(): Promise<string> }): Promise<string> {
  try {
    return await res.text();
  } catch {
    return '';
  }
}

export function tryParseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

// An error code is an identifier or a number. Anything else is free-form text (a
// gateway's {"error": "Unauthorized: invalid key ..."}), which may echo the key and
// is never treated as a code.
const CODE_SHAPE = /^[A-Za-z0-9_.:-]{1,64}$/;

function asCode(v: unknown): string | undefined {
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : undefined;
  return typeof v === 'string' && CODE_SHAPE.test(v) ? v : undefined;
}

// The code a TranslationError carries: the first code-shaped candidate that holds no
// secret (redact leaves it unchanged).
export function pickErrorCode(candidates: unknown[], secrets: (string | undefined | null)[]): string | undefined {
  for (const c of candidates) {
    const code = asCode(c);
    if (code !== undefined && redact(code, secrets) === code) return code;
  }
  return undefined;
}

// Error code candidates from the common body shapes: {error: {code, type, status}},
// {code}, {errors: [{code}]}, {error_code}, {err_code}.
export function errorCodes(body: unknown): string[] {
  const codes: string[] = [];
  const push = (v: unknown) => {
    const code = asCode(v);
    if (code !== undefined) codes.push(code);
  };
  if (body && typeof body === 'object') {
    const b = body as Record<string, any>;
    // Most specific first: the nested error object, then top-level codes, then the
    // envelope's own `type` (Anthropic sends type 'error' around the real one).
    if (b.error && typeof b.error === 'object') {
      push(b.error.code);
      push(b.error.type);
      if (b.error.details && typeof b.error.details === 'object') push(b.error.details.error_code);
      push(b.error.status);
    } else {
      push(b.error);
    }
    push(b.code);
    push(b.error_code);
    push(b.err_code);
    if (Array.isArray(b.errors)) for (const e of b.errors) if (e && typeof e === 'object') push(e.code);
    push(b.type);
  }
  return codes;
}

export function matchSignal(
  signals: ErrorSignal[] | undefined,
  status: number | undefined,
  bodyText: string,
  body: unknown,
  headers?: { get(name: string): string | null },
): ErrorSignal | undefined {
  if (!signals?.length) return undefined;
  const codes = errorCodes(body);
  const lower = bodyText.toLowerCase();
  return signals.find(s => {
    if (s.status != null && s.status !== status) return false;
    if (s.code != null && !codes.includes(s.code)) return false;
    if (s.contains != null && !lower.includes(s.contains.toLowerCase())) return false;
    if (s.header != null && !(headers && headers.get(s.header) != null)) return false;
    return s.status != null || s.code != null || s.contains != null || s.header != null;
  });
}

const CONTEXT_WORDS = /context[_ ]length|context window|maximum context|too many tokens|prompt is too long|input is too long|max_tokens.*exceed/i;
// Only wording that says the account has no money. Not the bare word "billing":
// error pages and rate-limit messages link to billing settings, and a false
// 'payment' stops the whole queue.
const BALANCE_WORDS = /insufficient[_ ](?:balance|funds|account balance)|balance (?:is )?(?:not enough|insufficient|too low)|credit balance is too low|in arrears|arrearage|overdue/i;

// Default mapping from HTTP status (design 5.2), used after the preset's signals.
// 'context_length' means "this batch is too large": the caller splits it (413 included,
// design 5.4), and the scheduler does not stop the queue for it.
export function kindForStatus(status: number, bodyText: string): ErrorKind {
  if (status === 401 || status === 403) return 'auth';
  if (status === 402) return 'payment';
  if (status === 404) return 'not_found';
  if (status === 408) return 'timeout';
  if (status === 413) return 'context_length';
  if (status >= 500) return 'overloaded';
  if (status === 429) {
    // OpenAI answers an account without credit with 429 insufficient_quota. Vendors
    // that use that code for a per-minute limit (Alibaba) say so in their preset.
    const codes = errorCodes(tryParseJson(bodyText));
    return codes.includes('insufficient_quota') || BALANCE_WORDS.test(bodyText) ? 'payment' : 'rate_limit';
  }
  if (BALANCE_WORDS.test(bodyText)) return 'payment';
  if (status === 400 || status === 422) return CONTEXT_WORDS.test(bodyText) ? 'context_length' : 'bad_request';
  return 'bad_request';
}

// Next 00:00 UTC after `now`, for daily free allowances.
export function nextUtcMidnight(now: number): number {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
}

export function resetAtFor(preset: Preset, now: number): number | undefined {
  if (preset.free?.resets === 'daily-utc') return nextUtcMidnight(now);
  return undefined;
}

// Builds the TranslationError for a non-2xx response. An API that echoes the request
// text in its errors (NiuTrans) passes `describe`: the reader then sees only what it
// returns (nothing when it returns undefined), never the body itself.
export function errorFromResponse(args: {
  preset: Preset;
  status: number;
  bodyText: string;
  headers?: { get(name: string): string | null };
  secrets: (string | undefined | null)[];
  now: number;
  describe?: (body: unknown) => string | undefined;
}): TranslationError {
  const { preset, status, bodyText, headers, secrets, now, describe } = args;
  const body = tryParseJson(bodyText);
  const signal = matchSignal(preset.errors, status, bodyText, body, headers);
  const kind = signal ? signal.kind : kindForStatus(status, bodyText);
  const shown = describe ? describe(body) : bodyText;
  return new TranslationError(kind, {
    status,
    code: pickErrorCode(errorCodes(body), secrets),
    retryAfterMs: parseRetryAfter(headers, now),
    resetAt: kind === 'quota' ? resetAtFor(preset, now) : undefined,
    providerMessage: shown === undefined ? undefined : redact(shown, secrets),
  });
}

// Maps an exception thrown by fetch: abort (by the caller) or a network failure.
export function errorFromThrown(e: unknown, signal: AbortSignal | undefined, secrets: (string | undefined | null)[]): TranslationError {
  if (e instanceof TranslationError) return e;
  if (signal?.aborted) {
    const reason = (signal as AbortSignal & { reason?: unknown }).reason;
    if (reason instanceof TranslationError) return reason;
    return new TranslationError('aborted');
  }
  const name = (e as { name?: string } | null)?.name;
  if (name === 'AbortError') return new TranslationError('aborted');
  if (name === 'TimeoutError') return new TranslationError('timeout');
  return new TranslationError('network', {
    providerMessage: redact(String((e as { message?: string } | null)?.message ?? e), secrets),
  });
}

// Reads the reader's key for one request. A keychain failure (device locked, prompt
// cancelled) is 'auth' with a fixed message, so the keychain's own text never reaches
// the UI. Keys are printable ASCII: a pasted line break or zero-width space would make
// fetch throw while building the request (read as a network failure and retried) or,
// on Android, go out as is; both read as a bad key instead. allowEmpty is for
// keyless custom endpoints.
export async function readProviderKey(
  deps: AdapterDeps,
  opts: { signal?: AbortSignal; allowEmpty?: boolean } = {},
): Promise<string> {
  let key: string;
  try {
    key = String((await deps.getKey()) ?? '').trim();
  } catch (e) {
    if (e instanceof TranslationError) throw e;
    if (opts.signal?.aborted) throw errorFromThrown(e, opts.signal, []);
    throw new TranslationError('auth', { providerMessage: 'The API key could not be read' });
  }
  if (!key && !opts.allowEmpty) throw new TranslationError('auth', { providerMessage: 'No API key' });
  for (let i = 0; i < key.length; i++) {
    const c = key.charCodeAt(i);
    if (c < 0x20 || c > 0x7e) {
      throw new TranslationError('auth', { providerMessage: 'The stored key contains invalid characters' });
    }
  }
  return key;
}

// Scheme, host and port of an absolute URL.
const URL_ORIGIN = /^([A-Za-z][A-Za-z0-9+.-]*):\/\/(?:[^/?#@]*@)?(\[[^\]]*\]|[^/?#:]*)(?::([0-9]*))?(?:[/?#]|$)/;
const DEFAULT_PORT: Record<string, string> = { https: '443', http: '80' };

// "scheme://host:port" with the scheme and host lowercased and the default port filled
// in, so the comparison matches the native guards' (scheme, host, effective port).
function originOf(url: string): string | undefined {
  const m = URL_ORIGIN.exec(url);
  if (!m) return undefined;
  const scheme = m[1].toLowerCase();
  const port = m[3] ? String(Number(m[3])) : DEFAULT_PORT[scheme] ?? '';
  return `${scheme}://${m[2].toLowerCase()}:${port}`;
}

function requestUrl(input: unknown): string {
  if (typeof input === 'string') return input;
  if (input && typeof (input as { url?: unknown }).url === 'string') return (input as { url: string }).url;
  return String(input);
}

// Marks a provider request for the native redirect guards (design section 12):
// ProviderRedirectGuard.kt on Android, ProviderRedirectGuard.m on iOS. Android removes
// it before the request goes out; iOS sends it as is (it says nothing about the reader).
export const GUARD_HEADER = 'X-Tandem-Guard';

function withGuardHeader(headers: unknown): HeadersInit {
  const isGuard = (name: unknown) => String(name).toLowerCase() === GUARD_HEADER.toLowerCase();
  if (headers == null) return { [GUARD_HEADER]: '1' };
  if (typeof Headers !== 'undefined' && headers instanceof Headers) {
    const h = new Headers(headers);
    h.set(GUARD_HEADER, '1');
    return h;
  }
  if (Array.isArray(headers)) {
    return [...(headers as [string, string][]).filter(([k]) => !isGuard(k)), [GUARD_HEADER, '1']];
  }
  if (typeof headers === 'object') {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(headers as Record<string, string>)) if (!isGuard(k)) out[k] = v;
    out[GUARD_HEADER] = '1';
    return out;
  }
  return { [GUARD_HEADER]: '1' };
}

// The fetch every adapter uses (the Anthropic SDK included). It sends no cookies (the
// app's cookie store holds the AO3 session) and asks fetch not to follow redirects, so
// a key in a custom header or the body never goes to a host the reader did not
// choose. React Native's fetch ignores `redirect` and its native layer follows
// redirects: Android keeps custom headers on a cross-host redirect, iOS drops all of
// them, and both re-send the body on a 307/308 (NiuTrans's key is in the body). So the
// request carries GUARD_HEADER, and the native guards do not follow a redirect that
// leaves the request's origin: the 3xx itself arrives here and is refused, as is a
// reply that came after a redirect or from another origin (scheme, host or port), or
// over anything but https. These JS checks run after fetch has resolved, so they only
// refuse the reply; a request a redirect already re-sent cannot be stopped here, which
// is why the native guards exist.
export function guardedFetch(fetchImpl: typeof fetch): typeof fetch {
  const guarded = async (input: unknown, init?: RequestInit): Promise<Response> => {
    // A Request object carries its own headers when init has none.
    const given =
      init?.headers ?? (input && typeof input === 'object' ? (input as { headers?: unknown }).headers : undefined);
    const res = await fetchImpl(input as never, {
      ...(init ?? {}),
      headers: withGuardHeader(given),
      redirect: 'error',
      credentials: 'omit',
    });
    if (res && typeof res.status === 'number' && res.status >= 300 && res.status < 400) {
      throw new TranslationError('bad_request', {
        status: res.status,
        providerMessage: 'The provider redirected the request to another address; it was not used',
      });
    }
    // An empty res.url (a fetch that does not report it) cannot be checked.
    const gotUrl = res && typeof res.url === 'string' ? res.url : '';
    const want = originOf(requestUrl(input));
    const got = gotUrl ? originOf(gotUrl) : undefined;
    const sameOrigin = !gotUrl || (!!want && want === got && want.startsWith('https://'));
    if ((res as Response & { redirected?: boolean }).redirected === true || !sameOrigin) {
      throw new TranslationError('bad_request', {
        status: res.status,
        providerMessage: 'The provider redirected the request to another address; it was not used',
      });
    }
    return res;
  };
  return guarded as typeof fetch;
}
