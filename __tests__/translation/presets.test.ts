import rawPresets from '../../main/translation/presets/providers.json';
import { errorFromResponse, nextUtcMidnight, resolveBaseUrl } from '../../main/translation/providers/http';
import { PRESETS, validatePreset } from '../../main/translation/providers/presets';
import { checkConfig } from '../../main/translation/providers/registry';
import { Preset, ProviderConfig, TranslationError } from '../../main/translation/providers/types';

const NOW = Date.UTC(2026, 11, 20, 15, 30, 0);

const byId = (id: string): Preset => {
  const p = PRESETS.find(x => x.id === id);
  if (!p) throw new Error(`no preset ${id}`);
  return p;
};

const headers = (h: Record<string, string> = {}) => {
  const lower = Object.fromEntries(Object.entries(h).map(([k, v]) => [k.toLowerCase(), v]));
  return { get: (n: string) => lower[n.toLowerCase()] ?? null };
};

function mapError(id: string, status: number, body: unknown, h?: Record<string, string>): TranslationError {
  return errorFromResponse({
    preset: byId(id),
    status,
    bodyText: typeof body === 'string' ? body : JSON.stringify(body),
    headers: headers(h),
    secrets: ['sk-test-secret-value-123456'],
    now: NOW,
  });
}

// A minimal valid preset to mutate in the negative tests.
const base = (): Record<string, any> => ({
  id: 'example',
  name: 'Example',
  group: 'international',
  kind: 'openai-compatible',
  baseUrl: 'https://api.example.com/v1',
  chatPath: '/chat/completions',
  modelsPath: '/models',
  auth: { header: 'Authorization', prefix: 'Bearer ' },
  keyUrl: null,
  docsUrl: 'https://docs.example.com/',
  request: { maxTokensField: 'max_tokens', systemRole: 'system', temperature: 0.3 },
  limits: { concurrency: 2, rpm: 60, batchSegments: 10, batchChars: 2500 },
  models: [
    {
      id: 'model-a',
      recommended: true,
      reasoning: 'off',
      price: { currency: 'USD', unit: '1M tokens', input: 0.1, output: 0.2, read: '2026-12-19' },
    },
  ],
  filtersExplicit: false,
  errors: [],
  notices: [],
  recommendOrder: 1,
});

const mtBase = (): Record<string, any> => {
  const p = base();
  delete p.request;
  delete p.chatPath;
  return {
    ...p,
    kind: 'deepl',
    group: 'mt',
    auth: { header: 'Authorization', prefix: 'DeepL-Auth-Key ' },
    models: [{ id: 'default', recommended: true, reasoning: 'off' }],
    targetCodes: { 'zh-Hans': 'ZH-HANS', 'zh-Hant': 'ZH-HANT' },
  };
};

describe('shipped presets', () => {
  it('PRESETS is the JSON file', () => {
    expect(PRESETS).toBe(rawPresets);
    expect(Array.isArray(PRESETS)).toBe(true);
  });

  it.each(PRESETS.map(p => [p.id, p] as const))('%s passes validatePreset', (_id, p) => {
    expect(validatePreset(p)).toEqual([]);
  });

  it('ships the step 1 presets of 4.4', () => {
    expect(PRESETS.map(p => p.id).sort()).toEqual(
      ['claude', 'cloudflare', 'custom', 'deepl', 'deepseek', 'gemini', 'groq', 'microsoft', 'niutrans', 'on-device', 'openai', 'qwen', 'zhipu'].sort(),
    );
  });

  it('has unique ids and unique setup positions', () => {
    const ids = PRESETS.map(p => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    const orders = PRESETS.map(p => p.recommendOrder);
    expect(new Set(orders).size).toBe(orders.length);
  });

  it('orders setup as 4.4: free unfiltered, then paid unfiltered, then filtering, custom last', () => {
    const order = [...PRESETS].sort((a, b) => a.recommendOrder - b.recommendOrder).map(p => p.id);
    // On this phone first: no account, no key, nothing sent (item 4).
    expect(order.slice(0, 4)).toEqual(['on-device', 'cloudflare', 'groq', 'microsoft']);
    expect(order[order.length - 1]).toBe('custom');
    const rest = PRESETS.filter(p => p.group !== 'custom');
    const maxUnfiltered = Math.max(...rest.filter(p => !p.filtersExplicit).map(p => p.recommendOrder));
    const minFiltered = Math.min(...rest.filter(p => p.filtersExplicit).map(p => p.recommendOrder));
    expect(maxUnfiltered).toBeLessThan(minFiltered);
    // Among the filtering ones, the free options come first (Zhipu, NiuTrans).
    const filtering = order.filter(id => byId(id).filtersExplicit);
    expect(filtering.slice(0, 2)).toEqual(['zhipu', 'niutrans']);
    // Paid machine translation after the paid LLMs without a filter (section 12, step 2).
    expect(byId('deepl').recommendOrder).toBeGreaterThan(byId('gemini').recommendOrder);
  });

  it('marks the mainland Chinese platforms as filtering explicit content', () => {
    for (const id of ['zhipu', 'niutrans', 'deepseek', 'qwen']) expect(byId(id).filtersExplicit).toBe(true);
    for (const id of ['on-device', 'cloudflare', 'groq', 'microsoft', 'openai', 'claude', 'gemini', 'deepl', 'custom']) {
      expect(byId(id).filtersExplicit).toBe(false);
    }
  });

  it('every free option says what is free', () => {
    for (const p of PRESETS.filter(x => x.group === 'free')) {
      const said = p.free !== undefined || p.freeModelsOnly === true || p.models.some(m => m.free === true) || p.notices.some(n => /free/i.test(n));
      expect(said).toBe(true);
    }
    expect(byId('cloudflare').free).toEqual({ unit: 'neurons', perDay: 10000, resets: 'daily-utc' });
    expect(byId('microsoft').free).toEqual({ unit: 'characters', perMonth: 2000000, resets: 'monthly' });
    expect(byId('zhipu').models.find(m => m.id === 'glm-4.7-flash')?.free).toBe(true);
    expect(byId('zhipu').models.find(m => m.id === 'glm-4.7-flashx')?.free).toBeUndefined();
  });

  it('recommends the models named in the design', () => {
    const rec = (id: string) => byId(id).models.find(m => m.recommended)?.id;
    expect(rec('cloudflare')).toBe('@cf/zai-org/glm-4.7-flash');
    expect(rec('groq')).toBe('openai/gpt-oss-120b');
    expect(rec('zhipu')).toBe('glm-4.7-flash');
    expect(rec('deepseek')).toBe('deepseek-flash');
    expect(rec('qwen')).toBe('qwen3.7-flash');
    expect(rec('openai')).toBe('gpt-6-luna');
    expect(rec('claude')).toBe('claude-haiku-5-5');
    expect(rec('gemini')).toBe('gemini-3.1-flash-lite');
    expect(byId('claude').models.map(m => m.id)).toContain('claude-sonnet-5-5');
    expect(byId('custom').models).toEqual([]);
    expect(byId('custom').freeTextModel).toBe(true);
  });

  it('turns reasoning off the way each vendor documents', () => {
    expect(byId('deepseek').request?.extraBody).toEqual({ thinking: { type: 'disabled' } });
    expect(byId('qwen').request?.extraBody).toEqual({ enable_thinking: false });
    expect(byId('zhipu').request?.extraBody).toMatchObject({ thinking: { type: 'disabled' } });
    expect(byId('openai').request).toMatchObject({
      maxTokensField: 'max_completion_tokens',
      systemRole: 'developer',
      extraBody: { reasoning_effort: 'none', store: false },
    });
    expect(byId('gemini').request?.temperature).toBeNull();
    expect(byId('gemini').models[0].noTemperature).toBe(true);
    expect(byId('claude').request).toBeUndefined();
    expect(byId('claude').models[0].anthropic).toEqual({ effort: 'low' });
    expect(byId('claude').models[1].anthropic).toEqual({ thinking: { type: 'between_tools' } });
  });

  it('gives Qwen both regions, the Singapore one as an alternative', () => {
    const q = byId('qwen');
    expect(q.baseUrl).toBe('https://dashscope.aliyuncs.com/compatible-mode/v1');
    expect(q.altBaseUrls).toEqual([
      { label: 'Singapore (international)', baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1' },
    ]);
  });

  it('keeps keyUrl null or https, and null for Custom', () => {
    for (const p of PRESETS) {
      if (p.keyUrl !== null) expect(p.keyUrl).toMatch(/^https:\/\//);
    }
    expect(byId('custom').keyUrl).toBeNull();
    expect(byId('custom').baseUrl).toBe('');
  });

  it('every price carries the date it was read', () => {
    for (const p of PRESETS) for (const m of p.models) if (m.price) expect(m.price.read).toMatch(/^2026-12-(19|20)$/);
  });

  it('machine translation presets have both target codes', () => {
    expect(byId('deepl').targetCodes).toEqual({ 'zh-Hans': 'ZH-HANS', 'zh-Hant': 'ZH-HANT' });
    expect(byId('microsoft').targetCodes).toEqual({ 'zh-Hans': 'zh-Hans', 'zh-Hant': 'zh-Hant' });
    expect(byId('niutrans').targetCodes).toEqual({ 'zh-Hans': 'zh', 'zh-Hant': 'cht' });
  });

  it('On this phone: no host, no key, no price, Apple and ML Kit models', () => {
    const p = byId('on-device');
    expect(p).toMatchObject({
      name: 'On this phone',
      group: 'on-device',
      kind: 'on-device',
      baseUrl: '',
      auth: { header: '', prefix: '' },
      keyUrl: null,
      docsUrl: 'https://developer.apple.com/documentation/translation',
      limits: { concurrency: 1, rpm: 120, batchSegments: 20, batchChars: 5000 },
      filtersExplicit: false,
      errors: [],
    });
    expect(p.models.map(m => m.id)).toEqual(['default', 'high-fidelity']);
    expect(p.models.find(m => m.recommended)?.id).toBe('default');
    expect(p.models.some(m => m.price)).toBe(false);
    for (const k of ['request', 'fields', 'targetCodes', 'altBaseUrls', 'extraHeaders'] as const) expect(p[k]).toBeUndefined();
    expect(p.recommendOrder).toBeLessThan(Math.min(...PRESETS.filter(x => x.id !== 'on-device').map(x => x.recommendOrder)));
    const said = p.notices.join(' ');
    expect(said).toMatch(/nothing is sent/i);
    expect(said).toMatch(/no account or key/i);
    expect(said).toMatch(/iOS 18/);
    expect(said).toMatch(/30 MB/);
    expect(said).toMatch(/Wi-Fi/);
    expect(said).toMatch(/usage metrics/i);
    expect(said).toMatch(/iOS 26\.4/);
  });

  it('NiuTrans sends its key in the body, not a header', () => {
    expect(byId('niutrans').auth).toEqual({ header: '', prefix: '' });
  });

  it('every field pattern compiles and accepts a real value', () => {
    const samples: Record<string, string> = { accountId: '0123456789abcdef0123456789ABCDEF', region: 'eastasia' };
    for (const p of PRESETS) {
      for (const f of p.fields ?? []) {
        const re = new RegExp(`^(?:${f.pattern})$`);
        expect(re.test(samples[f.name])).toBe(true);
        expect(re.test('../evil')).toBe(false);
        expect(re.test('')).toBe(false);
      }
    }
  });
});

describe('every shipped preset is usable through the registry', () => {
  // Sample values for each preset's fields, and a base URL for Custom.
  const sampleConfig = (p: Preset): ProviderConfig => ({
    id: 'c',
    presetId: p.id,
    model: p.models.find(m => m.recommended)?.id ?? 'any-model',
    values: Object.fromEntries((p.fields ?? []).map(f => [f.name, f.name === 'accountId' ? '0123456789abcdef0123456789abcdef' : 'eastasia'])),
    ...(p.baseUrl === '' && p.kind !== 'on-device' ? { baseUrl: 'https://llm.example.org/v1' } : {}),
  });
  it.each(PRESETS.map(p => [p.id, p] as const))(
    '%s passes checkConfig with its recommended model',
    (_id, p) => {
      expect(checkConfig(sampleConfig(p))).toEqual([]);
    },
  );
});

describe('base URLs resolve through http.ts', () => {
  const cfg = (presetId: string, over: Partial<ProviderConfig> = {}): ProviderConfig => ({
    id: 'c',
    presetId,
    model: 'm',
    ...over,
  });

  it('every network preset except Custom resolves to an https URL without config', () => {
    for (const p of PRESETS.filter(x => x.id !== 'custom' && x.id !== 'cloudflare' && x.kind !== 'on-device')) {
      expect(resolveBaseUrl(p, cfg(p.id))).toMatch(/^https:\/\/[a-z0-9.-]+/);
      for (const alt of p.altBaseUrls ?? []) {
        expect(resolveBaseUrl(p, cfg(p.id, { baseUrl: alt.baseUrl }))).toMatch(/^https:\/\//);
      }
    }
  });

  it('Cloudflare fills the account id and refuses a missing or bad one', () => {
    const p = byId('cloudflare');
    const id = '0123456789abcdef0123456789abcdef';
    expect(resolveBaseUrl(p, cfg('cloudflare', { values: { accountId: id } }))).toBe(
      `https://api.cloudflare.com/client/v4/accounts/${id}/ai/v1`,
    );
    expect(() => resolveBaseUrl(p, cfg('cloudflare'))).toThrow(TranslationError);
    expect(() => resolveBaseUrl(p, cfg('cloudflare', { values: { accountId: 'evil.com/x' } }))).toThrow(TranslationError);
  });

  it('Custom has no base URL until the reader gives one', () => {
    const p = byId('custom');
    expect(() => resolveBaseUrl(p, cfg('custom'))).toThrow(TranslationError);
    expect(resolveBaseUrl(p, cfg('custom', { baseUrl: 'https://llm.example.org/v1' }))).toBe('https://llm.example.org/v1');
  });

  it('Gemini keeps its documented trailing slash harmlessly', () => {
    expect(resolveBaseUrl(byId('gemini'), cfg('gemini'))).toBe('https://generativelanguage.googleapis.com/v1beta/openai');
  });
});

describe('vendor error signals map to the right ErrorKind', () => {
  it('Cloudflare: daily neurons used up is quota until 00:00 UTC; capacity is overloaded', () => {
    const quota = mapError('cloudflare', 429, {
      success: false,
      errors: [{ code: 3036, message: 'AiError: Account limited: you have used up your daily free allocation of 10,000 neurons' }],
    });
    expect(quota.kind).toBe('quota');
    expect(quota.resetAt).toBe(nextUtcMidnight(NOW));
    expect(quota.resetAt).toBe(Date.UTC(2026, 11, 21));
    expect(mapError('cloudflare', 429, { errors: [{ code: 3040, message: 'Capacity temporarily exceeded' }] }).kind).toBe('overloaded');
    expect(mapError('cloudflare', 403, { errors: [{ code: 5035, message: 'requires Workers Paid' }] }).kind).toBe('payment');
    expect(mapError('cloudflare', 400, { errors: [{ code: 5007, message: 'No such model' }] }).kind).toBe('not_found');
    // A plain 429 without a known code stays a rate limit.
    expect(mapError('cloudflare', 429, { errors: [{ code: 9999, message: 'slow down' }] }).kind).toBe('rate_limit');
  });

  it('Groq: per-day limits are quota, per-minute limits are rate limits, 498 is overloaded', () => {
    const msg = (unit: string) => ({
      error: {
        message: `Rate limit reached for model \`openai/gpt-oss-120b\` in organization \`org_x\` service tier \`on_demand\` on ${unit}: Limit 100, Used 100, Requested 1.`,
        type: 'requests',
        code: 'rate_limit_exceeded',
      },
    });
    expect(mapError('groq', 429, msg('requests per day (RPD)'), { 'retry-after': '600' }).kind).toBe('quota');
    expect(mapError('groq', 429, msg('tokens per day (TPD)')).kind).toBe('quota');
    const rpm = mapError('groq', 429, msg('requests per minute (RPM)'), { 'retry-after': '7' });
    expect(rpm.kind).toBe('rate_limit');
    expect(rpm.retryAfterMs).toBe(7000);
    expect(mapError('groq', 498, { error: { message: 'flex tier capacity exceeded' } }).kind).toBe('overloaded');
  });

  // Groq's free-plan error bodies end with an upgrade line that links its billing page;
  // the word "billing" must not turn a per-minute limit into 'payment'.
  const UPSELL = 'Need more tokens? Upgrade to Dev Tier today at https://console.groq.com/settings/billing';
  const groqBody = (text: string) => ({ error: { message: text, type: 'tokens', code: 'rate_limit_exceeded' } });

  it('Groq: real per-minute 429 bodies (with the billing upsell) are rate limits', () => {
    const tpm = mapError(
      'groq',
      429,
      groqBody(
        `Rate limit reached for model \`openai/gpt-oss-120b\` in organization \`org_01abc\` service tier \`on_demand\` on tokens per minute (TPM): Limit 8000, Used 6245, Requested 2410. Please try again in 4.913s. ${UPSELL}`,
      ),
      { 'retry-after': '5' },
    );
    expect(tpm.kind).toBe('rate_limit');
    expect(tpm.retryAfterMs).toBe(5000);
    const rpm = groqBody(
      `Rate limit reached for model \`openai/gpt-oss-120b\` in organization \`org_01abc\` service tier \`on_demand\` on requests per minute (RPM): Limit 10, Used 10, Requested 1. Please try again in 6s. ${UPSELL}`,
    );
    expect(mapError('groq', 429, { error: { ...rpm.error, type: 'requests' } }).kind).toBe('rate_limit');
  });

  it('Groq: real per-day 429 bodies (with the upsell) are still quota', () => {
    const tpd = groqBody(
      `Rate limit reached for model \`openai/gpt-oss-120b\` in organization \`org_01abc\` service tier \`on_demand\` on tokens per day (TPD): Limit 200000, Used 199850, Requested 2100. Please try again in 15m7.2s. ${UPSELL}`,
    );
    expect(mapError('groq', 429, tpd).kind).toBe('quota');
  });

  it('Groq: 413 "request too large ... tokens per minute" asks for smaller batches, not payment', () => {
    const e = mapError(
      'groq',
      413,
      groqBody(
        `Request too large for model \`openai/gpt-oss-120b\` in organization \`org_01abc\` service tier \`on_demand\` on tokens per minute (TPM): Limit 8000, Requested 9133, please reduce your message size and try again. ${UPSELL}`,
      ),
    );
    expect(e.kind).toBe('context_length');
  });

  it('Groq: prices are Developer-plan prices, so the preset does not claim every model is free', () => {
    expect(byId('groq').freeModelsOnly).toBeUndefined();
    expect(byId('groq').notices.some(n => /free plan/i.test(n))).toBe(true);
  });

  it('Microsoft: six-digit codes', () => {
    const q = mapError('microsoft', 403, { error: { code: 403001, message: "The operation isn't allowed because the subscription exceeded its free quota." } });
    expect(q.kind).toBe('quota');
    expect(q.code).toBe('403001');
    expect(q.resetAt).toBeUndefined(); // monthly: the reset day is not known
    expect(mapError('microsoft', 401, { error: { code: 401000, message: 'credentials missing' } }).kind).toBe('auth');
    expect(mapError('microsoft', 401, { error: { code: 401015, message: 'Speech credentials' } }).kind).toBe('auth');
    expect(mapError('microsoft', 403, { error: { code: 403000, message: 'not allowed' } }).kind).toBe('auth');
    expect(mapError('microsoft', 429, { error: { code: 429001, message: 'limits' } }).kind).toBe('rate_limit');
    expect(mapError('microsoft', 400, { error: { code: 400050, message: 'too long' } }).kind).toBe('bad_request');
  });

  it('Zhipu: 1301 moderation, 1113 arrears, 1302 rate, 1305 busy, 1308/1310 usage caps', () => {
    const z = (status: number, code: string) => mapError('zhipu', status, { error: { code, message: 'x' } }).kind;
    expect(z(400, '1301')).toBe('content_filter');
    expect(z(429, '1113')).toBe('payment');
    expect(z(429, '1302')).toBe('rate_limit');
    expect(z(429, '1305')).toBe('overloaded');
    expect(z(429, '1308')).toBe('quota');
    expect(z(429, '1310')).toBe('quota');
    expect(z(400, '1261')).toBe('context_length');
    expect(z(400, '1211')).toBe('not_found');
    expect(z(401, '1000')).toBe('auth');
  });

  it('DeepSeek: a moderation block is content_filter, not a queue-stopping bad_request', () => {
    expect(
      mapError('deepseek', 400, { error: { message: 'Content Exists Risk', type: 'invalid_request_error', code: 'invalid_request_error' } }).kind,
    ).toBe('content_filter');
    expect(mapError('deepseek', 400, { error: { message: 'Invalid max_tokens value', type: 'invalid_request_error' } }).kind).toBe('bad_request');
    expect(mapError('deepseek', 402, { error: { message: 'Insufficient Balance' } }).kind).toBe('payment');
  });

  it('Qwen: moderation, arrears, and its TPM "insufficient_quota" is a rate limit, not billing', () => {
    expect(
      mapError('qwen', 400, { error: { code: 'data_inspection_failed', message: 'Input or output data may contain inappropriate content.', type: 'data_inspection_failed' } }).kind,
    ).toBe('content_filter');
    expect(mapError('qwen', 400, { code: 'DataInspectionFailed', message: 'Input data may contain inappropriate content.' }).kind).toBe('content_filter');
    expect(mapError('qwen', 400, { error: { code: 'Arrearage', type: 'Arrearage', message: 'Access denied, please make sure your account is in good standing.' } }).kind).toBe('payment');
    expect(mapError('qwen', 403, { error: { code: 'AllocationQuota.FreeTierOnly', message: 'The free tier of the model has been exhausted.' } }).kind).toBe('payment');
    expect(
      mapError('qwen', 429, { error: { code: 'insufficient_quota', message: 'Allocated quota exceeded, please increase your quota limit.', type: 'insufficient_quota' } }).kind,
    ).toBe('rate_limit');
    expect(mapError('qwen', 429, { error: { code: 'Throttling.RateQuota', message: 'You have exceeded your request limit.' } }).kind).toBe('rate_limit');
    expect(mapError('qwen', 401, { error: { code: 'invalid_api_key', message: 'Incorrect API key provided.' } }).kind).toBe('auth');
  });

  it('OpenAI: billing 429s are payment, plain 429 is a rate limit', () => {
    for (const code of ['credit_balance_exhausted', 'organization_spend_limit_exceeded', 'project_spend_limit_exceeded', 'api_key_spend_limit_exceeded']) {
      expect(mapError('openai', 429, { error: { message: 'x', type: 'insufficient_quota', code } }).kind).toBe('payment');
    }
    expect(mapError('openai', 429, { error: { message: 'You exceeded your current quota', type: 'insufficient_quota', code: null } }).kind).toBe('payment');
    expect(mapError('openai', 429, { error: { message: 'Rate limit reached for requests', type: 'requests', code: 'rate_limit_exceeded' } }).kind).toBe(
      'rate_limit',
    );
  });

  it('Gemini: blocked content, prepay, billing precondition and daily quota', () => {
    expect(mapError('gemini', 400, { error: { code: 'prohibited_content', message: 'blocked' } }).kind).toBe('content_filter');
    expect(mapError('gemini', 400, { error: { code: 'safety', message: 'blocked' } }).kind).toBe('content_filter');
    expect(mapError('gemini', 400, [{ error: { code: 400, message: 'PROHIBITED_CONTENT', status: 'INVALID_ARGUMENT' } }]).kind).toBe('content_filter');
    expect(mapError('gemini', 402, { error: { code: 'payment_required', message: 'Prepay credit depleted' } }).kind).toBe('payment');
    expect(mapError('gemini', 400, { error: { code: 'failed_precondition', message: 'billing disabled' } }).kind).toBe('payment');
    expect(mapError('gemini', 429, { error: { code: 'quota_exceeded', message: 'daily quota' } }).kind).toBe('quota');
    expect(mapError('gemini', 429, { error: { code: 'rate_limit_exceeded', message: 'per-minute' } }).kind).toBe('rate_limit');
  });

  // Google's usual 429 text names billing; it must stay a rate limit.
  const GOOGLE_429 =
    'You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://ai.google.dev/gemini-api/docs/rate-limits.';

  it('Gemini: real 429 rate-limit bodies (mentioning billing) are rate limits, not payment', () => {
    expect(mapError('gemini', 429, { error: { code: 'rate_limit_exceeded', message: GOOGLE_429 } }).kind).toBe('rate_limit');
    expect(mapError('gemini', 429, [{ error: { code: 429, message: GOOGLE_429, status: 'RESOURCE_EXHAUSTED' } }]).kind).toBe('rate_limit');
    expect(mapError('gemini', 429, { error: { code: 429, message: GOOGLE_429, status: 'RESOURCE_EXHAUSTED' } }).kind).toBe('rate_limit');
    // The documented daily-quota code still wins.
    expect(mapError('gemini', 429, { error: { code: 'quota_exceeded', message: GOOGLE_429 } }).kind).toBe('quota');
  });

  it('DeepL: 456 is quota, 413 is context_length, 403 is auth', () => {
    expect(mapError('deepl', 456, { message: 'Quota exceeded' }).kind).toBe('quota');
    expect(mapError('deepl', 413, { message: 'Request Entity Too Large' }).kind).toBe('context_length');
    expect(mapError('deepl', 403, { message: 'Wrong key' }).kind).toBe('auth');
  });

  it('Claude: spend limit and billing are payment', () => {
    expect(
      mapError('claude', 429, {
        type: 'error',
        error: { type: 'rate_limit_error', message: 'spend limit', details: { error_code: 'enforced_spend_limit_reached' } },
      }).kind,
    ).toBe('payment');
    expect(mapError('claude', 402, { type: 'error', error: { type: 'billing_error', message: 'x' } }).kind).toBe('payment');
    expect(mapError('claude', 429, { type: 'error', error: { type: 'rate_limit_error', message: 'x' } }).kind).toBe('rate_limit');
  });

  it('DeepSeek: 402 insufficient balance is payment', () => {
    expect(mapError('deepseek', 402, { error: { message: 'Insufficient Balance', type: 'unknown_error' } }).kind).toBe('payment');
  });

  it('NiuTrans: documented body codes', () => {
    // The HTTP status of a NiuTrans error is not documented; the code decides.
    const n = (code: string) => mapError('niutrans', 400, { error_code: code, error_msg: 'x' }).kind;
    expect(n('13001')).toBe('quota');
    expect(n('13002')).toBe('auth');
    expect(n('13003')).toBe('content_filter');
    expect(n('10001')).toBe('rate_limit');
  });

  it('redacts the key from the provider message', () => {
    const e = mapError('openai', 401, { error: { message: 'Incorrect API key provided: sk-test-secret-value-123456' } });
    expect(e.providerMessage).not.toContain('sk-test-secret-value-123456');
  });
});

describe('validatePreset rejects bad presets', () => {
  const problems = (mutate: (p: Record<string, any>) => void, make = base) => {
    const p = make();
    mutate(p);
    return validatePreset(p);
  };
  const expectProblem = (mutate: (p: Record<string, any>) => void, re: RegExp, make = base) => {
    const found = problems(mutate, make);
    expect(found.some(s => re.test(s))).toBe(true);
  };

  it('accepts the minimal fixtures', () => {
    expect(validatePreset(base())).toEqual([]);
    expect(validatePreset(mtBase())).toEqual([]);
  });

  it('rejects non-objects', () => {
    for (const v of [null, undefined, 'x', 3, []]) expect(validatePreset(v)).toEqual(['preset must be an object']);
  });

  it('rejects unknown fields (catches typos such as the old "moderation" key)', () => {
    expectProblem(p => (p.moderation = []), /unknown field moderation/);
    expectProblem(p => (p.models[0].recomended = true), /unknown field recomended/);
    expectProblem(p => (p.errors = [{ kind: 'auth', status: 401, cod: 'x' }]), /unknown field cod/);
  });

  it('checks id, name, group and kind', () => {
    expectProblem(p => (p.id = 'Bad Id'), /^id /);
    expectProblem(p => (p.name = ' '), /name is required/);
    expectProblem(p => (p.group = 'cheap'), /unknown group/);
    expectProblem(p => (p.kind = 'openai'), /unknown kind/);
  });

  it('requires an https base URL with no credentials, query or IP host', () => {
    for (const url of [
      'http://api.example.com/v1',
      'https://user:pw@api.example.com',
      'https://api.example.com/v1?key=x',
      'https://127.0.0.1/v1',
      'https://api.example.com/v1#x',
      'ftp://api.example.com',
    ]) {
      expectProblem(p => (p.baseUrl = url), /baseUrl must be https/);
    }
  });

  it('allows an empty base URL only for Custom', () => {
    expectProblem(p => (p.baseUrl = ''), /baseUrl is empty/);
    expect(
      problems(p => {
        p.baseUrl = '';
        p.group = 'custom';
        p.models = [];
        p.freeTextModel = true;
        p.docsUrl = '';
      }),
    ).toEqual([]);
  });

  it('requires a required field for every placeholder', () => {
    expectProblem(p => (p.baseUrl = 'https://api.example.com/accounts/{accountId}/v1'), /placeholder \{accountId\} has no field/);
    expectProblem(p => {
      p.baseUrl = 'https://api.example.com/accounts/{accountId}/v1';
      p.fields = [{ name: 'accountId', label: 'Account', required: false, pattern: '[0-9a-f]{32}' }];
    }, /must be a required field/);
    expect(
      problems(p => {
        p.baseUrl = 'https://api.example.com/accounts/{accountId}/v1';
        p.fields = [{ name: 'accountId', label: 'Account', required: true, pattern: '[0-9a-f]{32}' }];
      }),
    ).toEqual([]);
    expectProblem(p => (p.baseUrl = 'https://api.example.com/{x/v1'), /malformed placeholder|baseUrl must be https/);
  });

  it('checks alternative base URLs', () => {
    expectProblem(p => (p.altBaseUrls = [{ label: 'EU', baseUrl: 'http://eu.example.com' }]), /altBaseUrls\[0\]/);
    expectProblem(p => (p.altBaseUrls = [{ label: '', baseUrl: 'https://eu.example.com' }]), /altBaseUrls\[0\]/);
  });

  it('checks field definitions', () => {
    expectProblem(p => (p.fields = [{ name: 'region', label: 'Region', required: false, pattern: '[a-z' }]), /pattern must be a valid regular expression/);
    expectProblem(p => (p.fields = [{ name: 'token', label: 'Token', required: true, pattern: '.+', secret: true }]), /secrets belong in the keychain/);
    expectProblem(
      p =>
        (p.fields = [
          { name: 'a', label: 'A', required: true, pattern: 'x' },
          { name: 'a', label: 'A', required: true, pattern: 'x' },
        ]),
      /duplicate name a/,
    );
  });

  it('checks paths and auth', () => {
    expectProblem(p => delete p.chatPath, /chatPath must be a path/);
    expectProblem(p => (p.chatPath = 'chat/completions'), /chatPath must be a path/);
    expectProblem(p => (p.modelsPath = 'https://other.example.com/models'), /modelsPath/);
    expectProblem(p => (p.auth = { header: 'Bad Header', prefix: 'Bearer ' }), /auth.header/);
    expectProblem(p => (p.auth = { header: 'Authorization', prefix: 'Bearer \r\nX: y' }), /auth.prefix/);
    expectProblem(p => (p.auth = { header: 'Authorization' }), /auth must be/);
    expectProblem(p => (p.chatPath = '/translate'), /chatPath is only used/, mtBase);
  });

  it('on-device presets have no base URL, key, price, request options or fields', () => {
    const od = (): Record<string, any> => ({
      id: 'on-device',
      name: 'On this phone',
      group: 'on-device',
      kind: 'on-device',
      baseUrl: '',
      auth: { header: '', prefix: '' },
      keyUrl: null,
      docsUrl: 'https://developer.apple.com/documentation/translation',
      limits: { concurrency: 1, rpm: 120, batchSegments: 20, batchChars: 5000 },
      models: [
        { id: 'default', recommended: true, reasoning: 'off' },
        { id: 'high-fidelity', reasoning: 'off' },
      ],
      filtersExplicit: false,
      errors: [],
      notices: ['Nothing is sent.'],
      recommendOrder: 5,
    });
    expect(validatePreset(od())).toEqual([]);
    expectProblem(p => (p.baseUrl = 'https://api.example.com'), /on-device presets have no base URL/, od);
    expectProblem(p => (p.auth = { header: 'Authorization', prefix: 'Bearer ' }), /use no key: auth must be empty/, od);
    expectProblem(p => (p.keyUrl = 'https://example.com/keys'), /keyUrl must be null/, od);
    expectProblem(
      p => (p.models[0].price = { currency: 'USD', unit: '1M characters', perChar: 1, read: '2026-12-20' }),
      /on-device translation has no price/,
      od,
    );
    expectProblem(p => (p.request = { temperature: 0.3 }), /request options are not used by on-device/, od);
    expectProblem(p => (p.fields = [{ name: 'region', label: 'Region', required: false, pattern: '[a-z]+' }]), /fields is not used/, od);
    expectProblem(p => (p.altBaseUrls = [{ label: 'X', baseUrl: 'https://x.example.com' }]), /altBaseUrls is not used/, od);
    expectProblem(p => (p.extraHeaders = { 'X-Title': 'x' }), /extraHeaders is not used/, od);
    expectProblem(p => (p.targetCodes = { 'zh-Hans': 'zh', 'zh-Hant': 'zh' }), /only for machine translation/, od);
    expectProblem(p => (p.group = 'free'), /on-device kind and the on-device group/, od);
    expectProblem(p => (p.group = 'on-device'), /on-device kind and the on-device group/);
  });

  it('niutrans must not name an auth header', () => {
    const niu = () => ({ ...mtBase(), kind: 'niutrans', auth: { header: '', prefix: '' }, targetCodes: { 'zh-Hans': 'zh', 'zh-Hant': 'cht' } });
    expect(validatePreset(niu())).toEqual([]);
    expectProblem(p => (p.auth = { header: 'apikey', prefix: '' }), /niutrans sends the key in the body/, niu);
    expectProblem(p => (p.auth = { header: '', prefix: '' }), /auth.header/);
  });

  it('refuses extra headers that would carry a key', () => {
    expectProblem(p => (p.extraHeaders = { Authorization: 'Bearer x' }), /extraHeaders: Authorization/);
    expectProblem(p => (p.extraHeaders = { 'X-API-Key': 'x' }), /extraHeaders: X-API-Key/);
    expectProblem(p => (p.extraHeaders = { 'X-Title': 'a\nb' }), /single-line/);
    expect(problems(p => (p.extraHeaders = { 'X-Title': 'AO3 reader' }))).toEqual([]);
  });

  it('checks key and docs pages', () => {
    expectProblem(p => (p.keyUrl = 'http://example.com/keys'), /keyUrl/);
    expectProblem(p => (p.keyUrl = 'javascript:alert(1)'), /keyUrl/);
    expectProblem(p => (p.keyUrl = ''), /keyUrl/);
    expectProblem(p => (p.docsUrl = ''), /docsUrl/);
    expect(problems(p => (p.keyUrl = 'https://dash.example.com/?to=/:account/keys#top'))).toEqual([]);
  });

  it('checks request options', () => {
    expectProblem(p => delete p.request, /need request options/);
    expectProblem(p => (p.request.maxTokensField = 'max_output_tokens'), /maxTokensField/);
    expectProblem(p => (p.request.systemRole = 'user'), /systemRole/);
    expectProblem(p => (p.request.temperature = 3), /temperature/);
    expectProblem(p => (p.request.extraBody = 'x'), /extraBody/);
    expectProblem(p => (p.request = { temperature: 0.3 }), /request options are not used/, mtBase);
    expectProblem(p => (p.response = { cachedInputPath: 'usage..x' }), /cachedInputPath/);
  });

  it('checks limits', () => {
    expectProblem(p => (p.limits.concurrency = 0), /limits.concurrency/);
    expectProblem(p => (p.limits.rpm = 1.5), /limits.rpm/);
    expectProblem(p => (p.limits.batchSegments = 500), /limits.batchSegments/);
    expectProblem(p => (p.limits.batchChars = 50), /limits.batchChars/);
    expectProblem(p => delete p.limits, /limits is required/);
  });

  it('checks models', () => {
    expectProblem(p => (p.models = []), /no free-text model/);
    expectProblem(p => p.models.push({ ...p.models[0] }), /duplicate model id/);
    expectProblem(p => p.models.push({ id: 'model-b', recommended: true, reasoning: 'off' }), /exactly one model must be recommended \(found 2\)/);
    expectProblem(p => (p.models[0].recommended = false), /found 0/);
    expectProblem(p => (p.models[0].id = 'bad id with spaces'), /invalid model id/);
    expectProblem(p => (p.models[0].reasoning = 'none'), /reasoning must be/);
    expectProblem(p => (p.models[0].context = 10), /context/);
    expectProblem(p => (p.models[0].reasoningOverhead = 0.5), /reasoningOverhead/);
    expectProblem(p => (p.models[0].anthropic = { effort: 'low' }), /anthropic options on a openai-compatible preset/);
  });

  it('checks Anthropic model options', () => {
    const anth = () => {
      const p = base();
      delete p.request;
      delete p.chatPath;
      return { ...p, kind: 'anthropic', auth: { header: 'x-api-key', prefix: '' } };
    };
    expect(problems(p => (p.models[0].anthropic = { effort: 'low', thinking: { type: 'disabled' } }), anth)).toEqual([]);
    expectProblem(p => (p.models[0].anthropic = { effort: 'max' }), /anthropic.effort/, anth);
    expectProblem(p => (p.models[0].anthropic = { thinking: { type: 'enabled', budget_tokens: 1024 } }), /anthropic.thinking/, anth);
  });

  it('checks prices', () => {
    expectProblem(p => (p.models[0].price.read = '2026-02-30'), /price.read/);
    expectProblem(p => delete p.models[0].price.read, /price.read/);
    expectProblem(p => (p.models[0].price.currency = 'EUR'), /currency/);
    expectProblem(p => (p.models[0].price.unit = '1M characters'), /price.unit must be "1M tokens"/);
    expectProblem(p => (p.models[0].price.input = -1), /price.input/);
    expectProblem(p => (p.models[0].price = { currency: 'USD', unit: '1M tokens', perChar: 10, read: '2026-12-19' }), /perChar is for machine translation/);
    expectProblem(
      p => (p.models[0].price = { currency: 'USD', unit: '1M tokens', perChar: 10, read: '2026-12-19' }),
      /price.unit must be "1M characters"/,
      mtBase,
    );
  });

  it('checks neuron rates: every model of a free allowance in neurons has them, no other model does', () => {
    const inNeurons = (p: any) => {
      p.free = { unit: 'neurons', perDay: 10000, resets: 'daily-utc' };
      for (const m of p.models) m.neurons = { input: 5500, output: 36400 };
    };
    expect(problems(inNeurons)).toEqual([]);
    expectProblem(p => {
      inNeurons(p);
      delete p.models[0].neurons;
    }, /needs the model's neurons/);
    expectProblem(p => {
      inNeurons(p);
      p.models[0].neurons = { input: -1, output: 2 };
    }, /neurons needs input and output/);
    expectProblem(p => {
      inNeurons(p);
      p.models[0].neurons = { input: 1 };
    }, /neurons needs input and output/);
    expectProblem(p => (p.models[0].neurons = { input: 1, output: 2 }), /only for a free allowance in neurons/);
  });

  it('checks free allowances', () => {
    expect(problems(p => (p.free = { unit: 'requests', perDay: 100, resets: 'daily-utc' }))).toEqual([]);
    expectProblem(p => (p.free = { unit: 'credits', perDay: 100, resets: 'daily-utc' }), /free.unit/);
    expectProblem(p => (p.free = { unit: 'requests', resets: 'daily-utc' }), /perDay or perMonth/);
    expectProblem(p => (p.free = { unit: 'requests', perDay: 100, resets: '00:00 UTC' }), /free.resets/);
    expectProblem(p => (p.free = { unit: 'requests', perMonth: 100, resets: 'daily-utc' }), /resets daily but has no perDay/);
    expectProblem(p => (p.free = { unit: 'requests', perDay: -1, resets: 'daily-utc' }), /free.perDay/);
    expectProblem(p => (p.freeTextModel = true), /freeTextModel is only/, mtBase);
  });

  it('checks error signals', () => {
    expectProblem(p => (p.errors = [{ kind: 'quota_exceeded', status: 429 }]), /unknown kind/);
    expectProblem(p => (p.errors = [{ kind: 'quota' }]), /needs at least one of/);
    expectProblem(p => (p.errors = [{ kind: 'quota', status: 200 }]), /is a success/);
    expectProblem(p => (p.errors = [{ kind: 'quota', status: 999 }]), /HTTP status/);
    expectProblem(p => (p.errors = [{ kind: 'quota', code: 1308 }]), /code must be a non-empty string/);
    expectProblem(p => (p.errors = [{ kind: 'quota', contains: '' }]), /contains/);
    expectProblem(p => (p.errors = 'none'), /errors must be an array/);
  });

  it('checks target codes', () => {
    expectProblem(p => delete p.targetCodes, /need targetCodes/, mtBase);
    expectProblem(p => (p.targetCodes = { 'zh-Hans': 'ZH-HANS' }), /targetCodes.zh-Hant/, mtBase);
    expectProblem(p => (p.targetCodes = { 'zh-Hans': 'zh hans', 'zh-Hant': 'x' }), /targetCodes.zh-Hans/, mtBase);
    expectProblem(p => (p.targetCodes = { 'zh-Hans': 'zh', 'zh-Hant': 'cht' }), /only for machine translation/);
  });

  it('checks notices, filter badge and order', () => {
    expectProblem(p => (p.notices = ['ok', '']), /notices/);
    expectProblem(p => delete p.filtersExplicit, /filtersExplicit/);
    expectProblem(p => (p.recommendOrder = -1), /recommendOrder/);
    expectProblem(p => (p.recommendOrder = '1'), /recommendOrder/);
  });
});
