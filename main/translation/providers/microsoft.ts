// Microsoft Translator adapter, API v3.0 (translation design, sections 5.4 and 6.3).
//
// POST <base>/translate?api-version=3.0&from=en&to=<target>&textType=html with body
// [{Text}, ...]. The key goes in Ocp-Apim-Subscription-Key; regional and
// multi-service resources also need Ocp-Apim-Subscription-Region (config value
// 'region'), a Global resource does not. Results come back in request order and are
// mapped by position. The query string is built by hand: React Native's URL and
// URLSearchParams are loose polyfills.

import { testBatchRequest } from '../prompt';
import { joinUrl, resolveBaseUrl } from './http';
import { collectMtTranslations, mtHeaders, mtPost, mtTargetCode, readMtKey, segmentToMtHtml } from './mtText';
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

const DEFAULT_TARGET_CODES: Record<TargetLang, string> = {
  'zh-Hans': 'zh-Hans',
  'zh-Hant': 'zh-Hant',
};

// Azure region names (eastus, westeurope, global, ...).
const REGION = /^[A-Za-z0-9-]{1,64}$/;

// Microsoft's documented six-digit error codes (HTTP status + three digits), used
// after the preset's own signals. 403001 = the free tier's monthly quota is used up,
// which must not read as a bad key even though both are 403.
const MICROSOFT_DEFAULT_SIGNALS: ErrorSignal[] = [
  { kind: 'quota', code: '403001' },
  { kind: 'auth', code: '401000' },
  { kind: 'rate_limit', code: '429000' },
  { kind: 'rate_limit', code: '429001' },
  { kind: 'rate_limit', code: '429002' },
  { kind: 'rate_limit', code: '429003' },
  { kind: 'auth', status: 401 },
  { kind: 'auth', status: 403 },
  { kind: 'rate_limit', status: 429 },
  { kind: 'bad_request', status: 400 },
];

// <base>/translate, unless the base already ends in /translate. The Global host is
// https://api.cognitive.microsofttranslator.com; a custom domain is
// https://<name>.cognitiveservices.azure.com/translator/text/v3.0.
function microsoftEndpoint(preset: Preset, config: ProviderConfig, targetCode: string): string {
  const base = resolveBaseUrl(preset, config);
  const path = /\/translate$/i.test(base) ? base : joinUrl(base, 'translate');
  return `${path}?api-version=3.0&from=en&to=${encodeURIComponent(targetCode)}&textType=html`;
}

function meteredUsage(headers: { get(name: string): string | null }): number | undefined {
  const raw = headers.get('x-metered-usage');
  if (raw == null || !/^\s*\d+\s*$/.test(raw)) return undefined;
  return parseInt(raw, 10);
}

export function createMicrosoftAdapter(
  preset: Preset,
  config: ProviderConfig,
  deps: AdapterDeps,
): TranslationAdapter {
  const model = config.model || preset.models[0]?.id || 'microsoft';

  async function translateBatch(req: BatchRequest): Promise<BatchResult> {
    if (!req.segments.length) {
      return { translations: new Map(), finish: 'complete', model, usage: { billedChars: 0 } };
    }
    const targetCode = mtTargetCode(preset, req.target, DEFAULT_TARGET_CODES);
    const region = (config.values?.region ?? '').trim();
    if (region && !REGION.test(region)) {
      throw new TranslationError('bad_request', { providerMessage: 'Invalid region' });
    }
    const url = microsoftEndpoint(preset, config, targetCode);
    const key = await readMtKey(deps, req.signal);

    const texts = req.segments.map(s => segmentToMtHtml(s.text, req.terms, req.target));
    const own: Record<string, string> = {
      'Content-Type': 'application/json; charset=UTF-8',
      'Ocp-Apim-Subscription-Key': key,
    };
    if (region) own['Ocp-Apim-Subscription-Region'] = region;
    const headers = mtHeaders(preset, config.extraHeaders, own);

    const reply = await mtPost({
      preset,
      defaultSignals: MICROSOFT_DEFAULT_SIGNALS,
      url,
      headers,
      body: JSON.stringify(texts.map(Text => ({ Text }))),
      signal: req.signal,
      key,
      deps,
      extraHeaders: config.extraHeaders,
    });

    if (!Array.isArray(reply.body)) {
      throw new TranslationError('bad_output', { providerMessage: 'The reply has no translations' });
    }
    const out = reply.body.map(item => {
      const list = item && typeof item === 'object' ? (item as { translations?: unknown }).translations : undefined;
      const first = Array.isArray(list) ? list[0] : undefined;
      return first && typeof first === 'object' ? (first as { text?: unknown }).text : undefined;
    });
    // Every code point is billed, markup included, surrogate pairs as two (UTF-16
    // length); X-metered-usage is the provider's own count when it sends one.
    const sent = texts.reduce((n, t) => n + t.length, 0);
    return {
      translations: collectMtTranslations(req.segments, out, req.target, req.purpose),
      finish: 'complete',
      model,
      usage: { billedChars: meteredUsage(reply.headers) ?? sent },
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

  return { kind: 'microsoft', model, translateBatch, test };
}
