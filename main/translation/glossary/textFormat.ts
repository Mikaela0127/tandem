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

const SECTIONS: Record<string, Section> = {
  词条: 'name',
  terms: 'name',
  通用词条: 'term',
  'general terms': 'term',
  禁翻词条: 'keep',
  'forbidden terms': 'keep',
  正则表达式: 'regex',
  regex: 'regex',
};

const META: Record<string, 'version' | 'maintainer' | 'updated'> = {
  版本号: 'version',
  version: 'version',
  维护者: 'maintainer',
  maintainer: 'maintainer',
  更新时间: 'updated',
  last_updated: 'updated',
};

const SEPARATORS = new Set([':', '：', '=', '＝']);
const QUOTES: Record<string, string> = { '"': '"', '“': '”', "'": "'" };

// Where the search for a separator or a comment may start: after the closing quote
// when the line opens with one (a quoted source), else at the start. A quote inside
// a word is an apostrophe ("Girls' School").
function afterQuotedSource(line: string): number {
  const lead = line.length - line.trimStart().length;
  const close = QUOTES[line[lead]];
  if (!close) return 0;
  const end = line.indexOf(close, lead + 1);
  return end < 0 ? 0 : end + 1;
}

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

// Comments: a line starting with //, or // after a space outside a quoted source.
function stripComment(line: string): string {
  if (/^\s*\/\//.test(line)) return '';
  for (let i = Math.max(1, afterQuotedSource(line)); i < line.length - 1; i++) {
    if (line[i] === '/' && line[i + 1] === '/' && /\s/.test(line[i - 1])) return line.slice(0, i);
  }
  return line;
}

const trimEnd = (s: string) => s.trim().replace(/[,，]+$/, '').trim();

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

  for (const rawLine of String(text ?? '').replace(/^﻿/, '').split(/\r\n?|\n/)) {
    const line = trimEnd(stripComment(rawLine));
    if (!line) continue;

    const header = SECTIONS[line.toLowerCase()] ?? SECTIONS[line];
    if (header !== undefined) {
      section = header;
      continue;
    }

    const split = splitEntry(line);
    const metaKey = split ? META[split[0].trim().toLowerCase()] ?? META[split[0].trim()] : undefined;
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

// Writes entries in the same format, so the reader's glossaries can be shared back.
export function formatGlossaryText(
  meta: { version: string; maintainer?: string | null; updated?: string | null },
  entries: NewEntry[],
): string {
  const q = (s: string) => (/[:：=＝"“”'/,，]/.test(s) ? `"${s.replace(/"/g, '')}"` : s);
  const lines = [`版本号：${meta.version}`];
  if (meta.maintainer) lines.push(`维护者：${meta.maintainer}`);
  if (meta.updated) lines.push(`更新时间：${meta.updated}`);
  const block = (title: string, kind: NewEntry['kind'], render: (e: NewEntry) => string) => {
    const list = entries.filter(e => e.kind === kind);
    if (list.length) lines.push('', title, ...list.map(render));
  };
  block('词条', 'name', e => `${q(e.source)}：${e.target}`);
  block('通用词条', 'term', e => `${q(e.source)}：${e.target}`);
  block('禁翻词条', 'keep', e => q(e.source));
  return `${lines.join('\n')}\n`;
}
