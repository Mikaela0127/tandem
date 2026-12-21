// Usage screen data (translation design 10, "Afterwards"): month bounds in the
// reader's time zone, and one row per provider and model with its cost at list price.
// Also the small formatters and the threshold parser the usage, storage and settings
// screens share. No React Native import.

import type { UsageTotals } from './cache';
import { pricingFor, usageCost } from './pricing';
import type { AdapterKind } from './providers/types';
import type { Currency } from './readerPrefs';

// --- Months --------------------------------------------------------------------------

export interface MonthRange {
  year: number;
  month: number; // 1-12
  since: number; // ms: local midnight on the 1st
  until: number; // ms: local midnight on the 1st of the next month (exclusive)
}

// The month of `now` and the `count - 1` before it, newest first, in the device's
// time zone. Date normalises month underflow and DST, so a month is not 30 * 24 h.
export function monthRanges(now: Date, count: number): MonthRange[] {
  const time = now.getTime();
  if (!Number.isFinite(time) || !Number.isFinite(count)) return [];
  const year = now.getFullYear();
  const month = now.getMonth();
  const out: MonthRange[] = [];
  for (let i = 0; i < Math.floor(count); i++) {
    const start = new Date(year, month - i, 1);
    const end = new Date(year, month - i + 1, 1);
    out.push({ year: start.getFullYear(), month: start.getMonth() + 1, since: start.getTime(), until: end.getTime() });
  }
  return out;
}

// --- Rows ----------------------------------------------------------------------------

export type UsageUnit = 'tokens' | 'characters';

export interface UsageRow {
  providerId: string;
  presetName: string | null; // null for custom providers and presets this version lacks
  custom: boolean; // `custom:<config id>`: the screen shows a generic label
  model: string;
  calls: number;
  unit: UsageUnit;
  inputTokens: number; // every prompt token, cache reads and writes included
  cachedInputTokens: number; // cache reads
  outputTokens: number;
  characters: number; // machine translation: billed, else source characters
  cost: number | null; // at list price; null when unknown, 0 when free
  currency: Currency | null;
  free: boolean; // nothing to pay: on this phone, or a free model
  priceRead: string | null; // YYYY-MM-DD the list price was read
  freeTier: boolean; // a free plan or allowance may cover some of the cost
}

export interface UsageSummary {
  rows: UsageRow[];
  totals: { currency: Currency; cost: number }[]; // USD first
  unknownCost: boolean; // a paid row has no price, so the totals leave it out
}

const TOKEN_KINDS: AdapterKind[] = ['openai-compatible', 'anthropic'];

function nonNegative(n: number): number {
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function usageRows(totals: UsageTotals[]): UsageSummary {
  const sums = new Map<Currency, number>();
  let unknownCost = false;
  const rows = totals.map(u => {
    const custom = u.providerId.startsWith('custom:');
    const pricing = pricingFor(u.providerId, u.model);
    // Custom endpoints are OpenAI-compatible; for an unknown preset the counts decide.
    const kind: AdapterKind | null = pricing ? pricing.preset.kind : custom ? 'openai-compatible' : null;
    const hasTokens = u.inputTokens > 0 || u.outputTokens > 0;
    const unit: UsageUnit = pricing?.price
      ? pricing.price.unit === '1M characters'
        ? 'characters'
        : 'tokens'
      : kind
        ? TOKEN_KINDS.includes(kind)
          ? 'tokens'
          : 'characters'
        : hasTokens
          ? 'tokens'
          : 'characters';
    // Anthropic's input_tokens exclude cache reads and writes (pricing.ts usageCost).
    const inputTokens =
      kind === 'anthropic'
        ? nonNegative(u.inputTokens) + nonNegative(u.cachedInputTokens) + nonNegative(u.cacheWriteTokens)
        : nonNegative(u.inputTokens);
    const free = pricing?.free === true;
    let cost: number | null = null;
    if (free) cost = 0;
    else if (pricing) cost = usageCost(u, pricing.price, pricing.preset.kind);
    const currency = pricing?.price?.currency ?? null;
    if (!free) {
      if (cost == null || currency == null) unknownCost = true;
      else sums.set(currency, (sums.get(currency) ?? 0) + cost);
    }
    const row: UsageRow = {
      providerId: u.providerId,
      presetName: pricing ? pricing.preset.name : null,
      custom,
      model: u.model,
      calls: nonNegative(u.calls),
      unit,
      inputTokens,
      cachedInputTokens: nonNegative(u.cachedInputTokens),
      outputTokens: nonNegative(u.outputTokens),
      characters: nonNegative(u.billedChars) > 0 ? nonNegative(u.billedChars) : nonNegative(u.sourceChars),
      cost,
      currency,
      free,
      priceRead: free ? null : (pricing?.price?.read ?? null),
      // As in setup: a free-group preset's price is its paid plan or usage beyond the
      // allowance. Not when the free part is one named model (Zhipu).
      freeTier:
        !free && pricing != null && pricing.preset.group === 'free' && !pricing.preset.models.some(m => m.free),
    };
    return row;
  });
  const order: Currency[] = ['USD', 'CNY'];
  const summary = order.filter(c => sums.has(c)).map(c => ({ currency: c, cost: sums.get(c) as number }));
  return { rows, totals: summary, unknownCost };
}

// --- Formatting ----------------------------------------------------------------------

// A cost without its currency: cents from 0.1 up, two significant digits below.
export function formatAmount(cost: number): string {
  if (!Number.isFinite(cost) || cost <= 0) return '0.00';
  if (cost < 0.0001) return '<0.0001';
  const rounded = Number(cost.toPrecision(2));
  return rounded < 0.1 ? String(rounded) : cost.toFixed(2);
}

// Token and character counts: 9,999 and below in full, then K and M.
export function formatCount(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n < 10_000) return String(Math.round(n));
  if (n < 1_000_000) return `${(n / 1000).toFixed(1)}K`;
  return `${(n / 1_000_000).toFixed(2)}M`;
}

// Storage sizes, 1 KB = 1024 bytes.
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(0.1, bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// --- Cost threshold ------------------------------------------------------------------

export const MAX_COST_THRESHOLD = 1000; // as readerPrefs.parseReaderPrefs accepts

// The reader's threshold text: a decimal from 0 to 1000, with '.' or ','. Null when
// it is not one, so the screen restores the saved value.
export function parseCostThreshold(text: string): number | null {
  const s = String(text ?? '').trim().replace(',', '.');
  if (!/^(\d{1,7}(\.\d{0,6})?|\.\d{1,6})$/.test(s)) return null;
  const v = Number(s);
  return Number.isFinite(v) && v >= 0 && v <= MAX_COST_THRESHOLD ? v : null;
}
