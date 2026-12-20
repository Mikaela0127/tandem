// Preset + the reader's configuration -> adapter instance (design section 3).
//
// Every configuration is checked here before an adapter exists, so a request can only
// ever go to an https base URL built from checked values (section 12).

import { createAnthropicAdapter } from './anthropic';
import { createDeepLAdapter } from './deepl';
import { MODEL_ID, resolveBaseUrl } from './http';
import { createMicrosoftAdapter } from './microsoft';
import { createNiuTransAdapter } from './niutrans';
import { createOnDeviceAdapter } from './onDevice';
import { createOpenAICompatibleAdapter } from './openaiCompatible';
import { PRESETS } from './presets';
import {
  AdapterDeps,
  Limits,
  Preset,
  ProviderConfig,
  TranslationAdapter,
  TranslationError,
} from './types';

type Factory = (preset: Preset, config: ProviderConfig, deps: AdapterDeps) => TranslationAdapter;

// Google Cloud Translation v2 is designed (5.4) but not built in step 1.
const FACTORIES: Partial<Record<Preset['kind'], Factory>> = {
  'openai-compatible': createOpenAICompatibleAdapter,
  anthropic: createAnthropicAdapter,
  deepl: createDeepLAdapter,
  microsoft: createMicrosoftAdapter,
  niutrans: createNiuTransAdapter,
  'on-device': createOnDeviceAdapter,
};

export function findPreset(id: string, presets: Preset[] = PRESETS): Preset | undefined {
  return presets.find(p => p.id === id);
}

function bad(message: string): TranslationError {
  return new TranslationError('bad_request', { providerMessage: message });
}

const clampInt = (v: unknown, lo: number, hi: number): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.floor(v))) : undefined;

// The reader may lower concurrency and pace below the preset's (6.4), never raise
// them; batch sizes are editable within sane bounds (6.2).
export function effectiveLimits(preset: Preset, config: ProviderConfig): Limits {
  const base = preset.limits;
  const o = config.limits ?? {};
  return {
    concurrency: clampInt(o.concurrency, 1, base.concurrency) ?? base.concurrency,
    rpm: clampInt(o.rpm, 1, base.rpm) ?? base.rpm,
    // The preset's own default is always reachable, even above the general bound
    // (Microsoft sends 100 texts, DeepL 30,000 characters).
    batchSegments: clampInt(o.batchSegments, 1, Math.max(50, base.batchSegments)) ?? base.batchSegments,
    batchChars: clampInt(o.batchChars, 200, Math.max(20000, base.batchChars)) ?? base.batchChars,
  };
}

// Problems with a configuration, for the setup screen; empty when it can be used.
export function checkConfig(config: ProviderConfig, presets: Preset[] = PRESETS): string[] {
  const problems: string[] = [];
  const preset = findPreset(config.presetId, presets);
  if (!preset) return [`Unknown provider ${config.presetId}`];
  if (!FACTORIES[preset.kind]) problems.push(`${preset.name} is not available in this version`);
  if (!config.model || !MODEL_ID.test(config.model)) problems.push('Invalid model id');
  for (const field of preset.fields ?? []) {
    const value = config.values?.[field.name];
    if (value == null || value === '') {
      if (field.required) problems.push(`Missing ${field.label}`);
      continue;
    }
    if (!new RegExp(`^(?:${field.pattern})$`).test(value)) problems.push(`Invalid ${field.label}`);
  }
  // On this phone sends nothing over the network, so it has no base URL to check.
  if (preset.kind === 'on-device') return problems;
  try {
    resolveBaseUrl(preset, config);
  } catch (e) {
    problems.push(e instanceof TranslationError && e.providerMessage ? e.providerMessage : 'Invalid base URL');
  }
  return problems;
}

export function createAdapter(
  config: ProviderConfig,
  deps: AdapterDeps,
  presets: Preset[] = PRESETS,
): TranslationAdapter {
  const preset = findPreset(config.presetId, presets);
  if (!preset) throw bad(`Unknown provider ${config.presetId}`);
  const problems = checkConfig(config, presets);
  if (problems.length) throw bad(problems.join('; '));
  const factory = FACTORIES[preset.kind];
  if (!factory) throw bad(`${preset.name} is not available in this version`);
  return factory(preset, config, deps);
}
