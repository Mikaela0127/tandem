// Logic behind the provider setup screens (design section 12), kept out of the
// components so it runs in plain Node tests. No react-native imports here.

import { normalizeKey } from './keys';
import { FORBIDDEN_EXTRA_HEADERS, hostOf, redact, resolveBaseUrl } from './providers/http';
import { isOnDeviceError } from './providers/onDevice';
import { PRESETS } from './providers/presets';
import { createAdapter } from './providers/registry';
import {
  AdapterDeps,
  Preset,
  ProviderConfig,
  TargetLang,
  TestResult,
  TranslationError,
} from './providers/types';

// ---------------------------------------------------------------------------
// Provider list, grouped and ordered as in design 4.4.

export type SectionId = 'on-device' | 'free' | 'paid' | 'mt' | 'filtered' | 'custom';

export const SECTION_ORDER: SectionId[] = ['on-device', 'free', 'paid', 'mt', 'filtered', 'custom'];

export function sectionOf(preset: Preset): SectionId {
  if (preset.kind === 'on-device') return 'on-device';
  if (preset.group === 'custom') return 'custom';
  // Free or paid, a provider that filters explicit content comes last (4.4).
  if (preset.filtersExplicit) return 'filtered';
  if (preset.group === 'free') return 'free';
  if (preset.group === 'mt') return 'mt';
  return 'paid';
}

export function presetSections(presets: Preset[] = PRESETS): { id: SectionId; presets: Preset[] }[] {
  return SECTION_ORDER.map(id => ({
    id,
    presets: presets.filter(p => sectionOf(p) === id).sort((a, b) => a.recommendOrder - b.recommendOrder),
  })).filter(s => s.presets.length > 0);
}

// ---------------------------------------------------------------------------
// Configurations.

export function keyRequired(preset: Preset): boolean {
  // Custom endpoints may be keyless (a proxy that adds its own key), and so may local
  // servers; the OpenAI-compatible adapter sends no key for either.
  return preset.kind !== 'on-device' && preset.group !== 'custom' && preset.group !== 'local';
}

export function defaultModel(preset: Preset): string {
  return (preset.models.find(m => m.recommended) ?? preset.models[0])?.id ?? '';
}

export function defaultConfig(preset: Preset, id: string): ProviderConfig {
  return { id, presetId: preset.id, model: defaultModel(preset) };
}

// The setup form's two model fields for a saved model. One of the preset's models is
// picked from its list; any other ID was typed under Advanced and is shown there again,
// with the recommended model taking over if that field is cleared.
export function modelFields(preset: Preset, model: string): { model: string; advModel: string } {
  if (!preset.models.length || preset.models.some(m => m.id === model)) return { model, advModel: '' };
  return { model: defaultModel(preset), advModel: model };
}

// The host a configuration sends its key and text to, when the reader should be told
// before saving: a custom provider, or a preset whose base URL was changed. '' when
// the preset's own address is used or the URL is not valid yet.
export function customHost(preset: Preset, config: ProviderConfig): string {
  if (preset.kind === 'on-device') return '';
  const custom = preset.group === 'custom' || (!!config.baseUrl && config.baseUrl.trim() !== preset.baseUrl);
  if (!custom) return '';
  try {
    return hostOf(resolveBaseUrl(preset, config));
  } catch {
    return '';
  }
}

// Exactly what mergeHeaders in providers/http.ts sends: a line accepted here but dropped
// there would be saved and never sent. Keep the two in step.
const HEADER_NAME = /^[A-Za-z0-9-]{1,100}$/;
const HEADER_VALUE_BAD = /[^\t\x20-\x7e\xa0-\xff]/;

// "Name: value" lines -> headers. Header names that carry keys or cookies are refused
// (mergeHeaders drops them anyway); problems are reported by line number.
export function parseHeaderLines(text: string): { headers: Record<string, string>; badLines: number[] } {
  const headers: Record<string, string> = {};
  const badLines: number[] = [];
  String(text ?? '')
    .split(/\r?\n/)
    .forEach((line, i) => {
      if (!line.trim()) return;
      const colon = line.indexOf(':');
      const name = colon > 0 ? line.slice(0, colon).trim() : '';
      const value = colon > 0 ? line.slice(colon + 1).trim() : '';
      if (!HEADER_NAME.test(name) || !value || value.length > 1000 || FORBIDDEN_EXTRA_HEADERS.has(name.toLowerCase()) || HEADER_VALUE_BAD.test(value)) {
        badLines.push(i + 1);
        return;
      }
      headers[name] = value;
    });
  return { headers, badLines };
}

export function formatHeaderLines(headers: Record<string, string> | undefined): string {
  return Object.entries(headers ?? {})
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n');
}

// ---------------------------------------------------------------------------
// Connection test.

export interface ConnectionTestArgs {
  config: ProviderConfig;
  target: TargetLang;
  signal: AbortSignal;
  // The key the reader just typed; when empty, the saved one is used.
  typedKey?: string;
  readSavedKey: () => Promise<string>;
  deps: Omit<AdapterDeps, 'getKey'>;
  presets?: Preset[];
}

export async function runConnectionTest(args: ConnectionTestArgs): Promise<TestResult> {
  const typed = args.typedKey && args.typedKey.trim() ? normalizeKey(args.typedKey) : '';
  const adapter = createAdapter(
    args.config,
    { ...args.deps, getKey: typed ? async () => typed : args.readSavedKey },
    args.presets,
  );
  return adapter.test(args.target, args.signal);
}

// ---------------------------------------------------------------------------
// Plain advice for an error (design 12, step 6). `key` is an i18n key; `detail` is the
// provider's message, redacted again with every secret the screen holds.

export interface Advice {
  key: string;
  detail?: string;
}

const ON_DEVICE_ADVICE: Record<string, string> = {
  on_device_unsupported: 'translation_advice_on_device_unsupported',
  on_device_not_installed: 'translation_advice_on_device_not_installed',
  on_device_wifi_required: 'translation_advice_on_device_wifi',
  on_device_download_failed: 'translation_advice_on_device_download_failed',
  on_device_download_pending: 'translation_advice_on_device_download_pending',
  on_device_download_declined: 'translation_advice_on_device_declined',
};

const KIND_ADVICE: Record<string, string> = {
  auth: 'translation_advice_auth',
  payment: 'translation_advice_payment',
  quota: 'translation_advice_quota',
  rate_limit: 'translation_advice_rate_limit',
  overloaded: 'translation_advice_overloaded',
  bad_request: 'translation_advice_bad_request',
  not_found: 'translation_advice_not_found',
  context_length: 'translation_advice_bad_request',
  refusal: 'translation_advice_refusal',
  content_filter: 'translation_advice_refusal',
  bad_output: 'translation_advice_bad_output',
  network: 'translation_advice_network',
  timeout: 'translation_advice_network',
  aborted: 'translation_advice_aborted',
};

// Codes and kinds can come from a provider's response body, so own keys only: 'toString'
// must not find a function on Object.prototype and hand it to t() as a key.
function lookup(table: Record<string, string>, name: string | undefined): string | undefined {
  return typeof name === 'string' && Object.prototype.hasOwnProperty.call(table, name) ? table[name] : undefined;
}

export function adviceFor(e: unknown, secrets: (string | undefined | null)[] = []): Advice {
  if (!(e instanceof TranslationError)) return { key: 'translation_advice_unknown' };
  // Only for errors the on-device adapter built; a remote provider may send the same code.
  const onDevice = isOnDeviceError(e) ? lookup(ON_DEVICE_ADVICE, e.code) : undefined;
  if (onDevice) return { key: onDevice };
  if (e.kind === 'auth' && e.providerMessage === 'No API key') return { key: 'translation_advice_no_key' };
  // OpenAI's code, and what Gemini says: neither the key nor the account is at fault.
  const region = e.code === 'unsupported_country_region_territory' || /location is not supported/i.test(e.providerMessage ?? '');
  const key = region ? 'translation_advice_region' : lookup(KIND_ADVICE, e.kind) ?? 'translation_advice_unknown';
  const detail = e.providerMessage ? redact(e.providerMessage, secrets) : undefined;
  return detail ? { key, detail } : { key };
}
