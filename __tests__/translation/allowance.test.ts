// Free allowances (design 4.4, 10): the counting period, what an estimate would use and
// what recorded calls used, in neurons, tokens, requests and characters.
import { allowanceNeed, allowanceUsed, allowanceWindow, formatShare } from '../../main/translation/allowance';
import type { UsageTotals } from '../../main/translation/cache';
import { estimateChapter, type ChapterEstimate } from '../../main/translation/estimate';
import { pricingFor } from '../../main/translation/pricing';
import { PRESETS } from '../../main/translation/providers/presets';

const LIMITS = { batchChars: 2500, batchSegments: 10 };
const cloudflare = PRESETS.find(p => p.id === 'cloudflare')!;
const microsoft = PRESETS.find(p => p.id === 'microsoft')!;

function totals(over: Partial<UsageTotals>): UsageTotals {
  return {
    providerId: 'cloudflare',
    model: '@cf/zai-org/glm-4.7-flash',
    calls: 0,
    sourceChars: 0,
    inputTokens: 0,
    cachedInputTokens: 0,
    cacheWriteTokens: 0,
    outputTokens: 0,
    billedChars: 0,
    ...over,
  };
}

describe('allowanceWindow', () => {
  const now = new Date(Date.UTC(2026, 11, 21, 7, 30));

  test('a daily allowance counts from 00:00 UTC today', () => {
    expect(allowanceWindow(cloudflare.free, now)).toEqual({
      unit: 'neurons',
      limit: 10000,
      period: 'day',
      since: Date.UTC(2026, 11, 21),
      resets: 'daily-utc',
    });
  });

  test('a monthly allowance counts from the first of the month in UTC', () => {
    expect(allowanceWindow(microsoft.free, now)).toMatchObject({ unit: 'characters', limit: 2_000_000, period: 'month', since: Date.UTC(2026, 11, 1) });
  });

  test('a one-time allowance counts from the start; none, or no positive limit, is null', () => {
    expect(allowanceWindow({ unit: 'tokens', perMonth: 5000, resets: 'once' }, now)).toMatchObject({ period: 'once', since: 0, limit: 5000 });
    expect(allowanceWindow(undefined, now)).toBeNull();
    expect(allowanceWindow({ unit: 'tokens', perDay: 0, resets: 'unknown' }, now)).toBeNull();
  });

  test('both limits: the daily one', () => {
    expect(allowanceWindow({ unit: 'requests', perDay: 100, perMonth: 1000, resets: 'unknown' }, now)).toMatchObject({ period: 'day', limit: 100 });
  });
});

describe('allowanceNeed', () => {
  const glm = cloudflare.models.find(m => m.id === '@cf/zai-org/glm-4.7-flash')!;

  test('neurons from the model rates and the token estimate', () => {
    const e = estimateChapter({
      chars: 4200,
      segments: 5,
      pricing: pricingFor('cloudflare', glm.id),
      limits: LIMITS,
      overheadTokens: 0,
      outputRatio: 0.5,
    });
    // 1000 input tokens, 2100 output tokens
    expect(allowanceNeed('neurons', e, glm)).toBeCloseTo((1000 * 5500 + 2100 * 36400) / 1e6, 9);
    expect(allowanceNeed('tokens', e, glm)).toBe(3100);
    expect(allowanceNeed('requests', e, glm)).toBe(2);
    expect(allowanceNeed('characters', e, glm)).toBeNull();
    expect(allowanceNeed('neurons', e, { ...glm, neurons: undefined })).toBeNull();
  });

  test('characters from a machine-translation estimate; nothing from free or unknown', () => {
    const e = estimateChapter({ chars: 12000, segments: 40, pricing: pricingFor('microsoft', 'default'), limits: LIMITS });
    expect(allowanceNeed('characters', e, undefined)).toBe(12000);
    expect(allowanceNeed('neurons', e, undefined)).toBeNull();
    for (const kind of ['free', 'unknown', 'unpriced'] as const) {
      expect(allowanceNeed('tokens', { kind } as ChapterEstimate, undefined)).toBeNull();
    }
  });
});

describe('allowanceUsed', () => {
  test('neurons per model at its own rates; other providers and unlisted models count nothing', () => {
    const rows = [
      totals({ inputTokens: 1_000_000, outputTokens: 100_000, calls: 7 }),
      totals({ model: '@cf/google/gemma-4-26b-a4b-it', inputTokens: 100_000, outputTokens: 0, calls: 1 }),
      totals({ model: '@cf/gone/model', inputTokens: 5_000_000, outputTokens: 5_000_000, calls: 3 }),
      totals({ providerId: 'groq', inputTokens: 9_000_000, calls: 99 }),
    ];
    expect(allowanceUsed('neurons', rows, cloudflare)).toBeCloseTo(5500 + 3640 + 909.1, 6);
    expect(allowanceUsed('requests', rows, cloudflare)).toBe(11);
    expect(allowanceUsed('tokens', rows, cloudflare)).toBe(11_200_000);
  });

  test('characters: billed when recorded, else source characters', () => {
    const rows = [
      totals({ providerId: 'microsoft', model: 'default', sourceChars: 1000, billedChars: 1300 }),
      totals({ providerId: 'microsoft', model: 'default', sourceChars: 500, billedChars: 0 }),
    ];
    expect(allowanceUsed('characters', rows, microsoft)).toBe(1800);
    expect(allowanceUsed('characters', [], microsoft)).toBe(0);
  });
});

test('formatShare', () => {
  expect([formatShare(0, 100), formatShare(0.5, 100), formatShare(1, 100), formatShare(12.4, 100), formatShare(340, 100)]).toEqual([
    '0',
    '<1',
    '1',
    '12',
    '340',
  ]);
  expect(formatShare(5, 0)).toBe('0');
});
