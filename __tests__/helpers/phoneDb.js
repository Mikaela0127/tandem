import { DatabaseSync } from 'node:sqlite';

// react-native-sqlite-storage's promise interface over node:sqlite, in memory unless a file is named.
export function phoneDb(file = ':memory:') {
  // Phones start with foreign keys off, node:sqlite with them on.
  const raw = new DatabaseSync(file, { enableForeignKeyConstraints: false });
  const bind = v => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v);
  const exec = (sql, params = []) => {
    const st = raw.prepare(sql);
    const values = params.map(bind);
    if (st.columns().length) {
      const rows = st.all(...values);
      return { rows: { length: rows.length, item: i => rows[i] && { ...rows[i] } }, rowsAffected: 0 };
    }
    const r = st.run(...values);
    return {
      rows: { length: 0, item: () => undefined },
      rowsAffected: Number(r.changes),
      insertId: Number(r.lastInsertRowid),
    };
  };
  // As the plugin on both systems: it runs the statements after one that has failed too. If that one found
  // the phone full, SQLite has ended the transaction, and each of them counts for itself.
  const runAll = statements => {
    raw.exec('BEGIN');
    let failure;
    statements.forEach(([sql, params], i) => {
      try {
        if (i === db.fullAt) {
          raw.exec('ROLLBACK');
          throw new Error('database or disk is full');
        }
        exec(sql, params);
      } catch (e) {
        failure ??= e;
      }
    });
    if (raw.isTransaction) raw.exec(failure ? 'ROLLBACK' : 'COMMIT');
    if (failure) throw failure;
  };
  const db = {
    raw,
    // The statement of each transaction, counted from 0, that finds the phone full.
    fullAt: undefined,
    executeSql: async (sql, params) => [exec(sql, params)],
    transaction: async fn => {
      const statements = [];
      fn({ executeSql: (...statement) => statements.push(statement) });
      runAll(statements);
    },
    sqlBatch: async statements => runAll(statements),
    close: async () => {},
  };
  return db;
}
