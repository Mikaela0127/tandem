// AO3 tags translated from the reader's glossaries (translation design 11.1, sources
// 1 and 2): `name` and `term` entries that match a whole tag, and relationship tags
// split into names that each match an entry. Computed when a tag is shown, never
// stored, so a glossary change applies at once.

import type { GlossaryEntry } from '../glossary/match';
import { toTraditional } from '../opencc';
import type { TargetLang } from '../providers/types';

// One form per tag: NFC, whitespace runs as one space, trimmed.
export function normalizeTag(tag: string): string {
  return String(tag ?? '')
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface Relationship {
  names: string[];
  separators: string[]; // separators[i] stands between names[i] and names[i + 1]
}

// AO3 writes a romantic relationship "A/B" and a platonic one "A & B"; a tag can mix
// them ("A/B & C").
const SEPARATOR = /(\/| & )/;

// The names of a relationship tag and the separators between them, or null when the
// tag has no separator or a side is empty.
export function splitRelationship(tag: string): Relationship | null {
  const pieces = normalizeTag(tag).split(SEPARATOR);
  if (pieces.length < 3) return null;
  const names: string[] = [];
  const separators: string[] = [];
  pieces.forEach((piece, i) => {
    if (i % 2 === 0) names.push(piece.trim());
    else separators.push(piece);
  });
  return names.every(Boolean) ? { names, separators } : null;
}

export function joinRelationship(names: string[], separators: string[]): string {
  return names.reduce((out, name, i) => (i === 0 ? name : `${out}${separators[i - 1]}${name}`), '');
}

// What the glossary gives a whole text: the first entry in priority order whose source
// equals it (ignoring case unless the entry is case-sensitive). A `keep` entry gives the
// text itself: it stays in the original and is never sent.
export function glossaryWholeMatch(text: string, entries: readonly GlossaryEntry[]): string | null {
  const norm = normalizeTag(text);
  if (!norm) return null;
  const lower = norm.toLowerCase();
  for (const entry of entries) {
    const source = normalizeTag(entry.source);
    if (!source) continue;
    if (entry.caseSensitive ? source !== norm : source.toLowerCase() !== lower) continue;
    if (entry.kind === 'keep') return norm;
    const target = normalizeTag(entry.target);
    if (target) return target;
  }
  return null;
}

// The glossary's translation of a tag: the whole tag, else every name of a relationship
// tag joined with the same separators. Shared glossaries are almost all in Simplified
// Chinese, so a Traditional target gets an OpenCC conversion, as machine translation
// does (design 11).
export function glossaryTagTranslation(
  tag: string,
  entries: readonly GlossaryEntry[],
  target: TargetLang,
): string | null {
  if (!entries.length) return null;
  let out = glossaryWholeMatch(tag, entries);
  if (out == null) {
    const relationship = splitRelationship(tag);
    if (relationship) {
      const names = relationship.names.map(name => glossaryWholeMatch(name, entries));
      if (names.every((n): n is string => n != null)) out = joinRelationship(names, relationship.separators);
    }
  }
  if (out == null) return null;
  return target === 'zh-Hant' ? toTraditional(out) : out;
}
