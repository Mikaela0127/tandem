// Glossary entries that apply to a work, and the ones that occur in a text
// (translation design, section 11).
//
// Rules, as in ao3-chinese: the work's glossary, then glossaries of the work's
// fandoms, then global ones, the reader's own before imported ones; the first
// definition of a source term wins (case-sensitive and case-insensitive entries
// are different terms; where both match, the earlier one claims the text); longer
// terms match before shorter ones; word
// edges are required only where the term's edge is a letter or digit; single
// English words also match their simple plural.

import type { GlossaryHit } from '../providers/types';

export type GlossaryScope = 'global' | 'fandom' | 'work';
export type EntryKind = 'name' | 'term' | 'keep';

export interface Glossary {
  id: number;
  name: string;
  scope: GlossaryScope;
  scopeKey: string | null; // fandom tag or work id; null for global
  sourceUrl: string | null; // set for imported glossaries
  version: string | null;
  maintainer: string | null;
  enabled: boolean;
  updatedAt: number;
}

export interface GlossaryEntry {
  id: number;
  glossaryId: number;
  source: string;
  target: string; // equals source for 'keep'
  kind: EntryKind;
  caseSensitive: boolean;
  note: string | null;
}

export interface WorkKey {
  workId: string;
  fandoms: string[];
}

// What the prompt, machine translation and the adherence check need about a match.
export interface TermHit extends GlossaryHit {
  kind: EntryKind;
  caseSensitive: boolean;
  glossaryId: number;
  entryId: number;
}

// One place in a text claimed by an entry.
export interface TermSpan {
  start: number;
  end: number;
  entry: GlossaryEntry;
}

export const MAX_TERMS_PER_BATCH = 40;

const SCOPE_RANK: Record<GlossaryScope, number> = { work: 0, fandom: 1, global: 2 };

function applies(g: Glossary, work: WorkKey): boolean {
  if (!g.enabled) return false;
  if (g.scope === 'global') return true;
  if (g.scope === 'work') return g.scopeKey === work.workId;
  return g.scopeKey != null && work.fandoms.some(f => f.trim() === g.scopeKey!.trim());
}

// The entries that apply to a work, in priority order, one per source term.
export function applicableEntries(
  glossaries: Glossary[],
  entries: GlossaryEntry[],
  work: WorkKey,
): GlossaryEntry[] {
  const ordered = glossaries
    .filter(g => applies(g, work))
    .sort(
      (a, b) =>
        SCOPE_RANK[a.scope] - SCOPE_RANK[b.scope] ||
        Number(a.sourceUrl != null) - Number(b.sourceUrl != null) ||
        a.id - b.id,
    );
  const byGlossary = new Map<number, GlossaryEntry[]>();
  for (const e of entries) {
    const list = byGlossary.get(e.glossaryId);
    if (list) list.push(e);
    else byGlossary.set(e.glossaryId, [e]);
  }
  const seen = new Set<string>();
  const result: GlossaryEntry[] = [];
  for (const g of ordered) {
    for (const e of byGlossary.get(g.id) ?? []) {
      const source = e.source.trim();
      const key = e.caseSensitive ? `cs:${source}` : `ci:${source.toLowerCase()}`;
      if (!source || seen.has(key)) continue;
      seen.add(key);
      result.push(e);
    }
  }
  return result;
}

// Letters and digits of Latin, Greek and Cyrillic: the scripts that put spaces
// between words. Written as ranges because Hermes' support for \p{...} varies.
const WORD_CHAR = /[A-Za-z0-9À-ÖØ-öø-ɏͰ-ϿЀ-ӿ]/;
const isWordChar = (ch: string | undefined) => ch !== undefined && WORD_CHAR.test(ch);

// The term and, for a single English word, its simple plural.
export function wordForms(source: string): string[] {
  const word = source.trim();
  if (word.length < 2 || !/^[A-Za-z][A-Za-z'-]*[A-Za-z]$/.test(word)) return [word];
  if (/(s|x|z|ch|sh)$/i.test(word)) return [word, `${word}es`];
  if (/[^aeiou]y$/i.test(word)) return [word, `${word.slice(0, -1)}ies`];
  return [word, `${word}s`];
}

// Lower-cases one UTF-16 unit at a time so positions match the original text.
function lowerSameLength(text: string): string {
  let out = '';
  for (const ch of text) {
    const lower = ch.toLowerCase();
    out += lower.length === ch.length ? lower : ch;
  }
  return out;
}

interface Form {
  text: string;
  entry: GlossaryEntry;
  order: number;
}

// Every place in `text` an entry claims, in order of position. Longer forms claim
// first; `entries` must already be in priority order (applicableEntries). `text`
// should be NFC, as findTerms makes it.
export function locateTerms(text: string, entries: GlossaryEntry[]): TermSpan[] {
  const forms: Form[] = [];
  entries.forEach((entry, order) => {
    for (const raw of wordForms(entry.source)) {
      const form = raw.normalize('NFC');
      if (form) forms.push({ text: entry.caseSensitive ? form : lowerSameLength(form), entry, order });
    }
  });
  forms.sort((a, b) => b.text.length - a.text.length || a.order - b.order);

  const lowered = lowerSameLength(text);
  const spans: TermSpan[] = [];
  // One flag per text position: checking a match costs its length, not the
  // number of matches so far.
  const claimed = new Uint8Array(text.length);
  const overlaps = (start: number, end: number) => {
    for (let i = start; i < end; i++) if (claimed[i]) return true;
    return false;
  };
  for (const form of forms) {
    const haystack = form.entry.caseSensitive ? text : lowered;
    const len = form.text.length;
    const needsStart = isWordChar(form.text[0]);
    const needsEnd = isWordChar(form.text[len - 1]);
    for (let at = haystack.indexOf(form.text); at !== -1; at = haystack.indexOf(form.text, at + 1)) {
      const end = at + len;
      if (needsStart && isWordChar(text[at - 1])) continue;
      if (needsEnd && isWordChar(text[end])) continue;
      if (overlaps(at, end)) continue;
      claimed.fill(1, at, end);
      spans.push({ start: at, end, entry: form.entry });
    }
  }
  return spans.sort((a, b) => a.start - b.start);
}

export function toHit(entry: GlossaryEntry): TermHit {
  return {
    source: entry.source,
    target: entry.kind === 'keep' ? null : entry.target,
    kind: entry.kind,
    caseSensitive: entry.caseSensitive,
    glossaryId: entry.glossaryId,
    entryId: entry.id,
  };
}

// The glossary entries that occur in `text`, longest first, at most `limit`.
// `entries` must already be in priority order (applicableEntries).
export function findTerms(
  text: string,
  entries: GlossaryEntry[],
  limit = MAX_TERMS_PER_BATCH,
): TermHit[] {
  // NFC, as the cache does: a decomposed accent would otherwise hide a word edge.
  const spans = locateTerms(text.normalize('NFC'), entries);
  const seen = new Set<number>();
  const hits: TermHit[] = [];
  for (const span of spans) {
    if (seen.has(span.entry.id)) continue;
    seen.add(span.entry.id);
    hits.push(toHit(span.entry));
  }
  hits.sort((a, b) => b.source.length - a.source.length);
  return hits.slice(0, limit);
}
