//! Backup and restore of the whole database.
//! A backup is one SQLite file. Restoring copies it into the running database, after first
//! saving a copy of the current data into the app folder.

use std::path::{Path, PathBuf};

use rusqlite::{backup::Backup, params, Connection, OpenFlags};
use tauri::State;

use crate::access::require_manager;
use crate::{db, throttle, AppState};

fn err<E: ToString>(e: E) -> String {
    e.to_string()
}

const REQUIRED_TABLES: [&str; 5] = ["club", "members", "users", "subscriptions", "plans"];

/// Writes a consistent copy of the database to `dest`. Safe while the app is in use.
pub fn write_backup(conn: &Connection, dest: &Path) -> Result<(), String> {
    if dest.exists() {
        std::fs::remove_file(dest).map_err(err)?;
    }
    let text = dest.to_str().ok_or_else(|| "err_backup_path".to_string())?;
    conn.execute("VACUUM INTO ?1", params![text]).map_err(err)?;
    Ok(())
}

/// Opens a backup file read-only, after checking that it is an intact Gym Manager database.
pub fn open_checked(path: &Path) -> Result<Connection, String> {
    if !path.is_file() {
        return Err("err_backup_missing".into());
    }
    let invalid = || "err_backup_invalid".to_string();
    let conn = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|_| invalid())?;
    let check: String = conn
        .query_row("PRAGMA integrity_check", [], |r| r.get(0))
        .map_err(|_| invalid())?;
    if check != "ok" {
        return Err(invalid());
    }
    for table in REQUIRED_TABLES {
        let found: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?1",
                params![table],
                |r| r.get(0),
            )
            .map_err(|_| invalid())?;
        if found == 0 {
            return Err(invalid());
        }
    }
    Ok(conn)
}

/// Replaces the data in `dst` with the contents of a backup file, then brings the schema up to date
/// (so backups made by an older version still work).
pub fn restore_into(dst: &mut Connection, src_path: &Path) -> Result<(), String> {
    let src = open_checked(src_path)?;
    {
        let backup = Backup::new(&src, &mut *dst).map_err(err)?;
        backup
            .run_to_completion(256, std::time::Duration::from_millis(0), None)
            .map_err(err)?;
    }
    db::init(dst).map_err(err)?;
    Ok(())
}

#[tauri::command]
pub fn backup_database(dest: String, state: State<AppState>) -> Result<(), String> {
    require_manager(&state)?;
    let path = PathBuf::from(&dest);
    let is_db = path
        .extension()
        .map(|e| e.eq_ignore_ascii_case("db"))
        .unwrap_or(false);
    if !is_db {
        return Err("err_backup_path".into());
    }
    let conn = state.db.lock().map_err(err)?;
    write_backup(&conn, &path)
}

/// Restores a backup. Returns the path of the safety copy taken just before.
/// The current session is ended, because the accounts may differ after the restore.
#[tauri::command]
pub fn restore_database(src: String, state: State<AppState>) -> Result<String, String> {
    require_manager(&state)?;
    let src_path = PathBuf::from(&src);
    // Check the file before anything is changed.
    open_checked(&src_path)?;

    let safety = state
        .data_dir
        .join(format!("gym-before-restore-{}.db", throttle::unix_now()));
    {
        let mut conn = state.db.lock().map_err(err)?;
        write_backup(&conn, &safety)?;
        restore_into(&mut conn, &src_path)?;
    }
    *state.current_user.lock().map_err(err)? = None;
    Ok(safety.to_string_lossy().into_owned())
}

/// Writes a user-chosen CSV or text export to `dest` (UTF-8 with BOM so Excel reads Persian).
#[tauri::command]
pub fn export_text_file(dest: String, content: String, state: State<AppState>) -> Result<(), String> {
    crate::access::require_user(&state)?;
    let path = PathBuf::from(&dest);
    let ext_ok = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("csv") || e.eq_ignore_ascii_case("txt"))
        .unwrap_or(false);
    if !ext_ok {
        return Err("err_export_path".into());
    }
    let text = if content.starts_with('\u{feff}') {
        content
    } else {
        format!("\u{feff}{content}")
    };
    std::fs::write(&path, text.as_bytes()).map_err(err)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_file(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("gym-backup-test-{}-{}", std::process::id(), name));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("out.db");
        let _ = std::fs::remove_file(&file);
        file
    }

    fn seeded(first_name: &str) -> Connection {
        let c = Connection::open_in_memory().unwrap();
        db::init(&c).unwrap();
        c.execute_batch(&format!(
            "INSERT INTO club (id, name, club_type) VALUES (1, 'Tiger', 'martial_arts');
             INSERT INTO users (username, password_hash, role) VALUES ('boss', 'hash', 'owner');
             INSERT INTO members (first_name, last_name) VALUES ('{first_name}', 'X');
             INSERT INTO expenses (spent_on, title, category, amount)
                VALUES ('2026-01-01', 'Rent', 'rent', 5000000);"
        ))
        .unwrap();
        c
    }

    fn count(c: &Connection, table: &str) -> i64 {
        c.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |r| r.get(0))
            .unwrap()
    }

    #[test]
    fn backup_then_restore_brings_back_the_saved_data() {
        let file = temp_file("round");
        let saved = seeded("Saved");
        write_backup(&saved, &file).unwrap();
        assert!(open_checked(&file).is_ok());

        let mut live = seeded("Changed");
        live.execute("INSERT INTO members (first_name, last_name) VALUES ('New', '')", [])
            .unwrap();
        restore_into(&mut live, &file).unwrap();

        assert_eq!(count(&live, "members"), 1);
        let name: String = live
            .query_row("SELECT first_name FROM members", [], |r| r.get(0))
            .unwrap();
        assert_eq!(name, "Saved");
        assert_eq!(count(&live, "expenses"), 1);
    }

    #[test]
    fn an_existing_backup_file_is_replaced() {
        let file = temp_file("replace");
        write_backup(&seeded("First"), &file).unwrap();
        write_backup(&seeded("Second"), &file).unwrap();
        let mut live = seeded("Live");
        restore_into(&mut live, &file).unwrap();
        let name: String = live
            .query_row("SELECT first_name FROM members", [], |r| r.get(0))
            .unwrap();
        assert_eq!(name, "Second");
    }

    #[test]
    fn garbage_and_foreign_files_are_refused() {
        let file = temp_file("garbage");
        std::fs::write(&file, b"this is not a database at all").unwrap();
        assert_eq!(open_checked(&file).err(), Some("err_backup_invalid".to_string()));

        let other = temp_file("other");
        let c = Connection::open(&other).unwrap();
        c.execute_batch("CREATE TABLE notes (x INTEGER);").unwrap();
        drop(c);
        assert_eq!(open_checked(&other).err(), Some("err_backup_invalid".to_string()));

        let missing = temp_file("missing");
        assert_eq!(open_checked(&missing).err(), Some("err_backup_missing".to_string()));
    }

    #[test]
    fn a_bad_restore_leaves_the_live_data_alone() {
        let file = temp_file("bad-restore");
        std::fs::write(&file, b"nope").unwrap();
        let mut live = seeded("Keep");
        assert!(restore_into(&mut live, &file).is_err());
        assert_eq!(count(&live, "members"), 1);
        let name: String = live
            .query_row("SELECT first_name FROM members", [], |r| r.get(0))
            .unwrap();
        assert_eq!(name, "Keep");
    }
}
