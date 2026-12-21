// Importing shared glossaries (translation design, section 11): from a link, a file
// or the ao3-chinese community index. Fetched only when the reader asks; nothing is
// bundled, since each file has its own author.

import { parseGlossaryText, type ParsedGlossary } from './textFormat';
import type { Glossary } from './match';
import type { GlossaryStore, NewGlossary } from './store';

export const COMMUNITY_INDEX_URL =
  'https://raw.githubusercontent.com/V-Lipset/ao3-chinese/main/glossaries/glossary-index.json';

const MAX_BYTES = 2 * 1024 * 1024;
const TIMEOUT_MS = 20000;

export class GlossaryImportError extends Error {
  constructor(
    readonly reason: 'url' | 'network' | 'too-large' | 'format',
    message: string,
  ) {
    super(message);
    this.name = 'GlossaryImportError';
  }
}

const ERROR_KEYS: Record<GlossaryImportError['reason'], string> = {
  url: 'glossary_import_error_url',
  network: 'glossary_import_error_network',
  'too-large': 'glossary_import_error_size',
  format: 'glossary_import_error_format',
};

// The i18n key that explains an import error, for both the import and the update.
export function importErrorKey(e: GlossaryImportError): string {
  return ERROR_KEYS[e.reason] ?? ERROR_KEYS.network;
}

// The hosts ao3-chinese itself accepts: GitHub raw files and jsDelivr's GitHub mirror.
export function isAllowedGlossaryUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(String(raw ?? '').trim());
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return false;
  if (url.hostname === 'raw.githubusercontent.com') return true;
  return url.hostname === 'cdn.jsdelivr.net' && url.pathname.startsWith('/gh/');
}

export interface IndexItem {
  name: string;
  tags: string[];
  url: string;
  maintainer: string | null;
  feedback: string | null;
}

export function parseIndex(json: unknown): IndexItem[] {
  if (!Array.isArray(json)) return [];
  const out: IndexItem[] = [];
  for (const x of json) {
    if (!x || typeof x !== 'object') continue;
    const o = x as Record<string, unknown>;
    if (o.visibility === false) continue;
    const name = typeof o.name === 'string' ? o.name.trim() : '';
    const url = typeof o.url === 'string' ? o.url.trim() : '';
    if (!name || !isAllowedGlossaryUrl(url)) continue;
    const feedback = typeof o.feedback === 'string' && /^https:\/\//.test(o.feedback) ? o.feedback : null;
    out.push({
      name,
      tags: Array.isArray(o.tags) ? o.tags.filter((t): t is string => typeof t === 'string') : [],
      url,
      maintainer: typeof o.maintainer === 'string' && o.maintainer.trim() ? o.maintainer.trim() : null,
      feedback,
    });
  }
  return out;
}

type Fetch = (url: string, init?: { signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

export async function fetchGlossaryText(url: string, fetchImpl: Fetch = fetch as unknown as Fetch): Promise<string> {
  if (!isAllowedGlossaryUrl(url)) {
    throw new GlossaryImportError('url', 'Only raw.githubusercontent.com and cdn.jsdelivr.net/gh links');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetchImpl(url, { signal: controller.signal });
    if (!res.ok) throw new GlossaryImportError('network', `HTTP ${res.status}`);
    const text = await res.text();
    if (text.length > MAX_BYTES) throw new GlossaryImportError('too-large', 'The file is too large');
    return text;
  } catch (e) {
    if (e instanceof GlossaryImportError) throw e;
    throw new GlossaryImportError('network', String((e as Error)?.message ?? e));
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchIndex(fetchImpl?: Fetch): Promise<IndexItem[]> {
  const text = await fetchGlossaryText(COMMUNITY_INDEX_URL, fetchImpl);
  try {
    return parseIndex(JSON.parse(text));
  } catch {
    throw new GlossaryImportError('format', 'The index is not JSON');
  }
}

export function parseOrThrow(text: string): ParsedGlossary {
  try {
    return parseGlossaryText(text);
  } catch (e) {
    throw new GlossaryImportError('format', String((e as Error)?.message ?? e));
  }
}

// The work tag a glossary is most likely for: a tag that starts with the glossary's
// name ("BanG Dream" for "BanG Dream! (Anime)"), or equals one of its index tags.
export function suggestFandom(names: string[], workTags: string[]): string | null {
  const wanted = names.map(n => n.trim().toLowerCase()).filter(n => n.length >= 2);
  for (const tag of workTags) {
    const t = tag.trim().toLowerCase();
    if (wanted.some(n => t === n || t.startsWith(n))) return tag;
  }
  return null;
}

// A file name without its folder and extension, decoded: the default glossary name.
export function nameFromUrl(url: string): string {
  const last = String(url).split(/[?#]/)[0].split('/').pop() ?? '';
  let name = last;
  try {
    name = decodeURIComponent(last);
  } catch {
    // keep it as written
  }
  return name.replace(/\.txt$/i, '').trim() || 'Glossary';
}

// Fetches an imported glossary again; replaces its entries when the version changed.
export async function updateFromSource(
  store: GlossaryStore,
  g: Glossary,
  fetchImpl?: Fetch,
): Promise<{ updated: boolean; version: string }> {
  if (!g.sourceUrl) throw new GlossaryImportError('url', 'Not an imported glossary');
  const parsed = parseOrThrow(await fetchGlossaryText(g.sourceUrl, fetchImpl));
  if (parsed.version === g.version) return { updated: false, version: parsed.version };
  const meta: Partial<NewGlossary> = { version: parsed.version, maintainer: parsed.maintainer };
  await store.replaceEntries(g.id, parsed.entries, meta);
  return { updated: true, version: parsed.version };
}
