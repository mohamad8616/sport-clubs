//! Change history: who changed what (members, payments, expenses, products, prices).
//! Rows are only added by other commands; managers can read the newest rows.

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use tauri::State;

use crate::access::require_manager;
use crate::AppState;

#[derive(Serialize)]
pub struct AuditRow {
    pub id: i64,
    pub at: String,
    pub username: String,
    /// Action key, for example "member_created" or "subscription_added".
    pub action: String,
    /// Short details: member name, title, amount.
    pub details: String,
}

fn err<E: ToString>(e: E) -> String {
    e.to_string()
}

/// Adds one row to the change history. Errors are ignored so logging never blocks a real change.
pub fn log(conn: &Connection, user_id: i64, action: &str, details: &str) {
    let username: String = conn
        .query_row(
            "SELECT username FROM users WHERE id = ?1",
            params![user_id],
            |r| r.get(0),
        )
        .optional()
        .ok()
        .flatten()
        .unwrap_or_default();
    let _ = conn.execute(
        "INSERT INTO audit_log (user_id, username, action, details)
         VALUES (?1, ?2, ?3, ?4)",
        params![user_id, username, action, details],
    );
}

fn list_audit(conn: &Connection, limit: i64) -> Result<Vec<AuditRow>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, at, username, action, details
             FROM audit_log ORDER BY id DESC LIMIT ?1",
        )
        .map_err(err)?;
    let rows = stmt
        .query_map(params![limit], |r| {
            Ok(AuditRow {
                id: r.get(0)?,
                at: r.get(1)?,
                username: r.get(2)?,
                action: r.get(3)?,
                details: r.get(4)?,
            })
        })
        .map_err(err)?;
    rows.collect::<rusqlite::Result<Vec<_>>>().map_err(err)
}

/// Newest change-history rows. Managers only.
#[tauri::command]
pub fn list_audit_log(limit: Option<i64>, state: State<AppState>) -> Result<Vec<AuditRow>, String> {
    require_manager(&state)?;
    let limit = limit.unwrap_or(100).clamp(1, 500);
    let conn = state.db.lock().map_err(err)?;
    list_audit(&conn, limit)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    #[test]
    fn log_keeps_newest_rows_with_the_user_name() {
        let c = Connection::open_in_memory().unwrap();
        db::init(&c).unwrap();
        c.execute(
            "INSERT INTO users (id, username, password_hash, role) VALUES (1, 'boss', 'x', 'owner')",
            [],
        )
        .unwrap();
        log(&c, 1, "member_created", "Ali Rezaei");
        log(&c, 1, "expense_added", "Rent · 1000000");
        let rows = list_audit(&c, 10).unwrap();
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0].action, "expense_added");
        assert_eq!(rows[0].username, "boss");
        assert_eq!(rows[1].details, "Ali Rezaei");
        // Unknown user ids still keep the change, with an empty user name.
        log(&c, 99, "note", "x");
        assert_eq!(list_audit(&c, 1).unwrap()[0].username, "");
    }
}
