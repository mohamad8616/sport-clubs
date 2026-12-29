//! Backup and restore of the whole database.
//! A backup is one SQLite file. Restoring copies it into the running database, after first
//! saving a copy of the current data into the app folder.

use std::path::{Path, PathBuf};

use serde::Serialize;
use rusqlite::{backup::Backup, params, Connection, OpenFlags, OptionalExtension};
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
        .map(|e| {
            e.eq_ignore_ascii_case("csv")
                || e.eq_ignore_ascii_case("txt")
                || e.eq_ignore_ascii_case("xls")
        })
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

fn setting(conn: &Connection, key: &str) -> Option<String> {
    conn.query_row(
        "SELECT value FROM settings WHERE key = ?1",
        params![key],
        |r| r.get(0),
    )
    .optional()
    .ok()
    .flatten()
}

fn set_setting(conn: &Connection, key: &str, value: &str) -> Result<(), String> {
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )
    .map_err(err)?;
    Ok(())
}

#[derive(Serialize)]
pub struct AutoBackup {
    pub enabled: bool,
    pub frequency: String,
    pub folder: String,
    pub last_backup: String,
}

fn auto_backup_info(conn: &Connection) -> AutoBackup {
    let frequency = setting(conn, "auto_backup_frequency").unwrap_or_else(|| "daily".into());
    AutoBackup {
        enabled: setting(conn, "auto_backup_enabled").as_deref() == Some("1"),
        frequency: if frequency == "weekly" { "weekly".into() } else { "daily".into() },
        folder: setting(conn, "auto_backup_folder").unwrap_or_default(),
        last_backup: setting(conn, "auto_backup_last").unwrap_or_default(),
    }
}

/// Reads the automatic backup settings (manager only).
#[tauri::command]
pub fn get_auto_backup(state: State<AppState>) -> Result<AutoBackup, String> {
    require_manager(&state)?;
    let conn = state.db.lock().map_err(err)?;
    Ok(auto_backup_info(&conn))
}

/// Saves the automatic backup settings (manager only).
#[tauri::command]
pub fn set_auto_backup(
    enabled: bool,
    frequency: String,
    folder: String,
    state: State<AppState>,
) -> Result<(), String> {
    require_manager(&state)?;
    if frequency != "daily" && frequency != "weekly" {
        return Err("err_backup_frequency".into());
    }
    let folder = folder.trim().to_string();
    if enabled && folder.is_empty() {
        return Err("err_backup_path".into());
    }
    let conn = state.db.lock().map_err(err)?;
    set_setting(&conn, "auto_backup_enabled", if enabled { "1" } else { "0" })?;
    set_setting(&conn, "auto_backup_frequency", &frequency)?;
    set_setting(&conn, "auto_backup_folder", &folder)?;
    Ok(())
}

/// Creates a backup when one is due (daily or weekly). Returns the saved path, or None when
/// automatic backup is off or the last backup is still recent. Manager only.
#[tauri::command]
pub fn run_auto_backup(state: State<AppState>) -> Result<Option<String>, String> {
    require_manager(&state)?;
    let conn = state.db.lock().map_err(err)?;
    let info = auto_backup_info(&conn);
    if !info.enabled || info.folder.is_empty() {
        return Ok(None);
    }
    let today: String = conn
        .query_row("SELECT date('now', 'localtime')", [], |r| r.get(0))
        .map_err(err)?;
    if !info.last_backup.is_empty() {
        if info.frequency == "daily" && info.last_backup == today {
            return Ok(None);
        }
        if info.frequency == "weekly" {
            let days: f64 = conn
                .query_row(
                    "SELECT julianday(?1) - julianday(?2)",
                    params![today, info.last_backup],
                    |r| r.get(0),
                )
                .map_err(err)?;
            if days < 7.0 {
                return Ok(None);
            }
        }
    }
    let folder = PathBuf::from(&info.folder);
    std::fs::create_dir_all(&folder).map_err(|_| "err_backup_path".to_string())?;
    let dest = folder.join(format!("gym-auto-{today}.db"));
    write_backup(&conn, &dest)?;
    set_setting(&conn, "auto_backup_last", &today)?;
    Ok(Some(dest.to_string_lossy().into_owned()))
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

    #[test]
    fn auto_backup_settings_are_saved_and_default_to_off() {
        let c = Connection::open_in_memory().unwrap();
        db::init(&c).unwrap();
        let info = auto_backup_info(&c);
        assert!(!info.enabled && info.frequency == "daily" && info.folder.is_empty());
        set_setting(&c, "auto_backup_enabled", "1").unwrap();
        set_setting(&c, "auto_backup_frequency", "weekly").unwrap();
        set_setting(&c, "auto_backup_folder", "C:/backups").unwrap();
        let info = auto_backup_info(&c);
        assert!(info.enabled && info.frequency == "weekly" && info.folder == "C:/backups");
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
