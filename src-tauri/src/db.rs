use std::path::Path;

use rusqlite::{Connection, Result};

/// Opens (or creates) the SQLite database, creates missing tables, and upgrades older data.
pub fn open(path: &Path) -> Result<Connection> {
    let conn = Connection::open(path)?;
    init(&conn)?;
    Ok(conn)
}

/// Creates missing tables and adds missing columns. Safe to run on every start.
pub fn init(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        "PRAGMA foreign_keys = ON;
         PRAGMA busy_timeout = 5000;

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

         CREATE TABLE IF NOT EXISTS profile (
            id        INTEGER PRIMARY KEY CHECK (id = 1),
            full_name TEXT NOT NULL DEFAULT '',
            website   TEXT NOT NULL DEFAULT '',
            email     TEXT NOT NULL DEFAULT '',
            phone     TEXT NOT NULL DEFAULT '',
            photo     TEXT NOT NULL DEFAULT ''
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
            phone      TEXT NOT NULL DEFAULT '',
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
            duration_minutes INTEGER NOT NULL CHECK (duration_minutes BETWEEN 30 AND 240),
            default_plan_key TEXT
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

         CREATE TABLE IF NOT EXISTS plans (
            key         TEXT PRIMARY KEY,
            price_toman INTEGER NOT NULL DEFAULT 0 CHECK (price_toman >= 0),
            name        TEXT NOT NULL DEFAULT ''
         );

         CREATE TABLE IF NOT EXISTS expenses (
            id        INTEGER PRIMARY KEY AUTOINCREMENT,
            spent_on  TEXT NOT NULL,
            title     TEXT NOT NULL,
            category  TEXT NOT NULL,
            amount    INTEGER NOT NULL CHECK (amount > 0)
         );

         CREATE TABLE IF NOT EXISTS login_attempts (
            username     TEXT PRIMARY KEY,
            failures     INTEGER NOT NULL,
            last_failure INTEGER NOT NULL,
            locked_until INTEGER NOT NULL DEFAULT 0
         );

         CREATE TABLE IF NOT EXISTS services (
            id          INTEGER PRIMARY KEY AUTOINCREMENT,
            name        TEXT NOT NULL,
            price_toman INTEGER NOT NULL DEFAULT 0 CHECK (price_toman >= 0),
            active      INTEGER NOT NULL DEFAULT 1
         );

         CREATE TABLE IF NOT EXISTS income (
            id         INTEGER PRIMARY KEY AUTOINCREMENT,
            income_on  TEXT NOT NULL,
            title      TEXT NOT NULL,
            service_id INTEGER REFERENCES services(id),
            member_id  INTEGER REFERENCES members(id),
            quantity   INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 1),
            amount     INTEGER NOT NULL CHECK (amount > 0),
            created_by INTEGER
         );

         INSERT OR IGNORE INTO plans (key, price_toman)
            VALUES ('public', 0), ('half_vip', 0), ('vip', 0);

         -- Debts: money a member still owes (unpaid subscriptions, class fees, ...).
         -- Payments are kept separately so a debt can be paid in parts and every payment
         -- has its own date for the accounting report.
         CREATE TABLE IF NOT EXISTS debts (
            id          INTEGER PRIMARY KEY AUTOINCREMENT,
            member_id   INTEGER NOT NULL REFERENCES members(id),
            title       TEXT NOT NULL,
            amount      INTEGER NOT NULL CHECK (amount > 0),
            incurred_on TEXT NOT NULL,
            plan_key    TEXT,
            months      INTEGER,
            created_at  TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
            created_by  INTEGER,
            voided_at   TEXT,
            voided_by   INTEGER
         );

         CREATE TABLE IF NOT EXISTS debt_payments (
            id         INTEGER PRIMARY KEY AUTOINCREMENT,
            debt_id    INTEGER NOT NULL REFERENCES debts(id),
            member_id  INTEGER NOT NULL REFERENCES members(id),
            paid_on    TEXT NOT NULL,
            amount     INTEGER NOT NULL CHECK (amount > 0),
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
            created_by INTEGER,
            voided_at  TEXT,
            voided_by  INTEGER
         );

         -- ===== Product sales & inventory (perpetual moving-average inventory) =====
         CREATE TABLE IF NOT EXISTS products (
            id          INTEGER PRIMARY KEY AUTOINCREMENT,
            name        TEXT NOT NULL,
            category    TEXT NOT NULL DEFAULT 'other',
            unit        TEXT NOT NULL DEFAULT '',
            barcode     TEXT NOT NULL DEFAULT '',
            sale_price  INTEGER NOT NULL DEFAULT 0 CHECK (sale_price >= 0),
            min_stock   INTEGER NOT NULL DEFAULT 0 CHECK (min_stock >= 0),
            stock_qty   INTEGER NOT NULL DEFAULT 0,
            stock_value INTEGER NOT NULL DEFAULT 0,
            active      INTEGER NOT NULL DEFAULT 1,
            created_at  TEXT NOT NULL DEFAULT (datetime('now'))
         );

         CREATE TABLE IF NOT EXISTS product_purchases (
            id           INTEGER PRIMARY KEY AUTOINCREMENT,
            purchased_on TEXT NOT NULL,
            supplier     TEXT NOT NULL DEFAULT '',
            reference    TEXT NOT NULL DEFAULT '',
            extra_cost   INTEGER NOT NULL DEFAULT 0 CHECK (extra_cost >= 0),
            note         TEXT NOT NULL DEFAULT '',
            items_total  INTEGER NOT NULL DEFAULT 0,
            total_cost   INTEGER NOT NULL DEFAULT 0,
            created_at   TEXT NOT NULL DEFAULT (datetime('now')),
            created_by   INTEGER,
            voided_at    TEXT,
            voided_by    INTEGER
         );

         CREATE TABLE IF NOT EXISTS product_purchase_items (
            id           INTEGER PRIMARY KEY AUTOINCREMENT,
            purchase_id  INTEGER NOT NULL REFERENCES product_purchases(id) ON DELETE CASCADE,
            product_id   INTEGER NOT NULL REFERENCES products(id),
            product_name TEXT NOT NULL DEFAULT '',
            quantity     INTEGER NOT NULL CHECK (quantity > 0),
            unit_cost    INTEGER NOT NULL CHECK (unit_cost >= 0),
            extra_alloc  INTEGER NOT NULL DEFAULT 0,
            line_total   INTEGER NOT NULL DEFAULT 0
         );

         CREATE TABLE IF NOT EXISTS product_sales (
            id            INTEGER PRIMARY KEY AUTOINCREMENT,
            sold_on       TEXT NOT NULL,
            member_id     INTEGER REFERENCES members(id),
            customer_name TEXT NOT NULL DEFAULT '',
            subtotal      INTEGER NOT NULL DEFAULT 0,
            discount      INTEGER NOT NULL DEFAULT 0 CHECK (discount >= 0),
            total         INTEGER NOT NULL DEFAULT 0,
            note          TEXT NOT NULL DEFAULT '',
            created_at    TEXT NOT NULL DEFAULT (datetime('now')),
            created_by    INTEGER,
            voided_at     TEXT,
            voided_by     INTEGER
         );

         CREATE TABLE IF NOT EXISTS product_sale_items (
            id           INTEGER PRIMARY KEY AUTOINCREMENT,
            sale_id      INTEGER NOT NULL REFERENCES product_sales(id) ON DELETE CASCADE,
            product_id   INTEGER NOT NULL REFERENCES products(id),
            product_name TEXT NOT NULL DEFAULT '',
            quantity     INTEGER NOT NULL CHECK (quantity > 0),
            unit_price   INTEGER NOT NULL CHECK (unit_price >= 0),
            line_total   INTEGER NOT NULL DEFAULT 0,
            unit_cost    INTEGER NOT NULL DEFAULT 0,
            cogs         INTEGER NOT NULL DEFAULT 0
         );

         -- One row per inventory movement, rebuilt in date order whenever stock changes.
         CREATE TABLE IF NOT EXISTS stock_movements (
            id            INTEGER PRIMARY KEY AUTOINCREMENT,
            product_id    INTEGER NOT NULL REFERENCES products(id),
            moved_on      TEXT NOT NULL,
            kind          TEXT NOT NULL,
            ref_id        INTEGER NOT NULL,
            qty_delta     INTEGER NOT NULL,
            value_delta   INTEGER NOT NULL,
            unit_cost     INTEGER NOT NULL DEFAULT 0,
            balance_qty   INTEGER NOT NULL,
            balance_value INTEGER NOT NULL
         );

         -- Monthly repeating expenses (for example rent). Applied automatically when due.
         CREATE TABLE IF NOT EXISTS recurring_expenses (
            id               INTEGER PRIMARY KEY AUTOINCREMENT,
            title            TEXT NOT NULL,
            category         TEXT NOT NULL,
            amount           INTEGER NOT NULL CHECK (amount > 0),
            day_of_month     INTEGER NOT NULL CHECK (day_of_month BETWEEN 1 AND 28),
            active           INTEGER NOT NULL DEFAULT 1,
            created_at       TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
            last_added_month TEXT NOT NULL DEFAULT ''
         );

         -- Change history: who changed what.
         CREATE TABLE IF NOT EXISTS audit_log (
            id       INTEGER PRIMARY KEY AUTOINCREMENT,
            at       TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
            user_id  INTEGER,
            username TEXT NOT NULL DEFAULT '',
            action   TEXT NOT NULL,
            details  TEXT NOT NULL DEFAULT ''
         );

         CREATE INDEX IF NOT EXISTS idx_debts_member ON debts(member_id);
         CREATE INDEX IF NOT EXISTS idx_debt_payments_debt ON debt_payments(debt_id);
         CREATE INDEX IF NOT EXISTS idx_debt_payments_paid_on ON debt_payments(paid_on);
         CREATE INDEX IF NOT EXISTS idx_products_name ON products(name);
         CREATE INDEX IF NOT EXISTS idx_product_purchases_date ON product_purchases(purchased_on);
         CREATE INDEX IF NOT EXISTS idx_product_sales_date ON product_sales(sold_on);
         CREATE INDEX IF NOT EXISTS idx_stock_movements_product ON stock_movements(product_id, id);

         -- Upgrade: classes created before multi-day support get their day copied over.
         INSERT INTO class_days (class_id, weekday)
            SELECT c.id, c.weekday FROM classes c
            WHERE NOT EXISTS (SELECT 1 FROM class_days d WHERE d.class_id = c.id);",
    )?;

    // Upgrades for databases created by earlier versions.
    ensure_column(conn, "members", "is_guest", "INTEGER NOT NULL DEFAULT 0")?;
    ensure_column(conn, "members", "phone", "TEXT NOT NULL DEFAULT ''")?;
    ensure_column(conn, "plans", "name", "TEXT NOT NULL DEFAULT ''")?;
    ensure_column(conn, "classes", "default_plan_key", "TEXT")?;
    ensure_column(conn, "subscriptions", "plan_key", "TEXT NOT NULL DEFAULT 'public'")?;
    ensure_column(conn, "subscriptions", "amount", "INTEGER NOT NULL DEFAULT 0")?;
    ensure_column(conn, "subscriptions", "created_at", "TEXT NOT NULL DEFAULT ''")?;
    ensure_column(conn, "subscriptions", "created_by", "INTEGER")?;
    ensure_column(conn, "subscriptions", "voided_at", "TEXT")?;
    ensure_column(conn, "subscriptions", "voided_by", "INTEGER")?;
    // The date the money was actually received. Older rows used created_at as the sale date,
    // so copy it over once for them.
    ensure_column(conn, "subscriptions", "paid_on", "TEXT NOT NULL DEFAULT ''")?;
    conn.execute(
        "UPDATE subscriptions SET paid_on = substr(created_at, 1, 10)
         WHERE paid_on = '' AND created_at != ''",
        [],
    )?;

    Ok(())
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

#[cfg(test)]
mod tests {
    use super::*;

    fn columns(conn: &Connection, table: &str) -> Vec<String> {
        let mut stmt = conn.prepare(&format!("PRAGMA table_info({})", table)).unwrap();
        let rows = stmt.query_map([], |r| r.get::<_, String>(1)).unwrap();
        rows.map(|r| r.unwrap()).collect()
    }

    #[test]
    fn fresh_database_has_everything_and_init_is_repeatable() {
        let conn = Connection::open_in_memory().unwrap();
        init(&conn).unwrap();
        init(&conn).unwrap();
        for col in ["plan_key", "amount", "created_at", "created_by", "voided_at", "voided_by", "paid_on"] {
            assert!(columns(&conn, "subscriptions").contains(&col.to_string()), "{col}");
        }
        let plans: i64 = conn.query_row("SELECT COUNT(*) FROM plans", [], |r| r.get(0)).unwrap();
        assert_eq!(plans, 3);
        for table in [
            "recurring_expenses",
            "audit_log",
            "debts",
            "debt_payments",
            "products",
            "product_purchases",
            "product_purchase_items",
            "product_sales",
            "product_sale_items",
            "stock_movements",
        ] {
            let found: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?1",
                    [table],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(found, 1, "{table}");
        }
    }

    #[test]
    fn upgrades_a_database_from_an_earlier_version_without_losing_data() {
        // The shape of the tables as they were in the first versions.
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE members (id INTEGER PRIMARY KEY AUTOINCREMENT, first_name TEXT NOT NULL,
                last_name TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL DEFAULT (datetime('now')));
             CREATE TABLE subscriptions (id INTEGER PRIMARY KEY AUTOINCREMENT,
                member_id INTEGER NOT NULL, start_date TEXT NOT NULL,
                months INTEGER NOT NULL, end_date TEXT NOT NULL);
             CREATE TABLE classes (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL,
                weekday INTEGER NOT NULL, start_time TEXT NOT NULL, duration_minutes INTEGER NOT NULL);
             INSERT INTO members (first_name, last_name) VALUES ('Ali', 'Rezaei');
             INSERT INTO subscriptions (member_id, start_date, months, end_date)
                VALUES (1, '2026-01-01', 1, '2026-02-01');
             INSERT INTO classes (name, weekday, start_time, duration_minutes)
                VALUES ('Boxing', 2, '18:00', 60);",
        )
        .unwrap();

        init(&conn).unwrap();

        assert!(columns(&conn, "members").contains(&"is_guest".to_string()));
        assert!(columns(&conn, "members").contains(&"phone".to_string()));
        let (first, guest): (String, i64) = conn
            .query_row("SELECT first_name, is_guest FROM members", [], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap();
        assert_eq!((first.as_str(), guest), ("Ali", 0));

        let (plan, amount, voided): (String, i64, Option<String>) = conn
            .query_row("SELECT plan_key, amount, voided_at FROM subscriptions", [], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?))
            })
            .unwrap();
        assert_eq!((plan.as_str(), amount, voided), ("public", 0, None));

        let day: i64 = conn
            .query_row("SELECT weekday FROM class_days WHERE class_id = 1", [], |r| r.get(0))
            .unwrap();
        assert_eq!(day, 2);
    }

    #[test]
    fn paid_on_is_backfilled_from_the_old_sale_date() {
        let conn = Connection::open_in_memory().unwrap();
        init(&conn).unwrap();
        conn.execute_batch(
            "INSERT INTO members (id, first_name, last_name) VALUES (1, 'Ali', 'R');
             INSERT INTO subscriptions (member_id, start_date, months, end_date, plan_key, amount, created_at, paid_on)
                VALUES (1, '2026-02-10', 1, '2026-03-10', 'public', 2000000, '2026-02-10 12:30:00', '');",
        )
        .unwrap();
        init(&conn).unwrap();
        let paid_on: String = conn
            .query_row("SELECT paid_on FROM subscriptions WHERE id = 1", [], |r| r.get(0))
            .unwrap();
        assert_eq!(paid_on, "2026-02-10");
    }
}
