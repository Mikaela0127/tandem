// Cost estimate for one chapter before it is translated (translation design 10), and
// the money and count formats it is shown in. Pure functions, no React Native. Prices
// are the preset's list prices (pricing.ts); the range is -30% to +30% of the central
// estimate.

import { buildSystemParts } from './prompt';
import type { ModelPricing } from './pricing';
import type { Limits, Price, TargetLang, WorkContext } from './providers/types';

type Currency = Price['currency'];

// English source characters per token (design 10, start value).
export const CHARS_PER_TOKEN_EN = 4.2;
// Chinese output tokens per English source token: deliberately high until it is
// calibrated from recorded usage (design 10, step 2).
export const ZH_OUTPUT_RATIO = 1.5;
// Output multiplier for models that cannot turn reasoning off, when the preset gives none.
export const DEFAULT_REASONING_OVERHEAD = 2;
export const RANGE_LOW = 0.7;
export const RANGE_HIGH = 1.3;

// Calibration (design 10): after this many recorded calls with a model, its output
// tokens per source character come from them instead of the start values above.
export const CALIBRATION_MIN_CALLS = 5;
// A measured ratio outside these bounds is clamped: a provider that reports nothing
// useful must not make the estimate free or absurd. Start value: 1.5 / 4.2 = 0.36.
const MIN_OUTPUT_RATIO = 0.05;
const MAX_OUTPUT_RATIO = 5;

// Output tokens per source character over recent calls with one model (cache.ts,
// recentOutputRatios), or null before CALIBRATION_MIN_CALLS usable calls. What the
// provider reported includes the reasoning it billed, so the ratio replaces both the
// start ratio and the reasoning multiplier. A call with no output (a filtered reply, a
// provider that reports zeros) says nothing about the ratio and is not counted.
export function calibratedOutputRatio(rows: readonly { sourceChars: number; outputTokens: number }[]): number | null {
  let chars = 0;
  let output = 0;
  let calls = 0;
  for (const r of rows ?? []) {
    if (!(r?.sourceChars > 0) || !Number.isFinite(r.sourceChars) || !(r.outputTokens > 0) || !Number.isFinite(r.outputTokens)) {
      continue;
    }
    chars += r.sourceChars;
    output += r.outputTokens;
    calls += 1;
  }
  if (calls < CALIBRATION_MIN_CALLS || !(chars > 0)) return null;
  return Math.min(MAX_OUTPUT_RATIO, Math.max(MIN_OUTPUT_RATIO, output / chars));
}

// The work block when the work is not known: title, a few relationships, rating.
const TYPICAL_WORK_CHARS = 300;
// Previous context: up to 600 characters of source and translation (prompt.ts); the
// Chinese half costs about one token per character.
const PREVIOUS_CONTEXT_TOKENS = 300;

const NO_WORK: WorkContext = { title: '', fandoms: [], relationships: [], characters: [] };

// Input tokens every batch repeats: the system prompt (rules and the reader's
// instructions, from prompt.ts), the work block and the previous context.
export function batchOverheadTokens(
  opts: { target?: TargetLang; work?: WorkContext; instructions?: string } = {},
): number {
  const parts = buildSystemParts(opts.target ?? 'zh-Hant', opts.work ?? NO_WORK, {
    instructions: opts.instructions,
    hasTerms: false,
  });
  const workChars = opts.work ? parts.work.length : TYPICAL_WORK_CHARS;
  return Math.ceil((parts.rules.length + workChars) / CHARS_PER_TOKEN_EN) + PREVIOUS_CONTEXT_TOKENS;
}

export const DEFAULT_OVERHEAD_TOKENS = batchOverheadTokens();

export interface EstimateInput {
  chars: number; // source characters as the reader sees them
  segments: number; // segments to send (a long paragraph counts once per part)
  pricing: ModelPricing | null;
  limits: Pick<Limits, 'batchChars' | 'batchSegments'>;
  overheadTokens?: number; // per batch; DEFAULT_OVERHEAD_TOKENS when omitted
  outputRatio?: number | null; // calibratedOutputRatio for this model, when there is one
  batches?: number; // counted per chapter by estimateWork; from chars and segments when omitted
}

interface PricedBase {
  kind: 'priced';
  cost: number; // central estimate, in `currency`
  low: number;
  high: number;
  currency: Currency;
  read: string; // date the price was read
  rough: boolean; // the model always reasons and the output is not calibrated yet
  mayBeLowerWithCaching: boolean; // repeated prompt parts may bill at the cached price
  freeTier: boolean; // a free plan or allowance may cover it (pricing.ts); priced at the paid rate
}

export interface TokenEstimate extends PricedBase {
  unit: 'tokens';
  batches: number;
  inputTokens: number;
  outputTokens: number;
  tokens: number;
  calibrated: boolean; // output from this model's recorded calls
}

export interface CharacterEstimate extends PricedBase {
  unit: 'characters';
  characters: number;
}

// 'unpriced': a paid preset with no usable price for this model (a model id typed in
// advanced settings, DeepL's unpublished rate). It always asks. 'unknown': a custom
// provider, or a free-group preset without a price; it never asks.
export type ChapterEstimate =
  | { kind: 'free' }
  | { kind: 'unknown' }
  | { kind: 'unpriced' }
  | TokenEstimate
  | CharacterEstimate;

const PAID_GROUPS: ReadonlySet<string> = new Set(['china', 'international', 'mt']);

const FREE: ChapterEstimate = { kind: 'free' };
const UNKNOWN: ChapterEstimate = { kind: 'unknown' };
const UNPRICED: ChapterEstimate = { kind: 'unpriced' };

function nonNegative(n: unknown): number {
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : 0;
}

function isPrice(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n >= 0;
}

function withRange(cost: number) {
  return { cost, low: cost * RANGE_LOW, high: cost * RANGE_HIGH };
}

// Output multiplier for reasoning: the preset's for a model that always reasons
// (default 2) or for a 'minimal' one that gives it; 1 otherwise.
function reasoningFactor(model: ModelPricing['model']): number {
  const given = model?.reasoningOverhead;
  const valid = typeof given === 'number' && Number.isFinite(given) && given >= 1;
  if (model?.reasoning === 'forced') return valid ? given : DEFAULT_REASONING_OVERHEAD;
  if (model?.reasoning === 'minimal' && valid) return given;
  return 1;
}

// Batches close at batchChars or batchSegments, whichever comes first (batch.ts).
function batchCount(chars: number, segments: number, limits: EstimateInput['limits']): number {
  const byChars = limits.batchChars > 0 ? Math.ceil(chars / limits.batchChars) : Math.min(1, Math.ceil(chars));
  const bySegments = Math.ceil(segments / Math.max(1, Math.floor(limits.batchSegments) || 1));
  return Math.max(byChars, bySegments);
}

export function estimateChapter(input: EstimateInput): ChapterEstimate {
  const { pricing } = input;
  if (!pricing) return UNKNOWN;
  if (pricing.free) return FREE;
  const noPrice = PAID_GROUPS.has(pricing.preset.group) ? UNPRICED : UNKNOWN;
  const price = pricing.price;
  if (!price) return noPrice;
  const chars = nonNegative(input.chars);
  const segments = nonNegative(input.segments);

  if (price.unit === '1M characters') {
    if (!isPrice(price.perChar)) return noPrice;
    return {
      kind: 'priced',
      unit: 'characters',
      characters: chars,
      ...withRange((chars * price.perChar) / 1e6),
      currency: price.currency,
      read: price.read,
      rough: false,
      mayBeLowerWithCaching: false,
      freeTier: pricing.freeTier,
    };
  }
  if (price.unit !== '1M tokens' || !isPrice(price.input) || !isPrice(price.output)) return noPrice;

  const batches = input.batches == null ? batchCount(chars, segments, input.limits) : Math.ceil(nonNegative(input.batches));

  const overhead = input.overheadTokens == null ? DEFAULT_OVERHEAD_TOKENS : nonNegative(input.overheadTokens);
  const sourceTokens = chars / CHARS_PER_TOKEN_EN;
  const inputTokens = sourceTokens + batches * overhead;
  const ratio = input.outputRatio;
  const calibrated = typeof ratio === 'number' && Number.isFinite(ratio) && ratio > 0;
  const outputTokens = calibrated ? chars * ratio : sourceTokens * ZH_OUTPUT_RATIO * reasoningFactor(pricing.model);
  // Every input token at the uncached price: an upper bound when the provider caches.
  const cost = (inputTokens * price.input + outputTokens * price.output) / 1e6;
  return {
    kind: 'priced',
    unit: 'tokens',
    batches,
    inputTokens: Math.round(inputTokens),
    outputTokens: Math.round(outputTokens),
    tokens: Math.round(inputTokens + outputTokens),
    ...withRange(cost),
    currency: price.currency,
    read: price.read,
    rough: pricing.model?.reasoning === 'forced' && !calibrated,
    mayBeLowerWithCaching: isPrice(price.cachedInput) && price.cachedInput < price.input,
    freeTier: pricing.freeTier,
    calibrated,
  };
}

// A whole work before it is downloaded (section 10): AO3's word count spread evenly
// over its chapters, less the chapters already translated. About 5.5 source characters
// per English word (4.3) and 300 characters per paragraph.
export const CHARS_PER_WORD = 5.5;
export const CHARS_PER_SEGMENT = 300;

export interface WorkEstimateInput {
  words: number;
  chapters: number; // chapters to translate, all of them
  done: number; // of those, already translated
  pricing: ModelPricing | null;
  limits: Pick<Limits, 'batchChars' | 'batchSegments'>;
  overheadTokens?: number;
  outputRatio?: number | null;
}

// `done` counts only chapters of this list that have a translation; a partly
// translated chapter counts as done, so the estimate can be low (see estimateWorkJob).
export function estimateWork(input: WorkEstimateInput): { chars: number; chapters: number; estimate: ChapterEstimate } {
  const total = Math.max(0, Math.floor(nonNegative(input.chapters)));
  const left = Math.max(0, total - Math.floor(nonNegative(input.done)));
  const chars = total ? Math.round((nonNegative(input.words) * CHARS_PER_WORD * left) / total) : 0;
  // Batches never span chapters (each chapter is a session of its own), so paragraphs
  // and batches are counted per chapter: 100 short chapters take at least 100 batches.
  const perChapter = left ? chars / left : 0;
  const perChapterSegments = left ? Math.max(1, Math.ceil(perChapter / CHARS_PER_SEGMENT)) : 0;
  return {
    chars,
    chapters: left,
    estimate: estimateChapter({
      chars,
      segments: left * perChapterSegments,
      batches: left * batchCount(perChapter, perChapterSegments, input.limits),
      pricing: input.pricing,
      limits: input.limits,
      overheadTokens: input.overheadTokens,
      outputRatio: input.outputRatio,
    }),
  };
}

// The estimate the whole-work dialog shows (design 6.5). When every chapter already has
// some translation, the job only fills the gaps, and how big they are is not known: the
// estimate is then for the whole work, an upper bound (`upperBound`), so the budget and
// allowance checks still see what checking again could cost. `chapters` stays the
// number of chapters without any translation.
export function estimateWorkJob(
  input: WorkEstimateInput,
): { chars: number; chapters: number; estimate: ChapterEstimate; upperBound: boolean } {
  const left = estimateWork(input);
  if (left.chapters > 0 || !(nonNegative(input.chapters) >= 1)) return { ...left, upperBound: false };
  return { ...estimateWork({ ...input, done: 0 }), chapters: 0, upperBound: true };
}

// True when a chapter must wait for the reader: a priced estimate whose central cost
// is above the threshold of its currency, and for a paid preset that cannot be priced.
// A missing threshold counts as 0. A free-tier preset is priced at its paid rate and
// asks the same way, since the reader's own plan may be a paid one (the prompt says a
// free plan may cover it). Free and unknown never ask.
export function needsApproval(estimate: ChapterEstimate, threshold: Partial<Record<Currency, number>>): boolean {
  if (estimate.kind === 'unpriced') return true;
  if (estimate.kind !== 'priced') return false;
  const limit = threshold?.[estimate.currency];
  // Written so that a NaN cost asks.
  return !(estimate.cost <= (isPrice(limit) ? limit : 0));
}

const SYMBOLS: Record<Currency, string> = { USD: 'US$', CNY: '¥' };

// Two decimals under 10, one under 100, none from 100.
function decimalsFor(amount: number): number {
  return amount < 10 ? 2 : amount < 100 ? 1 : 0;
}

function decimalsOf(amount: number): number {
  const d = decimalsFor(amount);
  // 9.996 rounds to 10.00: use the format of the rounded value.
  return Math.min(d, decimalsFor(Number(amount.toFixed(d))));
}

function grouped(amount: number, decimals: number): string {
  const [whole, frac] = amount.toFixed(decimals).split('.');
  const w = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return frac ? `${w}.${frac}` : w;
}

function cleanAmount(n: number): number {
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : 0;
}

// "US$0.35", "¥0.70", "<US$0.01" for amounts under one cent, "US$12.3", "US$1,235".
export function formatMoney(amount: number, currency: Currency): string {
  const a = cleanAmount(amount);
  const symbol = SYMBOLS[currency] ?? `${currency} `;
  if (a > 0 && a < 0.01) return `<${symbol}0.01`;
  return `${symbol}${grouped(a, decimalsOf(a))}`;
}

// "US$0.02–0.04": one symbol, both ends with the decimals of the higher one.
export function formatMoneyRange(low: number, high: number, currency: Currency): string {
  const lo = Math.min(cleanAmount(low), cleanAmount(high));
  const hi = Math.max(cleanAmount(low), cleanAmount(high));
  if (hi < 0.01) return formatMoney(hi, currency);
  const d = decimalsOf(hi);
  const symbol = SYMBOLS[currency] ?? `${currency} `;
  const a = grouped(lo, d);
  const b = grouped(hi, d);
  return a === b ? `${symbol}${b}` : `${symbol}${a}–${b}`;
}

function scaled(n: number, unit: number, suffix: string): string {
  const x = n / unit;
  return (x < 9.95 ? x.toFixed(1).replace(/\.0$/, '') : String(Math.round(x))) + suffix;
}

// Token and character counts: "950", "1.2k", "12k", "1.1M".
export function formatCount(n: number): string {
  const v = cleanAmount(n);
  if (v < 999.5) return String(Math.round(v));
  if (v < 999_500) return scaled(v, 1e3, 'k');
  return scaled(v, 1e6, 'M');
}
