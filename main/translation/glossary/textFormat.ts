// The plain-text glossary format the ao3-chinese community shares (translation
// design, section 11), read and written. Written from the format as documented
// there, not ported from their parser.
//
//   版本号：1.0.1            required ("version"); also 维护者 / maintainer,
//   维护者：someone          更新时间 / last_updated
//   词条                     names: case-sensitive
//   Wakaba Mutsumi = 若叶 睦
//   通用词条                 general terms: case-insensitive
//   Hypercube：异方晶
//   禁翻词条                 keep as written, one per line
//   EDGE
//   正则表达式               regex: skipped and counted

import { cleanEntry, type NewEntry } from './store';

export interface ParsedGlossary {
  version: string;
  maintainer: string | null;
  updated: string | null;
  entries: NewEntry[];
  skippedRegex: number;
  skippedLines: number; // lines that could not be read as an entry
}

export class GlossaryFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GlossaryFormatError';
  }
}

type Section = 'name' | 'term' | 'keep' | 'regex' | null;

// Maps, not object literals: a line such as "constructor" must not find a prototype
// member and be taken for a section.
const SECTIONS = new Map<string, Section>([
  ['词条', 'name'],
  ['terms', 'name'],
  ['通用词条', 'term'],
  ['general terms', 'term'],
  ['禁翻词条', 'keep'],
  ['forbidden terms', 'keep'],
  ['正则表达式', 'regex'],
  ['regex', 'regex'],
]);

const META = new Map<string, 'version' | 'maintainer' | 'updated'>([
  ['版本号', 'version'],
  ['version', 'version'],
  ['维护者', 'maintainer'],
  ['maintainer', 'maintainer'],
  ['更新时间', 'updated'],
  ['last_updated', 'updated'],
]);

const SEPARATORS = new Set([':', '：', '=', '＝']);
const QUOTES: Record<string, string> = { '"': '"', '“': '”', "'": "'" };

// Where a part that opens with a quote at `from` (after spaces) ends: after its first
// closing quote. `from` when the part is not quoted or the quote is never closed. A
// quote inside a word is an apostrophe ("Girls' School").
function afterQuoted(line: string, from: number): number {
  const lead = line.length - line.slice(from).trimStart().length;
  const close = QUOTES[line[lead]];
  if (!close) return from;
  const end = line.indexOf(close, lead + 1);
  return end < 0 ? from : end + 1;
}

// Where the search for a separator or a comment may start: after a quoted source.
const afterQuotedSource = (line: string) => afterQuoted(line, 0);

// Splits at the first separator outside a quoted source: [source, separator, target].
function splitEntry(line: string): [string, string, string] | null {
  for (let i = afterQuotedSource(line); i < line.length; i++) {
    if (SEPARATORS.has(line[i])) return [line.slice(0, i), line[i], line.slice(i + 1)];
  }
  return null;
}

function unquote(s: string): string {
  const t = s.trim();
  const close = QUOTES[t[0]];
  return close && t.length >= 2 && t.endsWith(close) ? t.slice(1, -1) : t;
}

// Comments: a line starting with //, or // after a space outside a quoted source or
// a quoted target (the export quotes a target that holds " //").
function stripComment(line: string): string {
  if (/^\s*\/\//.test(line)) return '';
  let split = false;
  for (let i = Math.max(1, afterQuotedSource(line)); i < line.length - 1; i++) {
    if (line[i] === '/' && line[i + 1] === '/' && /\s/.test(line[i - 1])) return line.slice(0, i);
    if (!split && SEPARATORS.has(line[i])) {
      split = true;
      i = afterQuoted(line, i + 1) - 1;
    }
  }
  return line;
}

const trimEnd = (s: string) => s.trim().replace(/[,，]+$/, '').trim();

const sectionOf = (line: string) => SECTIONS.get(line.toLowerCase()) ?? SECTIONS.get(line);

function tryEntry(e: NewEntry, out: NewEntry[]): boolean {
  try {
    out.push(cleanEntry(e));
    return true;
  } catch {
    return false;
  }
}

export function parseGlossaryText(text: string): ParsedGlossary {
  const meta: { version: string | null; maintainer: string | null; updated: string | null } = {
    version: null,
    maintainer: null,
    updated: null,
  };
  const entries: NewEntry[] = [];
  let section: Section = null;
  let skippedRegex = 0;
  let skippedLines = 0;

  for (const rawLine of String(text ?? '').replace(/^\uFEFF/, '').split(/\r\n?|\n/)) {
    const line = trimEnd(stripComment(rawLine));
    if (!line) continue;

    const header = sectionOf(line);
    if (header !== undefined) {
      section = header;
      continue;
    }

    const split = splitEntry(line);
    const metaKey = split ? META.get(split[0].trim().toLowerCase()) ?? META.get(split[0].trim()) : undefined;
    if (split && metaKey && section === null) {
      meta[metaKey] = split[2].trim() || null;
      continue;
    }

    if (section === 'regex') {
      skippedRegex += 1;
      continue;
    }
    if (section === 'keep') {
      if (!tryEntry({ source: unquote(line), target: '', kind: 'keep', caseSensitive: true }, entries)) {
        skippedLines += 1;
      }
      continue;
    }
    if (section === null || !split) {
      skippedLines += 1;
      continue;
    }

    const [rawSource, sep, rawTarget] = split;
    const source = unquote(rawSource);
    const target = unquote(rawTarget);
    const kind = section;
    const caseSensitive = section === 'name';
    if (!tryEntry({ source, target, kind, caseSensitive }, entries)) {
      skippedLines += 1;
      continue;
    }
    // "A B = 甲 乙": also one entry per word when the word counts match.
    if (sep === '=' || sep === '＝') {
      const words = source.split(/\s+/).filter(Boolean);
      const targets = target.split(/\s+/).filter(Boolean);
      if (words.length > 1 && words.length === targets.length) {
        words.forEach((w, i) => tryEntry({ source: w, target: targets[i], kind, caseSensitive }, entries));
      }
    }
  }

  if (!meta.version) throw new GlossaryFormatError('The file has no version line (版本号)');
  return { version: meta.version, maintainer: meta.maintainer, updated: meta.updated, entries, skippedRegex, skippedLines };
}

// A value in quotes the reader takes off again: the first pair whose closing mark the
// value does not hold, since a quoted part ends at its first closing mark. null when
// it holds all three.
function quoted(s: string): string | null {
  const pair = Object.entries(QUOTES).find(([, close]) => !s.includes(close));
  return pair ? `${pair[0]}${s}${pair[1]}` : null;
}

// The line format has no escapes: a line break inside a value becomes a space.
const oneLine = (s: string) => s.replace(/\s*[\r\n]+\s*/g, ' ');

// A source is quoted when it holds punctuation, as the community does, and a keep
// entry also when it reads as a section name. A source that holds all three closing
// marks goes unquoted when the reader can take it as written; failing that (the
// format cannot hold it), it loses its straight quotes.
function writeSource(s: string, keep: boolean): string {
  if (!/[:：=＝"“”'/,，]/.test(s) && !(keep && sectionOf(s) !== undefined)) return s;
  const plain =
    !/(^|\s)\/\//.test(s) &&
    !QUOTES[s[0]] &&
    (keep ? !/[,，]$/.test(s) && sectionOf(s) === undefined : ![...s].some(c => SEPARATORS.has(c)));
  return quoted(s) ?? (plain ? s : `"${s.replace(/"/g, '')}"`);
}

// A target is quoted only when the reader would otherwise change it: a trailing comma
// (stripped), " //" (a comment) or a leading quote mark (taken off). One that holds
// all three closing marks and " //" still loses its end: the format cannot hold it.
function writeTarget(s: string): string {
  if (!/[,，]$/.test(s) && !/\s\/\//.test(s) && !QUOTES[s[0]]) return s;
  return quoted(s) ?? `"${s}"`;
}

// Writes entries in the same format, so the reader's glossaries can be shared back.
// The format keeps no case setting and no note: on import, names and keep entries
// match case and terms ignore it, as their section says.
export function formatGlossaryText(
  meta: { version: string; maintainer?: string | null; updated?: string | null },
  entries: NewEntry[],
): string {
  const lines = [`版本号：${oneLine(meta.version)}`];
  if (meta.maintainer) lines.push(`维护者：${oneLine(meta.maintainer)}`);
  if (meta.updated) lines.push(`更新时间：${oneLine(meta.updated)}`);
  const block = (title: string, kind: NewEntry['kind'], render: (e: NewEntry) => string) => {
    const list = entries.filter(e => e.kind === kind);
    if (list.length) lines.push('', title, ...list.map(render));
  };
  const pair = (e: NewEntry) => `${writeSource(oneLine(e.source), false)}：${writeTarget(oneLine(e.target))}`;
  block('词条', 'name', pair);
  block('通用词条', 'term', pair);
  block('禁翻词条', 'keep', e => writeSource(oneLine(e.source), true));
  return `${lines.join('\n')}\n`;
}
