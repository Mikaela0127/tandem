// Free allowances (translation design 4.4, 10): how much of a free preset's allowance an
// estimate would use, and how much the reader's recorded calls have used in the current
// period. The app cannot see calls from other apps on the same account, so what it
// shows as used is a lower bound ("at least"). Pure functions, no React Native.

import type { ChapterEstimate } from './estimate';
import type { UsageTotals } from './cache';
import type { FreeAllowance, ModelInfo, Preset } from './providers/types';

export type AllowancePeriod = 'day' | 'month' | 'once';

export interface AllowanceWindow {
  unit: FreeAllowance['unit'];
  limit: number;
  period: AllowancePeriod;
  since: number; // ms: start of the period ('day' and 'month' in UTC; 'once': 0)
  resets: FreeAllowance['resets'];
}

function positive(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n > 0;
}

// The period the allowance is counted in. A daily allowance counts from 00:00 UTC (the
// one preset that has one says so); a monthly one from the first of the month in UTC,
// since the provider does not say when in the month it resets; a one-time allowance
// from the start.
export function allowanceWindow(allowance: FreeAllowance | undefined, now: Date): AllowanceWindow | null {
  if (!allowance) return null;
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const base = { unit: allowance.unit, resets: allowance.resets };
  if (allowance.resets === 'once') {
    const limit = allowance.perMonth ?? allowance.perDay;
    return positive(limit) ? { ...base, limit, period: 'once', since: 0 } : null;
  }
  if (positive(allowance.perDay)) {
    return { ...base, limit: allowance.perDay, period: 'day', since: Date.UTC(y, m, now.getUTCDate()) };
  }
  if (positive(allowance.perMonth)) {
    return { ...base, limit: allowance.perMonth, period: 'month', since: Date.UTC(y, m, 1) };
  }
  return null;
}

function neuronsOf(model: Pick<ModelInfo, 'neurons'> | undefined, input: number, output: number): number | null {
  const n = model?.neurons;
  if (!n || !Number.isFinite(n.input) || !Number.isFinite(n.output)) return null;
  return (input * n.input + output * n.output) / 1e6;
}

// What an estimate would use, in the allowance's unit; null when the estimate does not
// say (no token counts for a token unit, no rates for neurons).
export function allowanceNeed(
  unit: FreeAllowance['unit'],
  estimate: ChapterEstimate,
  model: Pick<ModelInfo, 'neurons'> | undefined,
): number | null {
  if (estimate.kind !== 'priced') return null;
  if (estimate.unit === 'characters') return unit === 'characters' ? estimate.characters : null;
  switch (unit) {
    case 'neurons':
      return neuronsOf(model, estimate.inputTokens, estimate.outputTokens);
    case 'tokens':
      return estimate.tokens;
    case 'requests':
      return estimate.batches;
    default:
      return null;
  }
}

// What the recorded calls of one provider used, in the allowance's unit. Totals are per
// model (cache.usageTotals); a model the preset no longer lists counts no neurons.
export function allowanceUsed(
  unit: FreeAllowance['unit'],
  totals: readonly UsageTotals[],
  preset: Pick<Preset, 'id' | 'models'>,
): number {
  let used = 0;
  for (const row of totals) {
    if (row.providerId !== preset.id) continue;
    switch (unit) {
      case 'neurons':
        used += neuronsOf(preset.models.find(m => m.id === row.model), row.inputTokens, row.outputTokens) ?? 0;
        break;
      case 'tokens':
        used += row.inputTokens + row.outputTokens;
        break;
      case 'requests':
        used += row.calls;
        break;
      case 'characters':
        used += row.billedChars > 0 ? row.billedChars : row.sourceChars;
        break;
    }
  }
  return Number.isFinite(used) && used > 0 ? used : 0;
}

export interface AllowanceShare extends AllowanceWindow {
  need: number | null; // what the estimate would use; null when there is no estimate
  used: number; // recorded in this period, at least
}

// Percent of the limit, whole numbers; "<1" below one percent of a non-zero amount.
export function formatShare(amount: number, limit: number): string {
  if (!positive(limit) || !(amount > 0)) return '0';
  const pct = (amount / limit) * 100;
  if (pct < 1) return '<1';
  return String(Math.round(pct));
}
