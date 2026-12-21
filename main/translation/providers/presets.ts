// The shipped provider presets (translation design, section 4) and the checks every
// preset must pass. Presets are data: presets/providers.json is the single source; a
// test runs validatePreset over every entry so a bad edit fails CI, not the reader.

import { FORBIDDEN_EXTRA_HEADERS, MODEL_ID } from './http';
import rawPresets from '../presets/providers.json';
import { hostOf } from './http';
import { AdapterKind, ErrorKind, Preset, PresetGroup } from './types';

export const PRESETS: Preset[] = rawPresets as unknown as Preset[];

const GROUPS: readonly PresetGroup[] = ['on-device', 'free', 'china', 'international', 'mt', 'local', 'custom'];
const KINDS: readonly AdapterKind[] = ['openai-compatible', 'anthropic', 'deepl', 'google-v2', 'microsoft', 'niutrans', 'on-device'];
const MT_KINDS: readonly AdapterKind[] = ['deepl', 'google-v2', 'microsoft', 'niutrans'];
const ERROR_KINDS: readonly ErrorKind[] = [
  'auth',
  'payment',
  'quota',
  'rate_limit',
  'overloaded',
  'bad_request',
  'not_found',
  'context_length',
  'refusal',
  'content_filter',
  'bad_output',
  'network',
  'timeout',
  'aborted',
];
const TARGETS = ['zh-Hans', 'zh-Hant'] as const;

const PRESET_KEYS = new Set([
  'id',
  'name',
  'group',
  'kind',
  'baseUrl',
  'altBaseUrls',
  'chatPath',
  'modelsPath',
  'auth',
  'extraHeaders',
  'fields',
  'keyUrl',
  'docsUrl',
  'request',
  'response',
  'limits',
  'models',
  'freeModelsOnly',
  'free',
  'freeTextModel',
  'filtersExplicit',
  'errors',
  'targetCodes',
  'notices',
  'recommendOrder',
]);
const MODEL_KEYS = new Set([
  'id',
  'recommended',
  'free',
  'context',
  'reasoning',
  'reasoningOverhead',
  'neurons',
  'price',
  'extraBody',
  'anthropic',
  'noTemperature',
]);

const PRESET_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const FIELD_NAME = /^[A-Za-z0-9_]+$/;
const HEADER_NAME = /^[A-Za-z0-9-]+$/;
const URL_PATH = /^\/[A-Za-z0-9._~!$&'()*+,;=:@%/-]*$/;
const DOT_PATH = /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const PLACEHOLDER = /\{([A-Za-z0-9_]+)\}/g;

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isNonEmptyStr = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function compiles(pattern: string): boolean {
  try {
    new RegExp(`^(?:${pattern})$`);
    return true;
  } catch {
    return false;
  }
}

// A real calendar date in YYYY-MM-DD.
function isDate(s: unknown): boolean {
  if (!isStr(s) || !DATE.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s;
}

// An https URL that http.ts would accept as a base URL (strict host, no query, no
// credentials). Placeholders are replaced by a safe sample value first.
function isHttpsBase(url: string): boolean {
  return hostOf(url.replace(PLACEHOLDER, 'x')) !== '';
}

// A web page the setup screen may open (key page, docs). https only; query and
// fragment allowed, no credentials, no whitespace.
function isHttpsPage(url: unknown): boolean {
  return isStr(url) && /^https:\/\/[A-Za-z0-9.-]+\.[A-Za-z]{2,}(?:[/?#][^\s@\\]*)?$/.test(url);
}

function checkPrice(price: unknown, where: string, mt: boolean, out: string[]): void {
  if (!isObj(price)) {
    out.push(`${where}: price must be an object`);
    return;
  }
  if (price.currency !== 'USD' && price.currency !== 'CNY') out.push(`${where}: price.currency must be USD or CNY`);
  const unit = mt ? '1M characters' : '1M tokens';
  if (price.unit !== unit) out.push(`${where}: price.unit must be "${unit}"`);
  for (const k of ['input', 'cachedInput', 'output', 'perChar'] as const) {
    const v = price[k];
    if (v !== undefined && (!isNum(v) || v < 0)) out.push(`${where}: price.${k} must be a number >= 0`);
  }
  if (!mt && price.perChar !== undefined) out.push(`${where}: price.perChar is for machine translation`);
  if (mt && (price.input !== undefined || price.output !== undefined)) {
    out.push(`${where}: machine translation prices use perChar`);
  }
  if (price.note !== undefined && !isNonEmptyStr(price.note)) out.push(`${where}: price.note must be text`);
  if (!isDate(price.read)) out.push(`${where}: price.read must be a date YYYY-MM-DD`);
}

function checkModels(p: Obj, kind: AdapterKind, out: string[]): void {
  const models = p.models;
  if (!Array.isArray(models)) {
    out.push('models must be an array');
    return;
  }
  if (!models.length && p.freeTextModel !== true) out.push('models is empty and the preset has no free-text model');
  const ids = new Set<string>();
  let recommended = 0;
  models.forEach((m, i) => {
    const where = `models[${i}]`;
    if (!isObj(m)) {
      out.push(`${where} must be an object`);
      return;
    }
    for (const k of Object.keys(m)) if (!MODEL_KEYS.has(k)) out.push(`${where}: unknown field ${k}`);
    if (!isStr(m.id) || !MODEL_ID.test(m.id)) out.push(`${where}: invalid model id`);
    else if (ids.has(m.id)) out.push(`${where}: duplicate model id ${m.id}`);
    else ids.add(m.id);
    if (m.recommended === true) recommended++;
    else if (m.recommended !== undefined && m.recommended !== false) out.push(`${where}: recommended must be boolean`);
    if (m.free !== undefined && typeof m.free !== 'boolean') out.push(`${where}: free must be boolean`);
    if (m.context !== undefined && (!isInt(m.context) || m.context < 1000)) out.push(`${where}: context must be an integer >= 1000`);
    if (m.reasoning !== 'off' && m.reasoning !== 'minimal' && m.reasoning !== 'forced') {
      out.push(`${where}: reasoning must be off, minimal or forced`);
    }
    if (m.reasoningOverhead != null && (!isNum(m.reasoningOverhead) || m.reasoningOverhead < 1)) {
      out.push(`${where}: reasoningOverhead must be null or a multiplier >= 1`);
    }
    if (m.price !== undefined) {
      if (kind === 'on-device') out.push(`${where}: on-device translation has no price`);
      else checkPrice(m.price, where, MT_KINDS.includes(kind), out);
    }
    if (m.extraBody !== undefined && !isObj(m.extraBody)) out.push(`${where}: extraBody must be an object`);
    if (m.noTemperature !== undefined && typeof m.noTemperature !== 'boolean') out.push(`${where}: noTemperature must be boolean`);
    if (m.anthropic !== undefined) {
      if (kind !== 'anthropic') out.push(`${where}: anthropic options on a ${kind} preset`);
      else if (!isObj(m.anthropic)) out.push(`${where}: anthropic must be an object`);
      else {
        const { effort, thinking } = m.anthropic;
        if (effort !== undefined && effort !== 'low' && effort !== 'medium' && effort !== 'high') {
          out.push(`${where}: anthropic.effort must be low, medium or high`);
        }
        if (thinking !== undefined) {
          const t = isObj(thinking) ? thinking.type : undefined;
          if (!isObj(thinking) || Object.keys(thinking).length !== 1 || (t !== 'disabled' && t !== 'between_tools' && t !== 'adaptive')) {
            out.push(`${where}: anthropic.thinking must be {type: disabled | between_tools | adaptive}`);
          }
        }
      }
    }
  });
  if (models.length && recommended !== 1) out.push(`exactly one model must be recommended (found ${recommended})`);
  if (p.freeModelsOnly === true && models.some(m => isObj(m) && m.free === false)) {
    out.push('freeModelsOnly is set but a model is marked not free');
  }
}

function checkErrors(errors: unknown, out: string[]): void {
  if (!Array.isArray(errors)) {
    out.push('errors must be an array');
    return;
  }
  errors.forEach((s, i) => {
    const where = `errors[${i}]`;
    if (!isObj(s)) {
      out.push(`${where} must be an object`);
      return;
    }
    for (const k of Object.keys(s)) {
      if (!['kind', 'status', 'code', 'contains', 'header'].includes(k)) out.push(`${where}: unknown field ${k}`);
    }
    if (!ERROR_KINDS.includes(s.kind as ErrorKind)) out.push(`${where}: unknown kind ${String(s.kind)}`);
    if (s.status !== undefined && (!isInt(s.status) || s.status < 100 || s.status > 599)) out.push(`${where}: status must be an HTTP status`);
    if (s.code !== undefined && !isNonEmptyStr(s.code)) out.push(`${where}: code must be a non-empty string`);
    if (s.contains !== undefined && !isNonEmptyStr(s.contains)) out.push(`${where}: contains must be a non-empty string`);
    if (s.header !== undefined && (!isStr(s.header) || !HEADER_NAME.test(s.header))) out.push(`${where}: header must be a header name`);
    if (s.status === undefined && s.code === undefined && s.contains === undefined && s.header === undefined) {
      out.push(`${where}: needs at least one of status, code, contains, header`);
    }
    // A signal that matches every 2xx would turn successes into errors.
    if (isInt(s.status) && s.status >= 200 && s.status < 300) out.push(`${where}: status ${s.status} is a success`);
  });
}

// Problems found in one preset; an empty list means it can be shipped.
export function validatePreset(p: unknown): string[] {
  const out: string[] = [];
  if (!isObj(p)) return ['preset must be an object'];

  for (const k of Object.keys(p)) if (!PRESET_KEYS.has(k)) out.push(`unknown field ${k}`);

  if (!isStr(p.id) || !PRESET_ID.test(p.id)) out.push('id must be lowercase letters, digits and dashes');
  if (!isNonEmptyStr(p.name)) out.push('name is required');
  if (!GROUPS.includes(p.group as PresetGroup)) out.push(`unknown group ${String(p.group)}`);
  const kindOk = KINDS.includes(p.kind as AdapterKind);
  if (!kindOk) out.push(`unknown kind ${String(p.kind)}`);
  const kind = (kindOk ? p.kind : 'openai-compatible') as AdapterKind;
  const isCustom = p.group === 'custom';
  const mt = MT_KINDS.includes(kind);
  // On this phone: no host, no key, no price; the engine is the native module.
  const onDevice = kind === 'on-device';
  if (onDevice !== (p.group === 'on-device')) out.push('the on-device kind and the on-device group go together');
  if (onDevice) {
    for (const k of ['fields', 'altBaseUrls', 'extraHeaders', 'modelsPath', 'free'] as const) {
      if (p[k] !== undefined) out.push(`${k} is not used by on-device presets`);
    }
  }

  // Fields and placeholders.
  const fieldNames = new Map<string, boolean>(); // name -> required
  if (p.fields !== undefined) {
    if (!Array.isArray(p.fields)) out.push('fields must be an array');
    else
      p.fields.forEach((f, i) => {
        const where = `fields[${i}]`;
        if (!isObj(f)) {
          out.push(`${where} must be an object`);
          return;
        }
        if (!isStr(f.name) || !FIELD_NAME.test(f.name)) out.push(`${where}: invalid name`);
        else if (fieldNames.has(f.name)) out.push(`${where}: duplicate name ${f.name}`);
        else fieldNames.set(f.name, f.required === true);
        if (!isNonEmptyStr(f.label)) out.push(`${where}: label is required`);
        if (typeof f.required !== 'boolean') out.push(`${where}: required must be boolean`);
        if (!isNonEmptyStr(f.pattern) || !compiles(f.pattern)) out.push(`${where}: pattern must be a valid regular expression`);
        if (f.secret !== undefined && f.secret !== false) out.push(`${where}: secrets belong in the keychain, not in fields`);
      });
  }

  // Base URLs.
  if (!isStr(p.baseUrl)) out.push('baseUrl must be a string');
  else if (onDevice) {
    if (p.baseUrl !== '') out.push('on-device presets have no base URL (baseUrl must be empty)');
  } else if (p.baseUrl === '') {
    if (!isCustom) out.push('baseUrl is empty (only the custom preset may leave it to the reader)');
  } else {
    if (!isHttpsBase(p.baseUrl)) out.push('baseUrl must be https://host/path with no credentials or query');
    for (const m of p.baseUrl.matchAll(PLACEHOLDER)) {
      const name = m[1];
      if (!fieldNames.has(name)) out.push(`baseUrl placeholder {${name}} has no field`);
      else if (!fieldNames.get(name)) out.push(`baseUrl placeholder {${name}} must be a required field`);
    }
    if (/[{}]/.test(p.baseUrl.replace(PLACEHOLDER, ''))) out.push('baseUrl has a malformed placeholder');
  }
  if (p.altBaseUrls !== undefined) {
    if (!Array.isArray(p.altBaseUrls)) out.push('altBaseUrls must be an array');
    else
      p.altBaseUrls.forEach((a, i) => {
        if (!isObj(a) || !isNonEmptyStr(a.label) || !isStr(a.baseUrl) || !isHttpsBase(a.baseUrl)) {
          out.push(`altBaseUrls[${i}] must have a label and an https base URL`);
        } else {
          for (const m of a.baseUrl.matchAll(PLACEHOLDER)) {
            if (!fieldNames.get(m[1])) out.push(`altBaseUrls[${i}] placeholder {${m[1]}} needs a required field`);
          }
        }
      });
  }

  // Paths.
  if (kind === 'openai-compatible') {
    if (!isStr(p.chatPath) || !URL_PATH.test(p.chatPath)) out.push('chatPath must be a path starting with /');
  } else if (p.chatPath !== undefined) {
    out.push(`chatPath is only used by openai-compatible presets`);
  }
  if (p.modelsPath !== undefined && p.modelsPath !== null && (!isStr(p.modelsPath) || !URL_PATH.test(p.modelsPath))) {
    out.push('modelsPath must be null or a path starting with /');
  }

  // Auth: the key goes in a header, except for NiuTrans, whose API takes it as the
  // `apikey` body parameter.
  if (!isObj(p.auth) || !isStr(p.auth.header) || !isStr(p.auth.prefix)) out.push('auth must be {header, prefix}');
  else if (kind === 'niutrans') {
    if (p.auth.header !== '' || p.auth.prefix !== '') out.push('niutrans sends the key in the body: auth must be empty');
  } else if (onDevice) {
    if (p.auth.header !== '' || p.auth.prefix !== '') out.push('on-device presets use no key: auth must be empty');
  } else {
    if (!HEADER_NAME.test(p.auth.header)) out.push('auth.header must be a header name');
    if (/[\r\n]/.test(p.auth.prefix)) out.push('auth.prefix must be a single line');
  }
  if (p.extraHeaders !== undefined) {
    if (!isObj(p.extraHeaders)) out.push('extraHeaders must be an object');
    else
      for (const [k, v] of Object.entries(p.extraHeaders)) {
        if (!HEADER_NAME.test(k) || FORBIDDEN_EXTRA_HEADERS.has(k.toLowerCase())) out.push(`extraHeaders: ${k} is not allowed`);
        if (!isStr(v) || /[\r\n]/.test(v)) out.push(`extraHeaders: ${k} must be a single-line string`);
      }
  }

  // Pages.
  if (p.keyUrl !== null && !isHttpsPage(p.keyUrl)) out.push('keyUrl must be null or an https page');
  if (onDevice && p.keyUrl !== null) out.push('on-device presets use no key: keyUrl must be null');
  if (isCustom ? p.docsUrl !== '' && !isHttpsPage(p.docsUrl) : !isHttpsPage(p.docsUrl)) out.push('docsUrl must be an https page');

  // Request shape (LLM presets).
  if (p.request !== undefined) {
    if (mt || kind === 'anthropic' || onDevice) out.push(`request options are not used by ${kind} presets`);
    if (!isObj(p.request)) out.push('request must be an object');
    else {
      const r = p.request;
      if (r.maxTokensField !== undefined && r.maxTokensField !== 'max_tokens' && r.maxTokensField !== 'max_completion_tokens') {
        out.push('request.maxTokensField must be max_tokens or max_completion_tokens');
      }
      if (r.systemRole !== undefined && r.systemRole !== 'system' && r.systemRole !== 'developer') {
        out.push('request.systemRole must be system or developer');
      }
      if (r.temperature !== undefined && r.temperature !== null && (!isNum(r.temperature) || r.temperature < 0 || r.temperature > 2)) {
        out.push('request.temperature must be null or 0-2');
      }
      if (r.extraBody !== undefined && !isObj(r.extraBody)) out.push('request.extraBody must be an object');
    }
  } else if (kind === 'openai-compatible') {
    out.push('openai-compatible presets need request options');
  }
  if (p.response !== undefined) {
    const path = isObj(p.response) ? p.response.cachedInputPath : undefined;
    if (!isObj(p.response) || (path !== undefined && (!isStr(path) || !DOT_PATH.test(path)))) {
      out.push('response.cachedInputPath must be a dot path');
    }
  }

  // Limits.
  if (!isObj(p.limits)) out.push('limits is required');
  else {
    const l = p.limits;
    const range = (k: string, lo: number, hi: number) => {
      if (!isInt(l[k]) || (l[k] as number) < lo || (l[k] as number) > hi) out.push(`limits.${k} must be an integer ${lo}-${hi}`);
    };
    range('concurrency', 1, 16);
    range('rpm', 1, 6000);
    range('batchSegments', 1, 100);
    range('batchChars', 200, 50000);
  }

  checkModels(p, kind, out);

  // Free allowance.
  for (const k of ['freeModelsOnly', 'freeTextModel'] as const) {
    if (p[k] !== undefined && typeof p[k] !== 'boolean') out.push(`${k} must be boolean`);
  }
  if (p.freeTextModel === true && kind !== 'openai-compatible') out.push('freeTextModel is only for openai-compatible presets');
  if (p.free !== undefined) {
    const f = p.free;
    if (!isObj(f)) out.push('free must be an object');
    else {
      if (!['neurons', 'requests', 'tokens', 'characters'].includes(f.unit as string)) out.push('free.unit is unknown');
      if (f.perDay === undefined && f.perMonth === undefined) out.push('free needs perDay or perMonth');
      for (const k of ['perDay', 'perMonth'] as const) {
        if (f[k] !== undefined && (!isInt(f[k]) || (f[k] as number) <= 0)) out.push(`free.${k} must be a positive integer`);
      }
      if (!['daily-utc', 'monthly', 'once', 'unknown'].includes(String(f.resets))) {
        out.push('free.resets must be daily-utc, monthly, once or unknown');
      }
      if (f.resets === 'daily-utc' && f.perDay === undefined) out.push('free resets daily but has no perDay');
      if (f.resets === 'monthly' && f.perMonth === undefined) out.push('free resets monthly but has no perMonth');
    }
  }
  const inNeurons = isObj(p.free) && p.free.unit === 'neurons';
  for (const m of Array.isArray(p.models) ? p.models : []) {
    if (!isObj(m)) continue;
    const where = `model ${String(m.id)}`;
    if (m.neurons === undefined) {
      if (inNeurons) out.push(`${where}: a free allowance in neurons needs the model's neurons`);
      continue;
    }
    if (!inNeurons) out.push(`${where}: neurons is only for a free allowance in neurons`);
    const n = m.neurons;
    if (!isObj(n) || !isNum(n.input) || n.input < 0 || !isNum(n.output) || n.output < 0) {
      out.push(`${where}: neurons needs input and output numbers >= 0`);
    }
  }

  if (typeof p.filtersExplicit !== 'boolean') out.push('filtersExplicit must be boolean');
  checkErrors(p.errors, out);

  // Machine translation target codes.
  if (mt) {
    if (!isObj(p.targetCodes)) out.push('machine translation presets need targetCodes');
    else
      for (const t of TARGETS) {
        const code = p.targetCodes[t];
        if (!isStr(code) || !/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(code)) out.push(`targetCodes.${t} is missing or invalid`);
      }
  } else if (p.targetCodes !== undefined) {
    out.push('targetCodes are only for machine translation presets');
  }

  if (!Array.isArray(p.notices) || !p.notices.every(isNonEmptyStr)) out.push('notices must be a list of texts');
  if (!isNum(p.recommendOrder) || (p.recommendOrder as number) < 0) out.push('recommendOrder must be a number >= 0');

  return out;
}
