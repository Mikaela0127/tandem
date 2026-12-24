import { GLOSSARY_SCHEMA } from '../translation/glossary/store';

export async function from1to2(db) {
  console.log("Migrating database from version 1 to 2...");
  try {
    const [tableInfo] = await db.executeSql("PRAGMA table_info(works);");
    let columnExists = false;
    for (let i = 0; i < tableInfo.rows.length; i++) {
      if (tableInfo.rows.item(i).name === 'descriptionHTML') {
        columnExists = true;
        break;
      }
    }

    if (!columnExists) {
      await db.executeSql("ALTER TABLE works ADD COLUMN descriptionHTML TEXT;");
    }

    await db.executeSql(
      "UPDATE works SET descriptionHTML = description WHERE descriptionHTML IS NULL;"
    );

    console.log("Migration to version 2 complete.");
  } catch (error) {
    console.error("Migration from1to2 failed:", error);
    throw error;
  }
}

export async function from2to3(db) {
  console.log("Migrating database from version 2 to 3...");
  try {
    await db.executeSql("PRAGMA foreign_keys = OFF;");

    await db.executeSql("DROP TABLE IF EXISTS chapters;");
    await db.executeSql("DROP TABLE IF EXISTS chapters_old;");
    await db.executeSql("DROP INDEX IF EXISTS idx_chapters_workId;");

    await db.executeSql(`
      CREATE TABLE chapters (
                              id INTEGER PRIMARY KEY,
                              workId TEXT NOT NULL,
                              number INTEGER NOT NULL,
                              name TEXT,
                              date INTEGER,
                              FOREIGN KEY (workId) REFERENCES works (id) ON DELETE CASCADE
      );
    `);

    await db.executeSql(
      "CREATE INDEX idx_chapters_workId ON chapters (workId);"
    );

    // Foreign keys stay off (SQLite's default). This runs on every new database, and turning
    // them on here made the first session cascade deletes that no later session does.
    console.log("Migration to version 3 complete.");
  } catch (error) {
    console.error("Migration from2to3 failed:", error);
    throw error;
  }
}

export async function from3to4(db) {
  console.log("Migrating database from version 3 to 4...");
  try {
    const [tableInfo] = await db.executeSql("PRAGMA table_info(settings);");
    let fcExists = false, ffcExists = false, ucfcExists = false;
    for (let i = 0; i < tableInfo.rows.length; i++) {
      switch (tableInfo.rows.item(i).name) {
        case 'font': fcExists = true;
        case 'fontFamily': ffcExists = true;
        case 'useCustomFont': ucfcExists = true;
        default: continue
      }
    }

    if (!fcExists) await db.executeSql("ALTER TABLE settings ADD COLUMN font TEXT DEFAULT '';");
    if (!ffcExists) await db.executeSql("ALTER TABLE settings ADD COLUMN fontFamily TEXT DEFAULT 'Helvetica';");
    if (!ucfcExists) await db.executeSql("ALTER TABLE settings ADD COLUMN useCustomFont INTEGER DEFAULT 0;");

    console.log("Migration to version 4 complete.");
  } catch (error) {
    console.error("Migration from3to4 failed:", error);
    throw error;
  }
}

export async function from4to5(db) {
  console.log("Migrating database from version 4 to 5...");
  try {
    await db.executeSql("UPDATE works SET chapterCount = '?';");
    console.log("Migration to version 5 complete.");
  } catch (error) {
    console.error("Migration from4to5 failed:", error);
    throw error;
  }
}

export async function from5to6(db) {
  console.log("Migrating database from version 5 to 6...");
  try {
    const [tableInfo] = await db.executeSql("PRAGMA table_info(works);");
    let columnExists = false;
    for (let i = 0; i < tableInfo.rows.length; i++) {
      if (tableInfo.rows.item(i).name === 'words') {
        columnExists = true;
        break;
      }
    }

    if (!columnExists) {
      await db.executeSql("ALTER TABLE works ADD COLUMN words INTEGER;");
    }

    console.log("Migration to version 6 complete.");
  } catch (error) {
    console.error("Migration from5to6 failed:", error);
    throw error;
  }
}

// Reading position as a paragraph anchor (translation design, section 8.4): the index
// of the first block at the top of the screen and the fraction of it scrolled past.
// Both stay NULL for rows written before this version; the reader then falls back to
// the scroll fraction in `progress`. Idempotent: columns are added only if missing.
export async function from6to7(db) {
  console.log("Migrating database from version 6 to 7...");
  try {
    const [tableInfo] = await db.executeSql("PRAGMA table_info(progress_entries);");
    const columns = new Set();
    for (let i = 0; i < tableInfo.rows.length; i++) {
      columns.add(tableInfo.rows.item(i).name);
    }

    if (!columns.has('anchor_seg')) {
      await db.executeSql("ALTER TABLE progress_entries ADD COLUMN anchor_seg INTEGER;");
    }
    if (!columns.has('anchor_offset')) {
      await db.executeSql("ALTER TABLE progress_entries ADD COLUMN anchor_offset REAL;");
    }

    console.log("Migration to version 7 complete.");
  } catch (error) {
    console.error("Migration from6to7 failed:", error);
    throw error;
  }
}

// Tandem: glossary tables (translation design, section 11; decision D1).
export async function from7to8(db) {
  console.log("Migrating database from version 7 to 8...");
  try {
    for (const sql of GLOSSARY_SCHEMA) {
      await db.executeSql(sql);
    }
    console.log("Migration to version 8 complete.");
  } catch (error) {
    console.error("Migration from7to8 failed:", error);
    throw error;
  }
}

// Works filed under 'default', which some screens wrote beside 'Default' (see categories.js).
export async function from8to9(db) {
  console.log("Migrating database from version 8 to 9...");
  try {
    await db.executeSql("UPDATE library SET collection = 'Default' WHERE collection = 'default';");
    console.log("Migration to version 9 complete.");
  } catch (error) {
    console.error("Migration from8to9 failed:", error);
    throw error;
  }
}
