// List prices from the presets (translation design 4, 10) and the cost of recorded
// usage. Shared by the estimate (estimate.ts) and the usage screen. Prices are the
// preset's, read on `price.read`; custom providers have none.

import { findPreset } from './providers/registry';
import type { ModelInfo, Preset, Price } from './providers/types';

export interface ModelPricing {
  preset: Preset;
  model?: ModelInfo;
  price?: Price;
  free: boolean; // nothing to pay: on this phone, or a free model
  // A free-group preset whose price is its paid plan or usage beyond the allowance
  // (Groq, Cloudflare, Microsoft F0): a free plan may cover it. Not when the free part
  // is one named model (Zhipu), which `free` already covers.
  freeTier: boolean;
}

// `providerId` is a usage row's provider: the preset id, or `custom:<config id>`
// (cache.providerIdFor). Null for custom providers and unknown presets.
export function pricingFor(providerId: string, modelId: string): ModelPricing | null {
  if (providerId.startsWith('custom:')) return null;
  const preset = findPreset(providerId);
  if (!preset) return null;
  const model = preset.models.find(m => m.id === modelId);
  const free = preset.group === 'on-device' || preset.freeModelsOnly === true || model?.free === true;
  const freeTier = !free && preset.group === 'free' && !preset.models.some(m => m.free);
  return { preset, model, price: model?.price, free, freeTier };
}

export interface UsageCounts {
  inputTokens: number;
  cachedInputTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  billedChars: number;
  sourceChars: number;
}

// Anthropic bills a 5-minute cache write at 1.25 times the input price.
const CACHE_WRITE_FACTOR = 1.25;

// Cost of recorded usage at list price, in `price.currency`; null when the price does
// not cover it. OpenAI-compatible `prompt_tokens` include cache reads; Anthropic's
// `input_tokens` exclude both cache reads and cache writes (anthropic.ts readUsage).
export function usageCost(u: UsageCounts, price: Price | undefined, kind: Preset['kind']): number | null {
  if (!price) return null;
  if (price.unit === '1M characters') {
    if (price.perChar == null) return null;
    const chars = u.billedChars > 0 ? u.billedChars : u.sourceChars;
    return (chars * price.perChar) / 1e6;
  }
  if (price.input == null || price.output == null) return null;
  const cachedPrice = price.cachedInput ?? price.input;
  let cost: number;
  if (kind === 'anthropic') {
    cost =
      u.inputTokens * price.input +
      u.cachedInputTokens * cachedPrice +
      u.cacheWriteTokens * price.input * CACHE_WRITE_FACTOR +
      u.outputTokens * price.output;
  } else {
    const cached = Math.min(u.cachedInputTokens, u.inputTokens);
    cost = (u.inputTokens - cached) * price.input + cached * cachedPrice + u.outputTokens * price.output;
  }
  return cost / 1e6;
}
