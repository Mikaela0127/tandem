// Per-chapter cost estimate (design 10): token formula, batches, reasoning overhead,
// caching, machine translation, free and unknown prices, the threshold, and formats.
import {
  CHARS_PER_TOKEN_EN,
  DEFAULT_OVERHEAD_TOKENS,
  batchOverheadTokens,
  calibratedOutputRatio,
  estimateChapter,
  estimateWork,
  estimateWorkJob,
  formatCount,
  formatMoney,
  formatMoneyRange,
  needsApproval,
  type ChapterEstimate,
  type TokenEstimate,
} from '../../main/translation/estimate';
import { pricingFor, type ModelPricing } from '../../main/translation/pricing';
import { DEFAULT_COST_THRESHOLD } from '../../main/translation/readerPrefs';
import { buildSystemParts } from '../../main/translation/prompt';
import type { Price } from '../../main/translation/providers/types';

const LIMITS = { batchChars: 2500, batchSegments: 10 };

function priced(e: ChapterEstimate): TokenEstimate {
  if (e.kind !== 'priced' || e.unit !== 'tokens') throw new Error(`not a token estimate: ${e.kind}`);
  return e;
}

// A preset model with its price replaced, for round numbers.
function withPrice(price: Partial<Price>, reasoning: 'off' | 'minimal' | 'forced' = 'off', reasoningOverhead?: number | null): ModelPricing {
  const base = pricingFor('deepseek', 'deepseek-flash')!;
  return {
    ...base,
    model: { ...base.model!, reasoning, reasoningOverhead },
    price: { currency: 'USD', unit: '1M tokens', read: '2026-12-20', ...price },
  };
}

describe('estimateChapter: language models', () => {
  test('source tokens are chars / 4.2, output 1.5 times that; input at the uncached price', () => {
    const e = priced(
      estimateChapter({ chars: 4200, segments: 5, pricing: pricingFor('deepseek', 'deepseek-flash'), limits: LIMITS, overheadTokens: 0 }),
    );
    expect(e).toMatchObject({ batches: 2, inputTokens: 1000, outputTokens: 1500, tokens: 2500, currency: 'USD', read: '2026-12-20' });
    // 1000 * 0.30 + 1500 * 1.20 per million
    expect(e.cost).toBeCloseTo(0.0021, 12);
    expect(e.low).toBeCloseTo(0.0021 * 0.7, 12);
    expect(e.high).toBeCloseTo(0.0021 * 1.3, 12);
    expect(e.rough).toBe(false);
  });

  test('every batch repeats the overhead; batches close at characters or segments', () => {
    const pricing = withPrice({ input: 1, output: 0 });
    const run = (chars: number, segments: number, overheadTokens?: number) =>
      priced(estimateChapter({ chars, segments, pricing, limits: LIMITS, overheadTokens }));
    expect(run(4200, 5, 500)).toMatchObject({ batches: 2, inputTokens: 2000 });
    expect(run(4200, 25, 500)).toMatchObject({ batches: 3, inputTokens: 2500 });
    expect(run(2500, 1, 0).batches).toBe(1);
    expect(run(2501, 1, 0).batches).toBe(2);
    expect(run(0, 0, 500)).toMatchObject({ batches: 0, tokens: 0, cost: 0 });
    // The default overhead is used when none is given.
    expect(run(4200, 5).inputTokens).toBe(1000 + 2 * DEFAULT_OVERHEAD_TOKENS);
  });

  test('the default overhead comes from the real system prompt', () => {
    const rules = buildSystemParts('zh-Hant', { title: '', fandoms: [], relationships: [], characters: [] }, { hasTerms: false }).rules;
    expect(DEFAULT_OVERHEAD_TOKENS).toBeGreaterThan(rules.length / CHARS_PER_TOKEN_EN);
    expect(DEFAULT_OVERHEAD_TOKENS).toBeLessThan(2000);
    const withInstructions = batchOverheadTokens({ instructions: 'x'.repeat(420) });
    expect(withInstructions - DEFAULT_OVERHEAD_TOKENS).toBeGreaterThanOrEqual(100);
    const work = { title: 'T', fandoms: [], relationships: [], characters: [] };
    expect(batchOverheadTokens({ work })).toBeLessThan(DEFAULT_OVERHEAD_TOKENS);
  });

  test('a model that always reasons doubles output by default and is rough', () => {
    const groq = priced(
      estimateChapter({ chars: 4200, segments: 1, pricing: pricingFor('groq', 'openai/gpt-oss-120b'), limits: LIMITS, overheadTokens: 0 }),
    );
    expect(groq).toMatchObject({ inputTokens: 1000, outputTokens: 3000, rough: true });
    expect(groq.cost).toBeCloseTo((1000 * 0.33 + 3000 * 0.71) / 1e6, 12);

    const given = priced(
      estimateChapter({ chars: 4200, segments: 1, pricing: withPrice({ input: 1, output: 1 }, 'forced', 3), limits: LIMITS, overheadTokens: 0 }),
    );
    expect(given).toMatchObject({ outputTokens: 4500, rough: true });

    // 'minimal' only when the preset gives a multiplier; never rough.
    const minimal = (o: number | null) =>
      priced(estimateChapter({ chars: 4200, segments: 1, pricing: withPrice({ input: 1, output: 1 }, 'minimal', o), limits: LIMITS, overheadTokens: 0 }));
    expect(minimal(null)).toMatchObject({ outputTokens: 1500, rough: false });
    expect(minimal(1.2)).toMatchObject({ outputTokens: 1800, rough: false });
  });

  test('caching may lower the price only when the price has a lower cached input', () => {
    const est = (pricing: ModelPricing | null) =>
      priced(estimateChapter({ chars: 4200, segments: 5, pricing, limits: LIMITS })).mayBeLowerWithCaching;
    expect(est(pricingFor('deepseek', 'deepseek-flash'))).toBe(true);
    expect(est(pricingFor('claude', 'claude-sonnet-5-5'))).toBe(true);
    expect(est(pricingFor('qwen', 'qwen3.7-flash'))).toBe(false);
    expect(est(withPrice({ input: 1, cachedInput: 1, output: 1 }))).toBe(false);
  });

  test('the currency is the price\'s', () => {
    const qwen = priced(estimateChapter({ chars: 4200, segments: 5, pricing: pricingFor('qwen', 'qwen3.7-flash'), limits: LIMITS }));
    expect(qwen.currency).toBe('CNY');
  });
});

describe('calibration', () => {
  const call = (sourceChars: number, outputTokens: number) => ({ sourceChars, outputTokens });

  test('needs five usable calls; the ratio is total output over total source characters', () => {
    expect(calibratedOutputRatio([])).toBeNull();
    expect(calibratedOutputRatio(Array.from({ length: 4 }, () => call(1000, 500)))).toBeNull();
    expect(calibratedOutputRatio([call(1000, 400), call(1000, 400), call(1000, 400), call(1000, 400), call(4000, 2400)])).toBeCloseTo(0.5, 12);
    // Rows without source characters, with a bad count or with no output do not count as calls.
    const bad = [call(0, 100), call(1000, NaN), call(-5, 1), call(1000, -1), call(1000, 0)];
    expect(calibratedOutputRatio([...bad, ...Array.from({ length: 4 }, () => call(1000, 300))])).toBeNull();
    expect(calibratedOutputRatio([...bad, ...Array.from({ length: 5 }, () => call(1000, 300))])).toBeCloseTo(0.3, 12);
  });

  test('a ratio a provider could not mean is clamped', () => {
    expect(calibratedOutputRatio(Array.from({ length: 5 }, () => call(100_000, 1)))).toBe(0.05);
    expect(calibratedOutputRatio(Array.from({ length: 5 }, () => call(10, 1_000_000)))).toBe(5);
  });

  test('calls with no output (filtered replies, providers that report zeros) do not pull the ratio down', () => {
    // Five zero-output rows alone are not a calibration.
    expect(calibratedOutputRatio(Array.from({ length: 5 }, () => call(1000, 0)))).toBeNull();
    const real = Array.from({ length: 5 }, () => call(1000, 400));
    const filtered = Array.from({ length: 5 }, () => call(1000, 0));
    expect(calibratedOutputRatio([...real, ...filtered])).toBeCloseTo(0.4, 12);
  });

  test('a calibrated ratio replaces the start ratio and the reasoning multiplier, and is no longer rough', () => {
    const pricing = withPrice({ input: 1, output: 2 }, 'forced', 3);
    const start = priced(estimateChapter({ chars: 4200, segments: 5, pricing, limits: LIMITS, overheadTokens: 0 }));
    expect(start).toMatchObject({ outputTokens: 4500, rough: true, calibrated: false });
    const measured = priced(
      estimateChapter({ chars: 4200, segments: 5, pricing, limits: LIMITS, overheadTokens: 0, outputRatio: 0.5 }),
    );
    expect(measured).toMatchObject({ inputTokens: 1000, outputTokens: 2100, rough: false, calibrated: true });
    expect(measured.cost).toBeCloseTo((1000 * 1 + 2100 * 2) / 1e6, 12);
    for (const outputRatio of [null, 0, NaN, -1]) {
      expect(priced(estimateChapter({ chars: 4200, segments: 5, pricing, limits: LIMITS, overheadTokens: 0, outputRatio }))).toMatchObject({
        outputTokens: 4500,
        calibrated: false,
      });
    }
  });

  test('the whole-work estimate passes the ratio on', () => {
    const w = estimateWork({ words: 1000, chapters: 2, done: 0, pricing: withPrice({ input: 1, output: 2 }), limits: LIMITS, outputRatio: 1 });
    expect(priced(w.estimate)).toMatchObject({ outputTokens: 5500, calibrated: true });
  });
});

describe('estimateChapter: machine translation, free, unknown', () => {
  test('machine translation: characters times the price per million', () => {
    const e = estimateChapter({ chars: 100_000, segments: 300, pricing: pricingFor('microsoft', 'default'), limits: LIMITS });
    expect(e).toMatchObject({ kind: 'priced', unit: 'characters', characters: 100_000, currency: 'USD', rough: false, mayBeLowerWithCaching: false });
    expect(e.kind === 'priced' && e.cost).toBeCloseTo(1, 12);
  });

  test('free models and on this phone are free', () => {
    expect(estimateChapter({ chars: 9000, segments: 9, pricing: pricingFor('on-device', 'default'), limits: LIMITS })).toEqual({ kind: 'free' });
    expect(estimateChapter({ chars: 9000, segments: 9, pricing: pricingFor('zhipu', 'glm-4.7-flash'), limits: LIMITS })).toEqual({ kind: 'free' });
  });

  test('unknown, never asks: custom providers and free-group presets without a price', () => {
    const est = (pricing: ModelPricing | null) => estimateChapter({ chars: 9000, segments: 9, pricing, limits: LIMITS }).kind;
    expect(est(pricingFor('custom:abc', 'my-model'))).toBe('unknown');
    expect(est(pricingFor('groq', 'not-listed'))).toBe('unknown');
    expect(est(pricingFor('niutrans', 'default'))).toBe('unknown');
  });

  test('unpriced, always asks: a paid preset with a typed model id or no usable price', () => {
    const est = (pricing: ModelPricing | null) => estimateChapter({ chars: 9000, segments: 9, pricing, limits: LIMITS });
    expect(est(pricingFor('claude', 'claude-opus-5-5')).kind).toBe('unpriced');
    expect(est(pricingFor('openai', 'not-listed')).kind).toBe('unpriced');
    // DeepL: a per-character price that is not published.
    expect(est(pricingFor('deepl', 'default')).kind).toBe('unpriced');
    expect(est(withPrice({ input: 1, output: undefined })).kind).toBe('unpriced');
    expect(est(withPrice({ unit: '1M characters', input: 1, output: 1 })).kind).toBe('unpriced');
    expect(needsApproval(est(pricingFor('claude', 'claude-opus-5-5')), { USD: 1000, CNY: 1000 })).toBe(true);
  });
});

describe('needsApproval', () => {
  const at = (cost: number, currency: 'USD' | 'CNY'): ChapterEstimate => ({
    kind: 'priced',
    unit: 'characters',
    characters: 1,
    cost,
    low: cost * 0.7,
    high: cost * 1.3,
    currency,
    read: '2026-12-20',
    rough: false,
    mayBeLowerWithCaching: false,
    freeTier: false,
  });

  test('compares the central cost with the threshold of its currency', () => {
    const threshold = { ...DEFAULT_COST_THRESHOLD };
    expect(needsApproval(at(0.2, 'USD'), threshold)).toBe(true);
    expect(needsApproval(at(0.2, 'CNY'), threshold)).toBe(false);
    expect(needsApproval(at(0.71, 'CNY'), threshold)).toBe(true);
    expect(needsApproval(at(0.1, 'USD'), threshold)).toBe(false); // equal is not above
    // The high end of the range alone does not ask.
    expect(needsApproval(at(0.09, 'USD'), threshold)).toBe(false);
    expect(needsApproval(at(0.01, 'USD'), { USD: 0, CNY: 0.7 })).toBe(true);
    expect(needsApproval(at(0, 'USD'), { USD: 0, CNY: 0.7 })).toBe(false);
  });

  test('free and unknown never ask; a missing threshold counts as zero', () => {
    expect(needsApproval({ kind: 'free' }, { USD: 0, CNY: 0 })).toBe(false);
    expect(needsApproval({ kind: 'unknown' }, { USD: 0, CNY: 0 })).toBe(false);
    expect(needsApproval(at(NaN, 'USD'), { USD: 1000, CNY: 1000 })).toBe(true);
    expect(needsApproval(at(0.01, 'CNY'), { USD: 1 })).toBe(true);
  });

  test('a typical chapter on a cheap model starts without asking; on a dearer one it asks', () => {
    const chapter = { chars: 28_000, segments: 60, limits: LIMITS };
    const cheap = estimateChapter({ ...chapter, pricing: pricingFor('deepseek', 'deepseek-flash') });
    const dear = estimateChapter({ ...chapter, pricing: pricingFor('claude', 'claude-sonnet-5-5') });
    expect(needsApproval(cheap, DEFAULT_COST_THRESHOLD)).toBe(false);
    expect(needsApproval(dear, DEFAULT_COST_THRESHOLD)).toBe(true);
  });

  test('free-plan presets are priced at their paid rate and ask above the threshold', () => {
    const chapter = { chars: 28_000, segments: 60, limits: LIMITS };
    for (const [preset, model] of [
      ['microsoft', 'default'],
      ['groq', 'openai/gpt-oss-120b'],
      ['cloudflare', '@cf/zai-org/glm-4.7-flash'],
    ]) {
      const e = estimateChapter({ ...chapter, pricing: pricingFor(preset, model) });
      expect(e).toMatchObject({ kind: 'priced', freeTier: true });
      // The reader's plan may be a paid one, so the threshold applies as for any preset.
      expect(needsApproval(e, { USD: 0, CNY: 0 })).toBe(true);
      expect(needsApproval(e, { USD: 1000, CNY: 1000 })).toBe(false);
    }
    // A paid preset keeps asking; Zhipu's free model is plain free.
    expect(pricingFor('deepseek', 'deepseek-flash')?.freeTier).toBe(false);
    expect(estimateChapter({ ...chapter, pricing: pricingFor('zhipu', 'glm-4.7-flash') }).kind).toBe('free');
  });
});

describe('formats', () => {
  test('formatMoney', () => {
    expect(formatMoney(0.35, 'USD')).toBe('US$0.35');
    expect(formatMoney(0.7, 'CNY')).toBe('¥0.70');
    expect(formatMoney(0.004, 'USD')).toBe('<US$0.01');
    expect(formatMoney(0.0099, 'CNY')).toBe('<¥0.01');
    expect(formatMoney(0.01, 'USD')).toBe('US$0.01');
    expect(formatMoney(0, 'USD')).toBe('US$0.00');
    expect(formatMoney(9.99, 'USD')).toBe('US$9.99');
    expect(formatMoney(9.996, 'USD')).toBe('US$10.0');
    expect(formatMoney(12.34, 'USD')).toBe('US$12.3');
    expect(formatMoney(99.96, 'USD')).toBe('US$100');
    expect(formatMoney(123.4, 'CNY')).toBe('¥123');
    expect(formatMoney(1234.5, 'USD')).toBe('US$1,235');
    expect(formatMoney(NaN, 'USD')).toBe('US$0.00');
    expect(formatMoney(-1, 'USD')).toBe('US$0.00');
  });

  test('formatMoneyRange', () => {
    expect(formatMoneyRange(0.35, 0.65, 'USD')).toBe('US$0.35–0.65');
    expect(formatMoneyRange(0.0168, 0.0312, 'USD')).toBe('US$0.02–0.03');
    expect(formatMoneyRange(0.49, 0.91, 'CNY')).toBe('¥0.49–0.91');
    expect(formatMoneyRange(8.5, 12.1, 'USD')).toBe('US$8.5–12.1');
    expect(formatMoneyRange(0.001, 0.004, 'USD')).toBe('<US$0.01');
    expect(formatMoneyRange(0.351, 0.354, 'USD')).toBe('US$0.35');
    expect(formatMoneyRange(0.65, 0.35, 'USD')).toBe('US$0.35–0.65');
  });

  test('formatCount', () => {
    expect(formatCount(0)).toBe('0');
    expect(formatCount(950)).toBe('950');
    expect(formatCount(999.4)).toBe('999');
    expect(formatCount(999.5)).toBe('1k');
    expect(formatCount(1000)).toBe('1k');
    expect(formatCount(1234)).toBe('1.2k');
    expect(formatCount(9949)).toBe('9.9k');
    expect(formatCount(9950)).toBe('10k');
    expect(formatCount(12_345)).toBe('12k');
    expect(formatCount(999_499)).toBe('999k');
    expect(formatCount(999_500)).toBe('1M');
    expect(formatCount(1_100_000)).toBe('1.1M');
    expect(formatCount(12_300_000)).toBe('12M');
    expect(formatCount(NaN)).toBe('0');
  });
});

describe('estimateWork', () => {
  test('spreads AO3 words over the chapters not yet translated', () => {
    const pricing = pricingFor('deepseek', 'deepseek-flash');
    const w = estimateWork({ words: 100_000, chapters: 10, done: 4, pricing, limits: LIMITS, overheadTokens: 0 });
    expect(w.chars).toBe(330_000);
    expect(w.chapters).toBe(6);
    // Each chapter: 55,000 characters, 184 paragraphs, 22 batches of 2,500 characters.
    const direct = estimateChapter({ chars: 330_000, segments: 6 * 184, batches: 6 * 22, pricing, limits: LIMITS, overheadTokens: 0 });
    expect(w.estimate).toEqual(direct);
  });

  test('counts batches per chapter: a batch never spans chapters', () => {
    const pricing = withPrice({ input: 1, output: 0 });
    // 100 drabbles of 100 words: one batch each, where 55,000 pooled characters would make 22.
    const drabbles = priced(estimateWork({ words: 10_000, chapters: 100, done: 0, pricing, limits: LIMITS, overheadTokens: 500 }).estimate);
    expect(drabbles.batches).toBe(100);
    expect(drabbles.inputTokens).toBe(Math.round(55_000 / CHARS_PER_TOKEN_EN + 100 * 500));
    // 20 chapters of 1,500 words: 8,250 characters each need 4 batches, 80 in all (66 pooled).
    expect(priced(estimateWork({ words: 30_000, chapters: 20, done: 0, pricing, limits: LIMITS }).estimate).batches).toBe(80);
    // No character limit: the segment limit closes batches, still per chapter (4 paragraphs each).
    const bySegments = estimateWork({ words: 600, chapters: 3, done: 0, pricing, limits: { batchChars: 0, batchSegments: 10 } });
    expect(priced(bySegments.estimate).batches).toBe(3);
  });

  test('estimateChapter takes a batch count when one is given', () => {
    const pricing = withPrice({ input: 1, output: 0 });
    const run = (batches?: number) => priced(estimateChapter({ chars: 4200, segments: 5, batches, pricing, limits: LIMITS, overheadTokens: 500 }));
    expect(run().batches).toBe(2);
    expect(run(7)).toMatchObject({ batches: 7, inputTokens: 1000 + 7 * 500 });
    expect(run(NaN).batches).toBe(0);
  });

  test('nothing left, bad numbers and free providers', () => {
    expect(estimateWork({ words: 5000, chapters: 3, done: 3, pricing: null, limits: LIMITS })).toMatchObject({ chars: 0, chapters: 0 });
    expect(estimateWork({ words: NaN, chapters: -1, done: 0, pricing: null, limits: LIMITS })).toMatchObject({ chars: 0, chapters: 0 });
    expect(estimateWork({ words: 5000, chapters: 2, done: 0, pricing: pricingFor('on-device', 'default'), limits: LIMITS }).estimate).toEqual({ kind: 'free' });
  });
});

describe('estimateWorkJob', () => {
  const pricing = pricingFor('deepseek', 'deepseek-flash');
  const base = { words: 30_000, chapters: 6, pricing, limits: LIMITS, overheadTokens: 0 };

  test('chapters left: the estimate for them, not a bound', () => {
    expect(estimateWorkJob({ ...base, done: 2 })).toEqual({ ...estimateWork({ ...base, done: 2 }), upperBound: false });
  });

  test('every chapter has some translation: the whole work, as an upper bound for checking again', () => {
    const job = estimateWorkJob({ ...base, done: 6 });
    const whole = estimateWork({ ...base, done: 0 });
    expect(job).toEqual({ chars: whole.chars, chapters: 0, estimate: whole.estimate, upperBound: true });
    expect(priced(job.estimate).cost).toBeGreaterThan(0);
    // A count of done chapters above the total is still "every chapter".
    expect(estimateWorkJob({ ...base, done: 9 })).toMatchObject({ chapters: 0, upperBound: true, chars: whole.chars });
  });

  test('no chapters at all: nothing to bound', () => {
    expect(estimateWorkJob({ ...base, chapters: 0, done: 0 })).toMatchObject({ chars: 0, chapters: 0, upperBound: false });
  });
});
