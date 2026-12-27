import { DatabaseSync } from 'node:sqlite';

// react-native-sqlite-storage's promise interface over node:sqlite.
export function phoneDb() {
  // Phones start with foreign keys off, node:sqlite with them on.
  const raw = new DatabaseSync(':memory:', { enableForeignKeyConstraints: false });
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
  return {
    raw,
    executeSql: async (sql, params) => [exec(sql, params)],
    transaction: async fn => {
      raw.exec('BEGIN');
      try {
        fn({ executeSql: exec });
        raw.exec('COMMIT');
      } catch (e) {
        raw.exec('ROLLBACK');
        throw e;
      }
    },
    close: async () => {},
  };
}
