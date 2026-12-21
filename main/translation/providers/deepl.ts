// DeepL adapter (translation design, sections 5.4 and 6.3).
//
// POST /v2/translate with JSON {text: [...], source_lang, target_lang, tag_handling:
// 'html', context}. Keys ending in ':fx' belong to the free plan and its host
// (api-free.deepl.com); every other key goes to api.deepl.com. Results come back in
// request order and are mapped by position.

import { testBatchRequest } from '../prompt';
import { hostOf, joinUrl, resolveBaseUrl } from './http';
import {
  collectMtTranslations,
  mtHeaders,
  mtPost,
  mtTargetCode,
  readMtKey,
  segmentPlainText,
  segmentToMtHtml,
} from './mtText';
import {
  AdapterDeps,
  BatchRequest,
  BatchResult,
  ErrorSignal,
  Preset,
  ProviderConfig,
  TargetLang,
  TestResult,
  TranslationAdapter,
  TranslationError,
} from './types';

const FREE_HOST = 'api-free.deepl.com';
const PAID_HOST = 'api.deepl.com';

const DEFAULT_TARGET_CODES: Record<TargetLang, string> = {
  'zh-Hans': 'ZH-HANS',
  'zh-Hant': 'ZH-HANT',
};

// DeepL's documented statuses (best-practices/error-handling), used after the
// preset's own signals: 456 = the plan's character quota is used up (never retry);
// 403 = bad key; 413 = request too large (split instead); 429 / 529 = slow down /
// overloaded, retry with backoff; 400 = bad parameters (never 'context_length': DeepL
// has no context window, though its messages may name its `context` parameter).
// Statuses not listed here (404, 408, 5xx) are mapped by status alone in mtPost.
const DEEPL_DEFAULT_SIGNALS: ErrorSignal[] = [
  { kind: 'quota', status: 456 },
  { kind: 'auth', status: 401 },
  { kind: 'auth', status: 403 },
  { kind: 'bad_request', status: 400 },
  { kind: 'context_length', status: 413 }, // too large: the caller splits the batch
  { kind: 'rate_limit', status: 429 },
  { kind: 'overloaded', status: 529 },
];

// The translate endpoint for this key. `base` is resolveBaseUrl's result, checked
// before the key is read. A base URL on one of DeepL's two hosts is moved to the host
// the key belongs to (':fx' = free); any other (overridden) host is kept as is. The
// base may be the bare host, end in /v2, or already be the full /v2/translate.
function deeplEndpoint(base: string, key: string): string {
  let url = base;
  const host = hostOf(url);
  if (host === FREE_HOST || host === PAID_HOST) {
    const wanted = key.endsWith(':fx') ? FREE_HOST : PAID_HOST;
    // Only the host name: an explicit port stays, as it is in the URL the key is bound to.
    url = url.replace(/^https:\/\/[^/:]+/, `https://${wanted}`);
  }
  if (/\/v2\/translate$/i.test(url)) return url;
  if (/\/v2$/i.test(url)) return joinUrl(url, 'translate');
  return joinUrl(url, 'v2/translate');
}

// Characters DeepL bills: source code points, tags not counted with tag_handling (5.4).
function billedSourceChars(texts: string[]): number {
  return texts.reduce((n, t) => n + Array.from(segmentPlainText(t).replace(/\n/g, '')).length, 0);
}

export function createDeepLAdapter(
  preset: Preset,
  config: ProviderConfig,
  deps: AdapterDeps,
): TranslationAdapter {
  const model = config.model || preset.models[0]?.id || 'deepl';

  async function translateBatch(req: BatchRequest): Promise<BatchResult> {
    if (!req.segments.length) {
      return { translations: new Map(), finish: 'complete', model, usage: { billedChars: 0 } };
    }
    const targetCode = mtTargetCode(preset, req.target, DEFAULT_TARGET_CODES);
    const base = resolveBaseUrl(preset, config);
    const key = await readMtKey(deps, req.signal);
    const url = deeplEndpoint(base, key);

    const body: Record<string, unknown> = {
      text: req.segments.map(s => segmentToMtHtml(s.text, req.terms, req.target)),
      source_lang: 'EN',
      target_lang: targetCode,
      tag_handling: 'html',
    };
    // The segment just before the batch, as plain text; not translated, not billed.
    const prev = req.previous.length ? req.previous[req.previous.length - 1] : undefined;
    const context = prev ? segmentPlainText(prev.source).trim() : '';
    if (context) body.context = context;

    const headers = mtHeaders(preset, config.extraHeaders, {
      'Content-Type': 'application/json',
      Authorization: `DeepL-Auth-Key ${key}`,
    });

    const reply = await mtPost({
      preset,
      defaultSignals: DEEPL_DEFAULT_SIGNALS,
      url,
      headers,
      body: JSON.stringify(body),
      signal: req.signal,
      key,
      deps,
      extraHeaders: config.extraHeaders,
    });

    const list = (reply.body as { translations?: unknown } | null)?.translations;
    if (!Array.isArray(list)) {
      throw new TranslationError('bad_output', { providerMessage: 'The reply has no translations' });
    }
    const texts = list.map(t => (t && typeof t === 'object' ? (t as { text?: unknown }).text : undefined));
    return {
      translations: collectMtTranslations(req.segments, texts, req.target, req.purpose),
      finish: 'complete',
      model,
      usage: { billedChars: billedSourceChars(req.segments.map(s => s.text)) },
    };
  }

  async function test(target: TargetLang, signal: AbortSignal): Promise<TestResult> {
    const now = deps.now ?? Date.now;
    const started = now();
    const result = await translateBatch(testBatchRequest(target, signal));
    const sample = result.translations.get(0);
    if (sample === undefined) {
      throw new TranslationError('bad_output', { providerMessage: 'The test sample came back without a usable translation' });
    }
    return { sample, ms: now() - started, usage: result.usage };
  }

  return { kind: 'deepl', model, translateBatch, test };
}
