// The reader's provider configurations (design section 12). Non-secret settings live in
// AsyncStorage under TRANSLATION_SETTINGS_KEY; keys live only in the keychain
// (keys.ts). High-risk code: see ~/.claude/CLAUDE.md review rules.
//
// Rules kept here:
// - Every change runs through one queue, so two saves never interleave.
// - Changing where a configuration sends its key (preset, base URL, URL fields)
//   deletes the saved key before the new configuration is written. keys.ts also
//   refuses a key whose recorded endpoint differs, so a crash between steps can lose
//   a key but never send it elsewhere.
// - Deleting a configuration deletes its key first.
// - iOS keeps keychain items after the app is deleted. The first launch of an install
//   (no install marker in AsyncStorage) deletes every tandem.translation.* item left
//   from an earlier install, before any key can be saved. Later launches delete items
//   whose configuration no longer exists.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { bindingFor, CONFIG_ID, deleteKey, listKeyConfigIds, normalizeKey, saveKey } from './keys';
import { MODEL_ID } from './providers/http';
import { PRESETS } from './providers/presets';
import { checkConfig } from './providers/registry';
import { Limits, Preset, ProviderConfig, TargetLang, TranslationError } from './providers/types';

export const TRANSLATION_SETTINGS_KEY = 'TranslationSettings';
export const INSTALL_MARKER_KEY = 'TranslationInstallMarker';

// AsyncStorage keys that stay with this device: a backup neither carries them nor
// replaces them (storage/Backups.js). The settings name hosts and may hold header
// values such as gateway tokens; the marker vouches for this install's keychain items.
export const DEVICE_ONLY_STORAGE_KEYS: readonly string[] = [TRANSLATION_SETTINGS_KEY, INSTALL_MARKER_KEY];

export const MAX_INSTRUCTIONS = 2000;

export interface TranslationSettings {
  version: 1;
  configs: ProviderConfig[];
  activeId: string | null;
  target: TargetLang;
}

// The target before the reader chooses one: follows the app language
// (LanguageManager.js calls setDefaultTargetLang).
let defaultTarget: TargetLang = 'zh-Hans';

export function setDefaultTargetLang(target: TargetLang): void {
  if (target === 'zh-Hans' || target === 'zh-Hant') defaultTarget = target;
}

export function defaultSettings(target: TargetLang = defaultTarget): TranslationSettings {
  return { version: 1, configs: [], activeId: null, target };
}

function bad(message: string): TranslationError {
  return new TranslationError('bad_request', { providerMessage: message });
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

function stringRecord(v: unknown, maxEntries: number): Record<string, string> | undefined {
  if (!isRecord(v)) return undefined;
  const out: Record<string, string> = {};
  let n = 0;
  for (const [k, val] of Object.entries(v)) {
    if (typeof val !== 'string' || !k || k.length > 100 || val.length > 1000) continue;
    if (++n > maxEntries) break;
    out[k] = val;
  }
  return Object.keys(out).length ? out : undefined;
}

const LIMIT_NAMES: (keyof Limits)[] = ['concurrency', 'rpm', 'batchSegments', 'batchChars'];

// Keeps only known fields of the right type, so whatever is stored or passed in, a
// configuration has the shape the registry checks. Returns null when it is unusable.
export function sanitizeConfig(raw: unknown): ProviderConfig | null {
  if (!isRecord(raw)) return null;
  const { id, presetId, model } = raw;
  if (typeof id !== 'string' || !CONFIG_ID.test(id)) return null;
  if (typeof presetId !== 'string' || !presetId) return null;
  if (typeof model !== 'string' || !MODEL_ID.test(model)) return null;
  const config: ProviderConfig = { id, presetId, model };
  if (typeof raw.baseUrl === 'string' && raw.baseUrl.trim()) config.baseUrl = raw.baseUrl.trim();
  const values = stringRecord(raw.values, 20);
  if (values) config.values = values;
  const headers = stringRecord(raw.extraHeaders, 20);
  if (headers) config.extraHeaders = headers;
  if (raw.temperature === null || (typeof raw.temperature === 'number' && Number.isFinite(raw.temperature))) {
    config.temperature = raw.temperature as number | null;
  }
  if (isRecord(raw.limits)) {
    const limits: Partial<Limits> = {};
    for (const name of LIMIT_NAMES) {
      const v = raw.limits[name];
      if (typeof v === 'number' && Number.isFinite(v)) limits[name] = v;
    }
    if (Object.keys(limits).length) config.limits = limits;
  }
  if (typeof raw.instructions === 'string' && raw.instructions.trim()) {
    config.instructions = raw.instructions.trim().slice(0, MAX_INSTRUCTIONS);
  }
  if (typeof raw.allowCellular === 'boolean') config.allowCellular = raw.allowCellular;
  return config;
}

// ok is false when stored settings exist but cannot be read; callers must then not
// treat "no configurations" as fact (no orphan cleanup).
export function parseSettings(text: string | null): { settings: TranslationSettings; ok: boolean } {
  if (text == null) return { settings: defaultSettings(), ok: true };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { settings: defaultSettings(), ok: false };
  }
  if (!isRecord(raw) || raw.version !== 1 || !Array.isArray(raw.configs)) {
    return { settings: defaultSettings(), ok: false };
  }
  const seen = new Set<string>();
  const configs: ProviderConfig[] = [];
  for (const c of raw.configs) {
    const config = sanitizeConfig(c);
    if (config && !seen.has(config.id)) {
      seen.add(config.id);
      configs.push(config);
    }
  }
  const target: TargetLang = raw.target === 'zh-Hant' ? 'zh-Hant' : 'zh-Hans';
  const activeId = typeof raw.activeId === 'string' && seen.has(raw.activeId) ? raw.activeId : null;
  return { settings: { version: 1, configs, activeId, target }, ok: true };
}

// ---------------------------------------------------------------------------
// One queue for every change.

let queue: Promise<unknown> = Promise.resolve();

function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function read(): Promise<{ settings: TranslationSettings; ok: boolean }> {
  return parseSettings(await AsyncStorage.getItem(TRANSLATION_SETTINGS_KEY));
}

// For changes: settings that exist but cannot be read (corrupt, or written by a newer
// version) must not be replaced by defaults plus the change, which would lose them.
async function readForChange(): Promise<TranslationSettings> {
  const { settings, ok } = await read();
  if (!ok) throw bad('Saved translation settings cannot be read');
  return settings;
}

async function write(settings: TranslationSettings): Promise<void> {
  await AsyncStorage.setItem(TRANSLATION_SETTINGS_KEY, JSON.stringify(settings));
}

// ---------------------------------------------------------------------------
// Install marker and leftover keys.

let initDone: Promise<void> | null = null;

async function runInit(): Promise<void> {
  // A read error throws here: nothing is deleted and no key may be saved until a
  // later attempt succeeds.
  const marker = await AsyncStorage.getItem(INSTALL_MARKER_KEY);
  if (marker == null) {
    // First launch of this install: anything under our prefix is from an earlier one.
    for (const id of await listKeyConfigIds()) await deleteKey(id);
    await AsyncStorage.setItem(INSTALL_MARKER_KEY, '1');
    return;
  }
  const { settings, ok } = await read();
  if (!ok) return;
  const known = new Set(settings.configs.map(c => c.id));
  for (const id of await listKeyConfigIds()) {
    if (!known.has(id)) await deleteKey(id);
  }
}

// Call once at app start; saving a key waits for it. Retried after a failure.
export function initTranslationKeys(): Promise<void> {
  if (!initDone) {
    initDone = serial(runInit).catch(e => {
      initDone = null;
      throw e;
    });
  }
  return initDone;
}

// For tests only.
export function _resetForTests(): void {
  queue = Promise.resolve();
  initDone = null;
}

// ---------------------------------------------------------------------------
// Public API.

export function loadTranslationSettings(): Promise<TranslationSettings> {
  return serial(async () => (await read()).settings);
}

export function newConfigId(presetId: string, now: number, random: number): string {
  const base = presetId.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+/, '').slice(0, 40) || 'config';
  const suffix = `${Math.floor(now).toString(36)}${Math.floor(random * 36 ** 4).toString(36)}`;
  return `${base}-${suffix}`.slice(0, 64);
}

export interface SaveOptions {
  // A new key to save; null deletes the saved key; undefined keeps it (if the
  // endpoint did not change).
  key?: string | null;
  makeActive?: boolean;
  presets?: Preset[];
}

// Saves (adds or replaces) a configuration. Returns the stored form.
export async function saveProviderConfig(input: ProviderConfig, opts: SaveOptions = {}): Promise<ProviderConfig> {
  const presets = opts.presets ?? PRESETS;
  const config = sanitizeConfig(input);
  if (!config) throw bad('Invalid configuration');
  const problems = checkConfig(config, presets);
  if (problems.length) throw bad(problems.join('; '));
  const binding = bindingFor(config, presets);
  // Check the key before anything changes, so a bad paste changes nothing.
  // An empty field means "keep the saved key".
  const newKey =
    typeof opts.key === 'string' && opts.key.trim() ? normalizeKey(opts.key) : opts.key === null ? null : undefined;
  if (newKey && !binding) throw bad('This provider does not use a key');

  await initTranslationKeys();
  return serial(async () => {
    const settings = await readForChange();
    const previous = settings.configs.find(c => c.id === config.id);
    // Key first: an endpoint change or an explicit removal deletes it before the new
    // configuration exists anywhere.
    if ((previous && bindingFor(previous, presets) !== binding) || newKey === null || !binding) {
      await deleteKey(config.id);
    }
    const configs = settings.configs.filter(c => c.id !== config.id);
    configs.push(config);
    const activeId = opts.makeActive || !settings.activeId ? config.id : settings.activeId;
    await write({ ...settings, configs, activeId });
    if (newKey) await saveKey(config, newKey, presets);
    return config;
  });
}

export async function deleteProviderConfig(id: string): Promise<void> {
  if (!CONFIG_ID.test(id)) throw bad('Invalid configuration id');
  await initTranslationKeys();
  return serial(async () => {
    const settings = await readForChange();
    await deleteKey(id);
    const configs = settings.configs.filter(c => c.id !== id);
    const activeId = settings.activeId === id ? null : settings.activeId;
    await write({ ...settings, configs, activeId });
  });
}

export function setActiveConfig(id: string | null): Promise<void> {
  return serial(async () => {
    const settings = await readForChange();
    if (id !== null && !settings.configs.some(c => c.id === id)) throw bad('Unknown configuration');
    await write({ ...settings, activeId: id });
  });
}

export function setTargetLang(target: TargetLang): Promise<void> {
  if (target !== 'zh-Hans' && target !== 'zh-Hant') return Promise.reject(bad('Invalid target'));
  return serial(async () => {
    const settings = await readForChange();
    await write({ ...settings, target });
  });
}
