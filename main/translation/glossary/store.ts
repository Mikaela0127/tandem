// Glossary storage in library.db (translation design, section 11, decision D1:
// backed up with the library). Created by migration from7to8.
//
// Every change bumps glossary_meta.rev in the same transaction; the translation
// cache stores that number with each paragraph, so paragraphs translated with an
// older glossary can be found (stale badge, step 2 item 6).

import type { SqlDb } from '../cache';
import {
  applicableEntries,
  type EntryKind,
  type Glossary,
  type GlossaryEntry,
  type GlossaryScope,
  type WorkKey,
} from './match';

export const GLOSSARY_SCHEMA: string[] = [
  `CREATE TABLE IF NOT EXISTS glossary (
     id          INTEGER PRIMARY KEY,
     name        TEXT NOT NULL,
     scope       TEXT NOT NULL CHECK (scope IN ('global', 'fandom', 'work')),
     scope_key   TEXT,
     source_url  TEXT,
     version     TEXT,
     maintainer  TEXT,
     enabled     INTEGER NOT NULL DEFAULT 1,
     updated_at  INTEGER NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS glossary_entry (
     id             INTEGER PRIMARY KEY,
     glossary_id    INTEGER NOT NULL REFERENCES glossary(id) ON DELETE CASCADE,
     source         TEXT NOT NULL,
     target         TEXT NOT NULL,
     kind           TEXT NOT NULL CHECK (kind IN ('name', 'term', 'keep')),
     case_sensitive INTEGER NOT NULL,
     note           TEXT
   )`,
  'CREATE INDEX IF NOT EXISTS glossary_entry_glossary ON glossary_entry (glossary_id)',
  `CREATE TABLE IF NOT EXISTS glossary_meta (
     id  INTEGER PRIMARY KEY CHECK (id = 1),
     rev INTEGER NOT NULL
   )`,
  'INSERT OR IGNORE INTO glossary_meta (id, rev) VALUES (1, 0)',
  // Names checked in translations and how many the translation did not use.
  `CREATE TABLE IF NOT EXISTS glossary_stats (
     glossary_id INTEGER PRIMARY KEY,
     checked     INTEGER NOT NULL DEFAULT 0,
     missed      INTEGER NOT NULL DEFAULT 0
   )`,
];

export interface GlossaryStats {
  checked: number;
  missed: number;
}

const KINDS: EntryKind[] = ['name', 'term', 'keep'];
const SCOPES: GlossaryScope[] = ['global', 'fandom', 'work'];
const BUMP: [string, unknown[]] = ['UPDATE glossary_meta SET rev = rev + 1 WHERE id = 1', []];

export interface NewGlossary {
  name: string;
  scope: GlossaryScope;
  scopeKey?: string | null;
  sourceUrl?: string | null;
  version?: string | null;
  maintainer?: string | null;
  enabled?: boolean;
}

export interface NewEntry {
  source: string;
  target: string;
  kind: EntryKind;
  caseSensitive: boolean;
  note?: string | null;
}

export class GlossaryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GlossaryError';
  }
}

function rows<T>(result: { rows: { length: number; item(i: number): any } }, map: (r: any) => T): T[] {
  const out: T[] = [];
  for (let i = 0; i < result.rows.length; i++) out.push(map(result.rows.item(i)));
  return out;
}

const toGlossary = (r: any): Glossary => ({
  id: Number(r.id),
  name: String(r.name),
  scope: r.scope,
  scopeKey: r.scope_key ?? null,
  sourceUrl: r.source_url ?? null,
  version: r.version ?? null,
  maintainer: r.maintainer ?? null,
  enabled: Number(r.enabled) === 1,
  updatedAt: Number(r.updated_at),
});

const toEntry = (r: any): GlossaryEntry => ({
  id: Number(r.id),
  glossaryId: Number(r.glossary_id),
  source: String(r.source),
  target: String(r.target),
  kind: r.kind,
  caseSensitive: Number(r.case_sensitive) === 1,
  note: r.note ?? null,
});

function cleanGlossary(g: NewGlossary): Required<NewGlossary> {
  const name = g.name.trim();
  if (!name) throw new GlossaryError('A glossary needs a name');
  if (!SCOPES.includes(g.scope)) throw new GlossaryError(`Unknown scope ${g.scope}`);
  const scopeKey = g.scope === 'global' ? null : (g.scopeKey ?? '').trim();
  if (g.scope !== 'global' && !scopeKey) throw new GlossaryError('A fandom or work glossary needs its tag or work id');
  return {
    name,
    scope: g.scope,
    scopeKey,
    sourceUrl: g.sourceUrl?.trim() || null,
    version: g.version ?? null,
    maintainer: g.maintainer ?? null,
    enabled: g.enabled ?? true,
  };
}

// A term is one line: line breaks inside it become one space, so a stored entry can
// always be written back to the line-based text format.
const oneLine = (s: string) => s.replace(/\s*[\r\n]+\s*/g, ' ').trim();

export function cleanEntry(e: NewEntry): NewEntry {
  const source = oneLine(e.source);
  if (!source) throw new GlossaryError('An entry needs a source term');
  if (!KINDS.includes(e.kind)) throw new GlossaryError(`Unknown kind ${e.kind}`);
  const target = e.kind === 'keep' ? source : oneLine(e.target);
  if (!target) throw new GlossaryError('An entry needs a translation');
  return { source, target, kind: e.kind, caseSensitive: !!e.caseSensitive, note: e.note?.trim() || null };
}

// Writes nothing if the glossary is gone (deleted while an editor or an import
// still held its id): foreign keys are not enforced in library.db.
const entryInsert = (glossaryId: number, e: NewEntry): [string, unknown[]] => [
  `INSERT INTO glossary_entry (glossary_id, source, target, kind, case_sensitive, note)
   SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM glossary WHERE id = ?)`,
  [glossaryId, e.source, e.target, e.kind, e.caseSensitive ? 1 : 0, e.note ?? null, glossaryId],
];

// A patch without its undefined keys, so they keep the stored value.
function defined<T extends object>(patch: T): Partial<T> {
  return Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as Partial<T>;
}

export class GlossaryStore {
  constructor(
    private db: SqlDb,
    private now: () => number = Date.now,
  ) {}

  async ensureSchema(): Promise<void> {
    for (const sql of GLOSSARY_SCHEMA) await this.db.executeSql(sql);
  }

  async rev(): Promise<number> {
    const [r] = await this.db.executeSql('SELECT rev FROM glossary_meta WHERE id = 1');
    return r.rows.length ? Number(r.rows.item(0).rev) : 0;
  }

  async listGlossaries(): Promise<Glossary[]> {
    const [r] = await this.db.executeSql('SELECT * FROM glossary ORDER BY scope, name, id');
    return rows(r, toGlossary);
  }

  async getGlossary(id: number): Promise<Glossary | null> {
    const [r] = await this.db.executeSql('SELECT * FROM glossary WHERE id = ?', [id]);
    return r.rows.length ? toGlossary(r.rows.item(0)) : null;
  }

  // Creates a glossary, with its entries if given, in one transaction. A second
  // call racing for the same id fails as a whole and writes nothing.
  async createGlossary(g: NewGlossary, entries: NewEntry[] = []): Promise<number> {
    const c = cleanGlossary(g);
    const clean = entries.map(cleanEntry);
    const [r] = await this.db.executeSql('SELECT COALESCE(MAX(id), 0) + 1 AS id FROM glossary');
    const id = Number(r.rows.item(0).id);
    await this.db.sqlBatch([
      [
        `INSERT INTO glossary (id, name, scope, scope_key, source_url, version, maintainer, enabled, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, c.name, c.scope, c.scopeKey, c.sourceUrl, c.version, c.maintainer, c.enabled ? 1 : 0, this.now()],
      ],
      ...clean.map(e => entryInsert(id, e)),
      BUMP,
    ]);
    return id;
  }

  async updateGlossary(id: number, patch: Partial<NewGlossary>): Promise<void> {
    const current = await this.getGlossary(id);
    if (!current) throw new GlossaryError(`No glossary ${id}`);
    const c = cleanGlossary({ ...current, ...defined(patch) });
    await this.db.sqlBatch([
      [
        `UPDATE glossary SET name = ?, scope = ?, scope_key = ?, source_url = ?, version = ?,
           maintainer = ?, enabled = ?, updated_at = ? WHERE id = ?`,
        [c.name, c.scope, c.scopeKey, c.sourceUrl, c.version, c.maintainer, c.enabled ? 1 : 0, this.now(), id],
      ],
      BUMP,
    ]);
  }

  // Entries go explicitly: ON DELETE CASCADE needs foreign keys turned on.
  async deleteGlossary(id: number): Promise<void> {
    await this.db.sqlBatch([
      ['DELETE FROM glossary_stats WHERE glossary_id = ?', [id]],
      ['DELETE FROM glossary_entry WHERE glossary_id = ?', [id]],
      ['DELETE FROM glossary WHERE id = ?', [id]],
      BUMP,
    ]);
  }

  async listEntries(glossaryId: number): Promise<GlossaryEntry[]> {
    const [r] = await this.db.executeSql(
      'SELECT * FROM glossary_entry WHERE glossary_id = ? ORDER BY source COLLATE NOCASE, id',
      [glossaryId],
    );
    return rows(r, toEntry);
  }

  async addEntry(glossaryId: number, e: NewEntry): Promise<void> {
    await this.db.sqlBatch([
      entryInsert(glossaryId, cleanEntry(e)),
      ['UPDATE glossary SET updated_at = ? WHERE id = ?', [this.now(), glossaryId]],
      BUMP,
    ]);
  }

  async updateEntry(id: number, e: NewEntry): Promise<void> {
    const c = cleanEntry(e);
    await this.db.sqlBatch([
      [
        'UPDATE glossary_entry SET source = ?, target = ?, kind = ?, case_sensitive = ?, note = ? WHERE id = ?',
        [c.source, c.target, c.kind, c.caseSensitive ? 1 : 0, c.note ?? null, id],
      ],
      BUMP,
    ]);
  }

  async deleteEntry(id: number): Promise<void> {
    await this.db.sqlBatch([['DELETE FROM glossary_entry WHERE id = ?', [id]], BUMP]);
  }

  // Replaces all entries of a glossary (re-import), in one transaction.
  async replaceEntries(glossaryId: number, entries: NewEntry[], meta: Partial<NewGlossary> = {}): Promise<void> {
    const current = await this.getGlossary(glossaryId);
    if (!current) throw new GlossaryError(`No glossary ${glossaryId}`);
    const c = cleanGlossary({ ...current, ...defined(meta) });
    await this.db.sqlBatch([
      ['DELETE FROM glossary_stats WHERE glossary_id = ?', [glossaryId]],
      ['DELETE FROM glossary_entry WHERE glossary_id = ?', [glossaryId]],
      ...entries.map(e => entryInsert(glossaryId, cleanEntry(e))),
      [
        'UPDATE glossary SET version = ?, maintainer = ?, source_url = ?, updated_at = ? WHERE id = ?',
        [c.version, c.maintainer, c.sourceUrl, this.now(), glossaryId],
      ],
      BUMP,
    ]);
  }

  // Adds name-check counts (readerSession's onTermCheck). Not a glossary change:
  // no revision bump. Counts for a deleted glossary are dropped.
  async recordChecks(counts: Map<number, GlossaryStats>): Promise<void> {
    const ops: [string, unknown[]][] = [];
    for (const [id, c] of counts) {
      ops.push(
        [
          `INSERT OR IGNORE INTO glossary_stats (glossary_id, checked, missed)
           SELECT ?, 0, 0 WHERE EXISTS (SELECT 1 FROM glossary WHERE id = ?)`,
          [id, id],
        ],
        [
          'UPDATE glossary_stats SET checked = checked + ?, missed = missed + ? WHERE glossary_id = ?',
          [c.checked, c.missed, id],
        ],
      );
    }
    if (ops.length) await this.db.sqlBatch(ops);
  }

  async entryCounts(): Promise<Map<number, number>> {
    const [r] = await this.db.executeSql(
      'SELECT glossary_id, COUNT(*) AS n FROM glossary_entry GROUP BY glossary_id',
    );
    return new Map(rows(r, x => [Number(x.glossary_id), Number(x.n)] as const));
  }

  async stats(): Promise<Map<number, GlossaryStats>> {
    const [r] = await this.db.executeSql('SELECT * FROM glossary_stats');
    return new Map(
      rows(r, x => [Number(x.glossary_id), { checked: Number(x.checked), missed: Number(x.missed) }] as const),
    );
  }

  // The entries that apply to a work, in priority order, and the revision they
  // belong to. The revision is read first: if a change lands in between, the
  // entries are newer than the label, which at worst marks paragraphs stale.
  async loadForWork(work: WorkKey): Promise<{ entries: GlossaryEntry[]; rev: number }> {
    const rev = await this.rev();
    const [g] = await this.db.executeSql('SELECT * FROM glossary WHERE enabled = 1');
    const glossaries = rows(g, toGlossary);
    if (!glossaries.length) return { entries: [], rev };
    const [e] = await this.db.executeSql(
      `SELECT e.* FROM glossary_entry e JOIN glossary g ON g.id = e.glossary_id
       WHERE g.enabled = 1 ORDER BY e.id`,
    );
    return { entries: applicableEntries(glossaries, rows(e, toEntry), work), rev };
  }
}
