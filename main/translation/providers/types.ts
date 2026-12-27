// Shared types for the translation provider layer (translation design, sections 4-6).
//
// API keys never live in these objects: an adapter receives a `getKey` function and
// calls it right before each request (design section 12).

export type TargetLang = 'zh-Hans' | 'zh-Hant';

export interface Segment {
  index: number; // data-seg index in the chapter DOM
  // Source text with inline markers, e.g. 'She <i1>did not</i1> look back.'
  // '<', '>' and '&' in story text are already written as &lt; &gt; &amp; (6.1);
  // '\n' marks a line break inside the block.
  text: string;
  hash: string; // cache key part (section 9)
}

export interface WorkContext {
  title: string;
  fandoms: string[];
  relationships: string[];
  characters: string[];
  rating?: string; // 'Explicit' etc.
  summary?: string; // only when the reader turned the summary setting on
}

export interface GlossaryHit {
  source: string;
  target: string | null; // null = KEEP ORIGINAL
  // Set by the glossary matcher; machine translation protects names and keeps.
  kind?: 'name' | 'term' | 'keep';
  caseSensitive?: boolean;
}

// What a batch holds: chapter text (the default) or AO3 tags, one tag per segment
// (design 11.1). LLM adapters pick the system prompt by it; the others ignore it.
// 'results': titles and summaries of works in AO3 listings (search results and lists).
// 'comments': a reader's comment, or part of a long one.
export type BatchPurpose = 'chapter' | 'tags' | 'results' | 'comments';

export interface BatchRequest {
  segments: Segment[];
  target: TargetLang;
  work: WorkContext;
  terms: GlossaryHit[]; // step 2; empty in step 1
  previous: { source: string; translation: string }[]; // 0-2 segments before the batch
  instructions?: string; // the reader's extra instructions (section 12)
  signal: AbortSignal;
  purpose?: BatchPurpose; // 'chapter' when absent
}

export interface Usage {
  inputTokens?: number;
  cachedInputTokens?: number; // cache reads
  cacheWriteTokens?: number; // Anthropic cache creation
  outputTokens?: number;
  billedChars?: number; // machine translation
}

export type BatchFinish = 'complete' | 'truncated' | 'refused' | 'filtered';

export interface BatchResult {
  // Validated translations by segment index; may be partial. A segment missing here
  // is retried by the caller (6.2 step 4).
  translations: Map<number, string>;
  finish: BatchFinish;
  model: string;
  usage?: Usage;
  // For 'refused' / 'filtered': the provider's reason, redacted, for the reader.
  reason?: string;
}

export type AdapterKind =
  | 'openai-compatible'
  | 'anthropic'
  | 'deepl'
  | 'google-v2'
  | 'microsoft'
  | 'niutrans'
  | 'on-device';

export interface TestResult {
  sample: string; // the translated sample text
  ms: number;
  usage?: Usage;
}

export interface TranslationAdapter {
  readonly kind: AdapterKind;
  readonly model: string;
  translateBatch(req: BatchRequest): Promise<BatchResult>;
  // Translates TEST_SAMPLE (prompt.ts) into `target` to check key, model and host.
  test(target: TargetLang, signal: AbortSignal): Promise<TestResult>;
  listModels?(signal: AbortSignal): Promise<string[]>;
}

export type ErrorKind =
  | 'auth' // 401/403: wrong or revoked key, no permission
  | 'payment' // no balance, billing problem, spend limit reached
  | 'quota' // a free allowance is used up until `resetAt` (4.4)
  | 'rate_limit' // slow down; `retryAfterMs` when the provider said
  | 'overloaded' // 5xx, Anthropic 529
  | 'bad_request'
  | 'not_found' // wrong model or path
  | 'context_length'
  | 'refusal' // the model declined
  | 'content_filter' // the provider's moderation blocked input or output
  | 'bad_output' // a reply that could not be read at all
  | 'network'
  | 'timeout'
  | 'aborted';

export interface TranslationErrorInit {
  status?: number;
  retryAfterMs?: number;
  resetAt?: number; // epoch ms; for 'quota'
  code?: string; // the provider's own error code, e.g. '403001', 'rate_limit_error'
  providerMessage?: string; // must already be redacted (http.ts redact)
}

export class TranslationError extends Error {
  readonly kind: ErrorKind;
  readonly status?: number;
  readonly retryAfterMs?: number;
  readonly resetAt?: number;
  readonly code?: string;
  readonly providerMessage?: string;

  constructor(kind: ErrorKind, init: TranslationErrorInit = {}) {
    super(init.status ? `${kind} (${init.status})` : kind);
    this.name = 'TranslationError';
    this.kind = kind;
    this.status = init.status;
    this.retryAfterMs = init.retryAfterMs;
    this.resetAt = init.resetAt;
    this.code = init.code;
    this.providerMessage = init.providerMessage;
  }
}

export function isTranslationError(e: unknown): e is TranslationError {
  return e instanceof TranslationError;
}

// OpenAI's code, and what Gemini says: neither the key nor the account is at fault.
export function isRegionError(e: TranslationError): boolean {
  return e.code === 'unsupported_country_region_territory' || /location is not supported/i.test(e.providerMessage ?? '');
}

// ---------------------------------------------------------------------------
// Presets (design section 4.1). Data only; see presets/providers.json.

export type PresetGroup = 'on-device' | 'free' | 'china' | 'international' | 'mt' | 'local' | 'custom';

export interface Price {
  currency: 'USD' | 'CNY';
  unit: '1M tokens' | '1M characters';
  input?: number;
  cachedInput?: number;
  output?: number;
  perChar?: number; // machine translation, per `unit`
  note?: string;
  read: string; // date the price was read, YYYY-MM-DD
}

export interface FreeAllowance {
  unit: 'neurons' | 'requests' | 'tokens' | 'characters';
  perDay?: number;
  perMonth?: number;
  // 'daily-utc' resets at 00:00 UTC; 'monthly' when the provider does not say when
  // in the month it resets; 'once' for a one-time allowance that never resets;
  // 'unknown' when the provider documents no reset. Only 'daily-utc' yields a
  // resetAt; for the others the scheduler waits for the reader to resume.
  resets: 'daily-utc' | 'monthly' | 'once' | 'unknown';
}

export interface ModelInfo {
  id: string;
  recommended?: boolean;
  free?: boolean; // this model is the free one in a preset that also has paid models
  context?: number;
  reasoning: 'off' | 'minimal' | 'forced';
  reasoningOverhead?: number | null;
  price?: Price;
  // Neurons per 1M input and output tokens, for a free allowance counted in neurons
  // (Cloudflare): how much of it a chapter uses (design 10).
  neurons?: { input: number; output: number };
  // Request fields for this model only, merged over request.extraBody.
  extraBody?: Record<string, unknown>;
  // Anthropic only: thinking / effort for this model (5.3).
  anthropic?: {
    effort?: 'low' | 'medium' | 'high';
    thinking?: { type: 'disabled' } | { type: 'between_tools' } | { type: 'adaptive' };
  };
  // Omit `temperature` for this model even if the preset sends one.
  noTemperature?: boolean;
}

// One documented provider error signal and what it means. All given fields must match.
export interface ErrorSignal {
  kind: ErrorKind;
  status?: number;
  code?: string; // compared with the error code/type fields in the body, as strings
  contains?: string; // case-insensitive substring of the response body text
  header?: string; // a response header that must be present (e.g. a daily-limit header)
}

export interface ConfigField {
  name: string; // key in ProviderConfig.values, e.g. 'accountId', 'region'
  label: string; // English label; the UI translates it
  required: boolean;
  pattern: string; // regular expression (anchored) the value must match
  secret?: false; // never true: secrets go to the keychain, not here
}

export interface Preset {
  id: string;
  name: string;
  group: PresetGroup;
  kind: AdapterKind;
  baseUrl: string; // may contain {field} placeholders filled from ProviderConfig.values
  altBaseUrls?: { label: string; baseUrl: string }[];
  chatPath?: string; // OpenAI-compatible
  modelsPath?: string | null;
  auth: { header: string; prefix: string };
  extraHeaders?: Record<string, string>;
  fields?: ConfigField[];
  keyUrl: string | null;
  docsUrl: string;
  request?: {
    maxTokensField?: 'max_tokens' | 'max_completion_tokens';
    systemRole?: 'system' | 'developer';
    temperature?: number | null; // null = do not send
    extraBody?: Record<string, unknown>;
  };
  response?: { cachedInputPath?: string };
  limits: Limits;
  models: ModelInfo[];
  freeModelsOnly?: boolean; // every listed model is free
  free?: FreeAllowance;
  freeTextModel?: boolean; // the reader may type any model id
  filtersExplicit: boolean; // "filters explicit content" badge (4.2, 4.4)
  errors: ErrorSignal[]; // provider-specific signals, checked before the default mapping
  targetCodes?: Partial<Record<TargetLang, string>>; // machine translation
  notices: string[]; // data use and other notes shown in setup
  recommendOrder: number; // position in setup (4.4); lower first
}

export interface Limits {
  concurrency: number;
  rpm: number;
  batchSegments: number;
  batchChars: number;
}

// The reader's saved configuration (section 12), without the key.
export interface ProviderConfig {
  id: string;
  presetId: string;
  baseUrl?: string; // override; editing it clears the stored key (item 5)
  model: string;
  values?: Record<string, string>; // ConfigField values
  extraHeaders?: Record<string, string>;
  temperature?: number | null;
  limits?: Partial<Limits>;
  instructions?: string; // appended to the system prompt (BatchRequest.instructions)
  allowCellular?: boolean; // on this phone: the language download may use mobile data
}

export interface AdapterDeps {
  fetch: typeof fetch;
  getKey: () => Promise<string>; // reads the keychain; never cached by an adapter
  now?: () => number;
  // The OnDeviceTranslation native module (onDeviceNative.ts); only the 'on-device'
  // adapter uses it. Injected so the registry and tests never import react-native.
  onDevice?: OnDeviceNative | null;
}

// ---------------------------------------------------------------------------
// On-device translation (design 4.4 "On this phone"). The native module's methods;
// every promise rejects with a `code` such as 'E_NOT_INSTALLED' (onDevice.ts maps
// them to TranslationError).

export type OnDeviceEngine = 'apple' | 'mlkit' | 'none';

export interface OnDeviceInfo {
  engine: OnDeviceEngine;
  highFidelity: boolean; // iOS 26.4+: the 'high-fidelity' model can be used
}

export type OnDeviceStatus = 'installed' | 'downloadable' | 'unsupported';

export interface OnDeviceNative {
  getInfo(): Promise<OnDeviceInfo>;
  getStatus(target: string, model: string): Promise<OnDeviceStatus>;
  // The only call that may download a language or show system UI.
  prepare(target: string, model: string, options: { allowCellular: boolean }): Promise<void>;
  // Same length and order as `texts`; null for an item that failed on its own.
  // Never downloads: rejects E_NOT_INSTALLED instead.
  translate(requestId: string, texts: string[], target: string, model: string): Promise<(string | null)[]>;
  cancel(requestId: string): Promise<void>;
  deleteModel(target: string): Promise<void>;
}
