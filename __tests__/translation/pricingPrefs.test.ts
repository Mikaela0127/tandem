// Shared pieces of item 8: list prices and usage cost (pricing.ts), the cost threshold
// in the reader preferences (readerPrefs.ts).
import { pricingFor, usageCost } from '../../main/translation/pricing';
import { DEFAULT_COST_THRESHOLD, parseReaderPrefs } from '../../main/translation/readerPrefs';
import type { Price } from '../../main/translation/providers/types';

const zero = { inputTokens: 0, cachedInputTokens: 0, cacheWriteTokens: 0, outputTokens: 0, billedChars: 0, sourceChars: 0 };
const tokens: Price = { currency: 'USD', unit: '1M tokens', input: 1, cachedInput: 0.1, output: 4, read: '2026-12-19' };

describe('pricingFor', () => {
  test('finds a preset model and its price; custom and unknown have none', () => {
    const groq = pricingFor('groq', 'openai/gpt-oss-120b');
    expect(groq?.price?.currency).toBe('USD');
    expect(groq?.free).toBe(false);
    expect(pricingFor('on-device', 'default')?.free).toBe(true);
    expect(pricingFor('custom:abc', 'x')).toBeNull();
    expect(pricingFor('nope', 'x')).toBeNull();
    expect(pricingFor('groq', 'unknown-model')?.price).toBeUndefined();
  });
});

describe('usageCost', () => {
  test('OpenAI-compatible: prompt tokens include cache reads', () => {
    const u = { ...zero, inputTokens: 1_000_000, cachedInputTokens: 400_000, outputTokens: 500_000 };
    // 600k * 1 + 400k * 0.1 + 500k * 4 = 0.6 + 0.04 + 2.0
    expect(usageCost(u, tokens, 'openai-compatible')).toBeCloseTo(2.64, 10);
  });

  test('Anthropic: input excludes cache reads and writes; writes cost 1.25x input', () => {
    const u = { ...zero, inputTokens: 600_000, cachedInputTokens: 400_000, cacheWriteTokens: 200_000, outputTokens: 500_000 };
    // 0.6 + 0.04 + 0.25 + 2.0
    expect(usageCost(u, tokens, 'anthropic')).toBeCloseTo(2.89, 10);
  });

  test('no cached price: cache reads at the input price', () => {
    const u = { ...zero, inputTokens: 1_000_000, cachedInputTokens: 1_000_000 };
    expect(usageCost(u, { ...tokens, cachedInput: undefined }, 'openai-compatible')).toBeCloseTo(1, 10);
  });

  test('machine translation: billed characters, else source characters', () => {
    const mt: Price = { currency: 'USD', unit: '1M characters', perChar: 10, read: '2026-12-19' };
    expect(usageCost({ ...zero, billedChars: 200_000, sourceChars: 1 }, mt, 'microsoft')).toBeCloseTo(2, 10);
    expect(usageCost({ ...zero, sourceChars: 100_000 }, mt, 'microsoft')).toBeCloseTo(1, 10);
    expect(usageCost({ ...zero, sourceChars: 100_000 }, { ...mt, perChar: undefined }, 'deepl')).toBeNull();
  });

  test('no price, or a token price without input or output, is unknown', () => {
    expect(usageCost({ ...zero, inputTokens: 5 }, undefined, 'openai-compatible')).toBeNull();
    expect(usageCost({ ...zero, inputTokens: 5 }, { ...tokens, output: undefined }, 'openai-compatible')).toBeNull();
  });
});

describe('cost threshold preference', () => {
  test('defaults, valid values kept, invalid ones dropped', () => {
    expect(parseReaderPrefs(null).costThreshold).toEqual(DEFAULT_COST_THRESHOLD);
    expect(parseReaderPrefs(null).monthlyBudget).toEqual({ USD: 0, CNY: 0 });
    expect(parseReaderPrefs(JSON.stringify({ monthlyBudget: { USD: 30, CNY: 'x' } })).monthlyBudget).toEqual({ USD: 30, CNY: 0 });
    const prefs = parseReaderPrefs(JSON.stringify({ costThreshold: { USD: 0.5, CNY: -1 } }));
    expect(prefs.costThreshold).toEqual({ USD: 0.5, CNY: 0.7 });
    expect(parseReaderPrefs(JSON.stringify({ costThreshold: { USD: 1e9, CNY: 'x' } })).costThreshold).toEqual(DEFAULT_COST_THRESHOLD);
    expect(parseReaderPrefs(JSON.stringify({ costThreshold: { USD: 0 } })).costThreshold.USD).toBe(0);
  });
});

describe('translate tags preference (design 11.1, decision D4)', () => {
  test('off unless saved as true', () => {
    expect(parseReaderPrefs(null).translateTags).toBe(false);
    expect(parseReaderPrefs('not json').translateTags).toBe(false);
    expect(parseReaderPrefs(JSON.stringify({ translateTags: 'yes' })).translateTags).toBe(false);
    expect(parseReaderPrefs(JSON.stringify({ translateTags: 1 })).translateTags).toBe(false);
    expect(parseReaderPrefs(JSON.stringify({ translateTags: true, mode: 'original' }))).toMatchObject({
      translateTags: true,
      mode: 'original',
    });
  });
});
