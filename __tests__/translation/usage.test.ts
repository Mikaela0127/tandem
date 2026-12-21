// Usage screen data (design 10, "Afterwards"): month bounds, rows and list-price costs,
// the formatters and the cost threshold parser (usage.ts).
//
// Jest gives each test file a copy of process.env, so TZ cannot be changed here; the
// month tests check local-time invariants that hold in any zone, and DST months are
// exercised whenever the machine's zone has DST.
import { nodeDb } from './helpers/nodeDb';
import { migrateCache, recordUsage, usageTotals, type UsageTotals } from '../../main/translation/cache';
import { pricingFor } from '../../main/translation/pricing';
import {
  formatAmount,
  formatBytes,
  formatCount,
  monthRanges,
  budgetWarning,
  parseCostThreshold,
  parseMonthlyBudget,
  usageRows,
} from '../../main/translation/usage';

const DAY = 24 * 60 * 60 * 1000;

function totals(providerId: string, model: string, part: Partial<UsageTotals> = {}): UsageTotals {
  return {
    providerId,
    model,
    calls: 1,
    sourceChars: 0,
    inputTokens: 0,
    cachedInputTokens: 0,
    cacheWriteTokens: 0,
    outputTokens: 0,
    billedChars: 0,
    ...part,
  };
}

function priceOf(providerId: string, model: string) {
  const price = pricingFor(providerId, model)?.price;
  if (!price || price.input == null || price.output == null) throw new Error(`no token price for ${model}`);
  return { ...price, input: price.input, output: price.output, cachedInput: price.cachedInput ?? price.input };
}

describe('monthRanges', () => {
  test('this month first, across a year boundary', () => {
    const ranges = monthRanges(new Date(2026, 0, 15, 13, 30), 3);
    expect(ranges.map(r => [r.year, r.month])).toEqual([
      [2026, 1],
      [2025, 12],
      [2025, 11],
    ]);
    expect(ranges[0].since).toBe(new Date(2026, 0, 1).getTime());
    expect(ranges[0].until).toBe(new Date(2026, 1, 1).getTime());
    expect(ranges[1].since).toBe(new Date(2025, 11, 1).getTime());
    expect(ranges[2].since).toBe(new Date(2025, 10, 1).getTime());
    // Contiguous: each month ends where the next newer one starts.
    expect(ranges[1].until).toBe(ranges[0].since);
    expect(ranges[2].until).toBe(ranges[1].since);
  });

  test('bounds are local midnight on the 1st; DST months are an hour short or long', () => {
    const ranges = monthRanges(new Date(2026, 11, 31, 23, 59), 12);
    expect(ranges.map(r => r.month)).toEqual([12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
    for (const r of ranges) {
      const start = new Date(r.since);
      expect([start.getFullYear(), start.getMonth() + 1, start.getDate(), start.getHours(), start.getMinutes()]).toEqual([
        2026,
        r.month,
        1,
        0,
        0,
      ]);
      const end = new Date(r.until);
      expect([end.getDate(), end.getHours(), end.getMinutes()]).toEqual([1, 0, 0]);
      // Calendar days, corrected by the change of UTC offset within the month.
      const days = new Date(2026, r.month, 0).getDate();
      const shift = (end.getTimezoneOffset() - start.getTimezoneOffset()) * 60 * 1000;
      expect(r.until - r.since).toBe(days * DAY + shift);
    }
    const hasDst = new Date(2026, 0, 1).getTimezoneOffset() !== new Date(2026, 6, 1).getTimezoneOffset();
    expect(ranges.some(r => (r.until - r.since) % DAY !== 0)).toBe(hasDst);
  });

  test('a month containing a DST change, by explicit construction', () => {
    // March: Europe and North America move clocks forward. In a zone without DST the
    // shift is 0 and the month is 31 whole days.
    const [march] = monthRanges(new Date(2026, 2, 31, 12), 1);
    const shift = (new Date(2026, 3, 1).getTimezoneOffset() - new Date(2026, 2, 1).getTimezoneOffset()) * 60 * 1000;
    expect(march.until - march.since).toBe(31 * DAY + shift);
  });

  test('count 0, fractional count, invalid date', () => {
    expect(monthRanges(new Date(2026, 5, 1), 0)).toEqual([]);
    expect(monthRanges(new Date(2026, 5, 1), 2.7)).toHaveLength(2);
    expect(monthRanges(new Date(NaN), 3)).toEqual([]);
  });
});

describe('usageRows', () => {
  test('OpenAI-compatible preset: prompt tokens include cache reads', () => {
    const p = priceOf('openai', 'gpt-6-luna');
    const { rows, totals: sum, unknownCost } = usageRows([
      totals('openai', 'gpt-6-luna', { calls: 4, inputTokens: 1_000_000, cachedInputTokens: 400_000, outputTokens: 200_000 }),
    ]);
    expect(rows[0]).toMatchObject({
      providerId: 'openai',
      presetName: 'OpenAI',
      custom: false,
      model: 'gpt-6-luna',
      calls: 4,
      unit: 'tokens',
      inputTokens: 1_000_000,
      cachedInputTokens: 400_000,
      outputTokens: 200_000,
      currency: 'USD',
      free: false,
      priceRead: p.read,
      freeTier: false,
    });
    const expected = (600_000 * p.input + 400_000 * p.cachedInput + 200_000 * p.output) / 1e6;
    expect(rows[0].cost).toBeCloseTo(expected, 10);
    expect(sum).toEqual([{ currency: 'USD', cost: rows[0].cost }]);
    expect(unknownCost).toBe(false);
  });

  test('Anthropic preset: input shown with cache reads and writes; writes cost 1.25x', () => {
    const p = priceOf('claude', 'claude-haiku-5-5');
    const { rows } = usageRows([
      totals('claude', 'claude-haiku-5-5', {
        inputTokens: 600_000,
        cachedInputTokens: 400_000,
        cacheWriteTokens: 200_000,
        outputTokens: 100_000,
      }),
    ]);
    expect(rows[0]).toMatchObject({ presetName: 'Claude (Anthropic)', unit: 'tokens', inputTokens: 1_200_000 });
    const expected = (600_000 * p.input + 400_000 * p.cachedInput + 200_000 * p.input * 1.25 + 100_000 * p.output) / 1e6;
    expect(rows[0].cost).toBeCloseTo(expected, 10);
  });

  test('machine translation: characters, billed else source; no per-character price is unknown', () => {
    const perChar = pricingFor('microsoft', 'default')?.price?.perChar as number;
    const { rows, totals: sum, unknownCost } = usageRows([
      totals('microsoft', 'default', { calls: 3, sourceChars: 140_000, billedChars: 150_000 }),
      totals('deepl', 'default', { calls: 2, sourceChars: 80_000 }),
    ]);
    expect(rows[0]).toMatchObject({ unit: 'characters', characters: 150_000, currency: 'USD', freeTier: true });
    expect(rows[0].cost).toBeCloseTo((150_000 * perChar) / 1e6, 10);
    expect(rows[1]).toMatchObject({ presetName: 'DeepL', unit: 'characters', characters: 80_000, cost: null });
    expect(sum).toEqual([{ currency: 'USD', cost: rows[0].cost }]);
    expect(unknownCost).toBe(true);
  });

  test('free model and on this phone: cost 0, left out of the totals', () => {
    const { rows, totals: sum, unknownCost } = usageRows([
      totals('zhipu', 'glm-4.7-flash', { inputTokens: 5000, outputTokens: 7000 }),
      totals('on-device', 'default', { sourceChars: 9000 }),
    ]);
    expect(rows[0]).toMatchObject({ free: true, cost: 0, currency: 'CNY', unit: 'tokens', priceRead: null, freeTier: false });
    expect(rows[1]).toMatchObject({ free: true, cost: 0, currency: null, unit: 'characters', characters: 9000 });
    expect(sum).toEqual([]);
    expect(unknownCost).toBe(false);
  });

  test('a paid model in a preset whose free part is one model is not marked free tier', () => {
    const { rows } = usageRows([totals('zhipu', 'glm-4.7-flashx', { inputTokens: 1000, outputTokens: 1000 })]);
    expect(rows[0]).toMatchObject({ free: false, freeTier: false, currency: 'CNY' });
    expect(usageRows([totals('groq', 'openai/gpt-oss-120b', { inputTokens: 10 })]).rows[0].freeTier).toBe(true);
  });

  test('custom provider: no preset, generic label flag, tokens, price unknown', () => {
    const { rows, totals: sum, unknownCost } = usageRows([
      totals('custom:k3x9', 'my-model', { calls: 2, inputTokens: 300, outputTokens: 500 }),
    ]);
    expect(rows[0]).toMatchObject({
      providerId: 'custom:k3x9',
      presetName: null,
      custom: true,
      unit: 'tokens',
      inputTokens: 300,
      outputTokens: 500,
      cost: null,
      currency: null,
      free: false,
      priceRead: null,
      freeTier: false,
    });
    expect(sum).toEqual([]);
    expect(unknownCost).toBe(true);
  });

  test('a preset this version lacks, and a known preset with an unlisted model', () => {
    const { rows } = usageRows([
      totals('retired', 'x', { inputTokens: 10, outputTokens: 10 }),
      totals('retired-mt', 'y', { sourceChars: 50 }),
      totals('groq', 'typed-model-id', { inputTokens: 10 }),
    ]);
    expect(rows[0]).toMatchObject({ presetName: null, custom: false, unit: 'tokens', cost: null });
    expect(rows[1]).toMatchObject({ unit: 'characters', characters: 50, cost: null });
    expect(rows[2]).toMatchObject({ presetName: 'Groq', unit: 'tokens', cost: null, currency: null });
  });

  test('totals per currency, USD first', () => {
    const { totals: sum } = usageRows([
      totals('qwen', 'qwen3.7-flash', { inputTokens: 1_000_000, outputTokens: 1_000_000 }),
      totals('openai', 'gpt-6-luna', { inputTokens: 1_000_000 }),
      totals('deepseek', 'deepseek-flash', { outputTokens: 1_000_000 }),
    ]);
    const qwen = priceOf('qwen', 'qwen3.7-flash');
    const openai = priceOf('openai', 'gpt-6-luna');
    const deepseek = priceOf('deepseek', 'deepseek-flash');
    expect(sum.map(s => s.currency)).toEqual(['USD', 'CNY']);
    expect(sum[0].cost).toBeCloseTo(openai.input + deepseek.output, 10);
    expect(sum[1].cost).toBeCloseTo(qwen.input + qwen.output, 10);
  });

  test('empty', () => {
    expect(usageRows([])).toEqual({ rows: [], totals: [], unknownCost: false });
  });
});

describe('end to end: recorded calls to monthly rows', () => {
  test('recordUsage, usageTotals per month, usageRows', async () => {
    const db = nodeDb();
    await migrateCache(db);
    const dec = (day: number) => new Date(2026, 11, day, 12).getTime();
    const nov = new Date(2026, 10, 30, 23, 59).getTime();
    const jan = new Date(2027, 0, 1, 0, 0).getTime(); // next month: outside both ranges
    await recordUsage(db, {
      providerId: 'openai',
      model: 'gpt-6-luna',
      workId: '42',
      chapterId: 7,
      sourceChars: 4000,
      usage: { inputTokens: 2000, cachedInputTokens: 500, outputTokens: 1500 },
      now: dec(3),
    });
    await recordUsage(db, {
      providerId: 'openai',
      model: 'gpt-6-luna',
      sourceChars: 3000,
      usage: { inputTokens: 1000, outputTokens: 900 },
      now: dec(20),
    });
    await recordUsage(db, { providerId: 'microsoft', model: 'default', sourceChars: 5000, usage: { billedChars: 5200 }, now: nov });
    await recordUsage(db, { providerId: 'custom:abc', model: 'm', sourceChars: 100, now: dec(1) });
    await recordUsage(db, { providerId: 'openai', model: 'gpt-6-luna', sourceChars: 1, usage: { inputTokens: 1 }, now: jan });

    const [december, november, october] = monthRanges(new Date(2026, 11, 20, 18), 3);
    const decRows = usageRows(await usageTotals(db, december));
    const novRows = usageRows(await usageTotals(db, november));
    const octRows = usageRows(await usageTotals(db, october));

    const p = priceOf('openai', 'gpt-6-luna');
    expect(decRows.rows.map(r => [r.providerId, r.calls])).toEqual([
      ['custom:abc', 1],
      ['openai', 2],
    ]);
    const openai = decRows.rows[1];
    expect(openai).toMatchObject({ inputTokens: 3000, cachedInputTokens: 500, outputTokens: 2400, unit: 'tokens' });
    expect(openai.cost).toBeCloseTo((2500 * p.input + 500 * p.cachedInput + 2400 * p.output) / 1e6, 12);
    expect(decRows.rows[0]).toMatchObject({ custom: true, cost: null, inputTokens: 0, outputTokens: 0 });
    expect(decRows.unknownCost).toBe(true);
    expect(decRows.totals).toEqual([{ currency: 'USD', cost: openai.cost }]);

    expect(novRows.rows).toHaveLength(1);
    expect(novRows.rows[0]).toMatchObject({ providerId: 'microsoft', unit: 'characters', characters: 5200 });
    expect(octRows.rows).toEqual([]);
  });
});

describe('formatting', () => {
  test('amounts: cents from 0.1, two significant digits below, tiny amounts', () => {
    expect(formatAmount(0)).toBe('0.00');
    expect(formatAmount(12.345)).toBe('12.35');
    expect(formatAmount(0.1)).toBe('0.10');
    expect(formatAmount(0.0996)).toBe('0.10');
    expect(formatAmount(0.0312)).toBe('0.031');
    expect(formatAmount(0.00456)).toBe('0.0046');
    expect(formatAmount(0.00004)).toBe('<0.0001');
    expect(formatAmount(NaN)).toBe('0.00');
  });

  test('counts', () => {
    expect(formatCount(0)).toBe('0');
    expect(formatCount(9999)).toBe('10k');
    expect(formatCount(12_345)).toBe('12k');
    expect(formatCount(1_234_567)).toBe('1.2M');
  });

  test('bytes', () => {
    expect(formatBytes(0)).toBe('0 KB');
    expect(formatBytes(10)).toBe('0.1 KB');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(1.5 * 1024 * 1024)).toBe('1.5 MB');
  });
});

describe('parseCostThreshold', () => {
  test('decimals from 0 to 1000, with a dot or a comma', () => {
    expect(parseCostThreshold('0.1')).toBe(0.1);
    expect(parseCostThreshold(' 0,7 ')).toBe(0.7);
    expect(parseCostThreshold('0')).toBe(0);
    expect(parseCostThreshold('.5')).toBe(0.5);
    expect(parseCostThreshold('3.')).toBe(3);
    expect(parseCostThreshold('1000')).toBe(1000);
  });

  test('anything else is refused', () => {
    for (const bad of ['', ' ', '-1', '1000.01', '1e2', 'abc', '0x10', '1.2.3', '1,0,0', 'Infinity', 'NaN', '.']) {
      expect(parseCostThreshold(bad)).toBeNull();
    }
  });
});

describe('monthly budget', () => {
  test('parses empty as none and rejects bad text', () => {
    expect(parseMonthlyBudget('')).toBe(0);
    expect(parseMonthlyBudget(' 20,5 ')).toBe(20.5);
    expect(parseMonthlyBudget('1000000')).toBe(1_000_000);
    expect(parseMonthlyBudget('1000001')).toBeNull();
    expect(parseMonthlyBudget('-3')).toBeNull();
  });

  test('warns only when the job would cross a budget in its currency', () => {
    const spent = [{ currency: 'USD' as const, cost: 4 }];
    expect(budgetWarning({ cost: 2, currency: 'USD' }, spent, { USD: 5 })).toEqual({ currency: 'USD', budget: 5, spent: 4, after: 6 });
    expect(budgetWarning({ cost: 0.5, currency: 'USD' }, spent, { USD: 5 })).toBeNull();
    expect(budgetWarning({ cost: 2, currency: 'USD' }, spent, { USD: 0 })).toBeNull();
    expect(budgetWarning({ cost: 9, currency: 'CNY' }, spent, { USD: 5, CNY: 8 })).toMatchObject({ spent: 0, after: 9 });
    expect(budgetWarning(null, spent, { USD: 5 })).toBeNull();
  });
});
