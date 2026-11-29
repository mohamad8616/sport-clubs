use std::path::Path;

use rusqlite::{Connection, Result};

/// Opens (or creates) the SQLite database, creates missing tables, and upgrades older data.
pub fn open(path: &Path) -> Result<Connection> {
    let conn = Connection::open(path)?;
    conn.execute_batch(
        "PRAGMA foreign_keys = ON;

         CREATE TABLE IF NOT EXISTS settings (
            key   TEXT PRIMARY KEY,
            value TEXT NOT NULL
         );

         CREATE TABLE IF NOT EXISTS club (
            id         INTEGER PRIMARY KEY CHECK (id = 1),
            name       TEXT NOT NULL,
            club_type  TEXT NOT NULL CHECK (club_type IN ('gym', 'martial_arts')),
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
         );

         CREATE TABLE IF NOT EXISTS users (
            id            INTEGER PRIMARY KEY AUTOINCREMENT,
            username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
            password_hash TEXT NOT NULL,
            role          TEXT NOT NULL CHECK (role IN ('owner', 'manager', 'receptionist')),
            created_at    TEXT NOT NULL DEFAULT (datetime('now'))
         );

         CREATE TABLE IF NOT EXISTS members (
            id         INTEGER PRIMARY KEY AUTOINCREMENT,
            first_name TEXT NOT NULL,
            last_name  TEXT NOT NULL,
            active     INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
         );

         CREATE TABLE IF NOT EXISTS attendance (
            id            INTEGER PRIMARY KEY AUTOINCREMENT,
            member_id     INTEGER NOT NULL REFERENCES members(id),
            checked_in_at TEXT NOT NULL
         );

         CREATE TABLE IF NOT EXISTS subscriptions (
            id         INTEGER PRIMARY KEY AUTOINCREMENT,
            member_id  INTEGER NOT NULL REFERENCES members(id),
            start_date TEXT NOT NULL,
            months     INTEGER NOT NULL CHECK (months >= 1),
            end_date   TEXT NOT NULL
         );

         CREATE TABLE IF NOT EXISTS classes (
            id               INTEGER PRIMARY KEY AUTOINCREMENT,
            name             TEXT NOT NULL,
            weekday          INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6),
            start_time       TEXT NOT NULL,
            duration_minutes INTEGER NOT NULL CHECK (duration_minutes BETWEEN 30 AND 240)
         );

         CREATE TABLE IF NOT EXISTS class_days (
            class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
            weekday  INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6),
            PRIMARY KEY (class_id, weekday)
         );

         CREATE TABLE IF NOT EXISTS member_classes (
            member_id INTEGER PRIMARY KEY REFERENCES members(id),
            class_id  INTEGER NOT NULL REFERENCES classes(id)
         );

         CREATE TABLE IF NOT EXISTS profile (
            id        INTEGER PRIMARY KEY CHECK (id = 1),
            full_name TEXT NOT NULL DEFAULT '',
            website   TEXT NOT NULL DEFAULT '',
            email     TEXT NOT NULL DEFAULT '',
            phone     TEXT NOT NULL DEFAULT '',
            photo     TEXT NOT NULL DEFAULT ''
         );

         CREATE TABLE IF NOT EXISTS plans (
            key         TEXT PRIMARY KEY,
            price_toman INTEGER NOT NULL DEFAULT 0 CHECK (price_toman >= 0)
         );

         CREATE TABLE IF NOT EXISTS expenses (
            id        INTEGER PRIMARY KEY AUTOINCREMENT,
            spent_on  TEXT NOT NULL,
            title     TEXT NOT NULL,
            category  TEXT NOT NULL,
            amount    INTEGER NOT NULL CHECK (amount > 0)
         );

         INSERT OR IGNORE INTO plans (key, price_toman)
            VALUES ('public', 0), ('half_vip', 0), ('vip', 0);

         -- Upgrade: classes created before multi-day support get their day copied over.
         INSERT INTO class_days (class_id, weekday)
            SELECT c.id, c.weekday FROM classes c
            WHERE NOT EXISTS (SELECT 1 FROM class_days d WHERE d.class_id = c.id);",
    )?;

    // Upgrades for databases created by earlier stages.
    ensure_column(&conn, "members", "is_guest", "INTEGER NOT NULL DEFAULT 0")?;
    ensure_column(&conn, "subscriptions", "plan_key", "TEXT NOT NULL DEFAULT 'public'")?;
    ensure_column(&conn, "subscriptions", "amount", "INTEGER NOT NULL DEFAULT 0")?;
    ensure_column(&conn, "subscriptions", "created_at", "TEXT NOT NULL DEFAULT ''")?;

    Ok(conn)
}

/// Adds a column to an existing table if it is missing.
fn ensure_column(conn: &Connection, table: &str, column: &str, definition: &str) -> Result<()> {
    let names: Vec<String> = {
        let mut stmt = conn.prepare(&format!("PRAGMA table_info({})", table))?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(1))?;
        let out: Result<Vec<String>> = rows.collect();
        out?
    };
    if !names.iter().any(|n| n == column) {
        conn.execute(
            &format!("ALTER TABLE {} ADD COLUMN {} {}", table, column, definition),
            [],
        )?;
    }
    Ok(())
}
