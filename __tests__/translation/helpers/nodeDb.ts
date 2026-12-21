// SQLite for tests: Node's built-in node:sqlite behind the promise interface of
// react-native-sqlite-storage that cache.ts uses.
import { DatabaseSync } from 'node:sqlite';
import type { SqlDb, SqlResult } from '../../../main/translation/cache';

export function nodeDb(): SqlDb & { raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:');
  const exec = (sql: string, params: unknown[] = []): SqlResult => {
    const st = raw.prepare(sql);
    if (st.columns().length) {
      const rows = st.all(...(params as any[]));
      return { rows: { length: rows.length, item: (i: number) => rows[i] } };
    }
    const r = st.run(...(params as any[]));
    return { rows: { length: 0, item: () => undefined }, rowsAffected: Number(r.changes) };
  };
  return {
    raw,
    async executeSql(sql, params) {
      return [exec(sql, params)];
    },
    async sqlBatch(statements) {
      raw.exec('BEGIN');
      try {
        for (const [sql, params] of statements) exec(sql, params);
        raw.exec('COMMIT');
      } catch (e) {
        raw.exec('ROLLBACK');
        throw e;
      }
    },
  };
}
