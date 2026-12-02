//! Several clubs on one computer. Every account has its own database file, so creating a new
//! account never changes the data of an existing one. The list of accounts is kept in accounts.json.

use std::path::{Path, PathBuf};

use rusqlite::{Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::{db, AppState};

const REGISTRY_FILE: &str = "accounts.json";
const MAIN_ID: &str = "main";
/// The database of the first version of the app, which stays where it was.
const MAIN_FILE: &str = "gym.db";

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Entry {
    pub id: String,
    /// Path relative to the app data folder.
    pub file: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Registry {
    pub last: String,
    pub accounts: Vec<Entry>,
}

#[derive(Serialize)]
pub struct AccountInfo {
    pub id: String,
    pub name: String,
    pub active: bool,
}

fn err<E: ToString>(e: E) -> String {
    e.to_string()
}

fn default_registry() -> Registry {
    Registry {
        last: MAIN_ID.into(),
        accounts: vec![Entry {
            id: MAIN_ID.into(),
            file: MAIN_FILE.into(),
        }],
    }
}

pub fn load_registry(dir: &Path) -> Result<Registry, String> {
    let path = dir.join(REGISTRY_FILE);
    if !path.exists() {
        return Ok(default_registry());
    }
    let text = std::fs::read_to_string(&path).map_err(err)?;
    let reg: Registry = serde_json::from_str(&text).map_err(err)?;
    if reg.accounts.is_empty() {
        return Ok(default_registry());
    }
    Ok(reg)
}

fn save_registry(dir: &Path, reg: &Registry) -> Result<(), String> {
    std::fs::create_dir_all(dir).map_err(err)?;
    let tmp = dir.join("accounts.json.tmp");
    std::fs::write(&tmp, serde_json::to_string_pretty(reg).map_err(err)?).map_err(err)?;
    std::fs::rename(&tmp, dir.join(REGISTRY_FILE)).map_err(err)
}

fn file_of(dir: &Path, e: &Entry) -> PathBuf {
    dir.join(&e.file)
}

fn club_name(path: &Path) -> Option<String> {
    if !path.is_file() {
        return None;
    }
    let conn = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY).ok()?;
    conn.query_row("SELECT name FROM club WHERE id = 1", [], |r| r.get::<_, String>(0))
        .ok()
}

fn nanos() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0)
}

/// Opens the last used account. Used at startup.
pub fn open_last(dir: &Path) -> Result<Connection, String> {
    let mut reg = load_registry(dir)?;
    if !reg.accounts.iter().any(|a| a.id == reg.last) {
        reg.last = reg.accounts[0].id.clone();
    }
    let entry = reg
        .accounts
        .iter()
        .find(|a| a.id == reg.last)
        .cloned()
        .ok_or_else(|| "err_generic".to_string())?;
    let conn = db::open(&file_of(dir, &entry)).map_err(err)?;
    save_registry(dir, &reg)?;
    Ok(conn)
}

/// Accounts that have a club set up. A new account stays hidden until its setup is finished.
pub fn list_in(dir: &Path) -> Result<Vec<AccountInfo>, String> {
    let reg = load_registry(dir)?;
    let mut out = Vec::new();
    for e in &reg.accounts {
        if let Some(name) = club_name(&file_of(dir, e)) {
            out.push(AccountInfo {
                id: e.id.clone(),
                name,
                active: e.id == reg.last,
            });
        }
    }
    Ok(out)
}

/// Creates an empty account with its own database and makes it the active one.
pub fn create_in(dir: &Path) -> Result<(String, Connection), String> {
    let mut reg = load_registry(dir)?;
    let id = format!("club-{}", nanos());
    let entry = Entry {
        id: id.clone(),
        file: format!("accounts/{}.db", id),
    };
    std::fs::create_dir_all(dir.join("accounts")).map_err(err)?;
    let conn = db::open(&file_of(dir, &entry)).map_err(err)?;
    reg.accounts.push(entry);
    reg.last = id.clone();
    save_registry(dir, &reg)?;
    Ok((id, conn))
}

/// Opens an existing account and makes it the active one. Its data is not changed.
pub fn switch_in(dir: &Path, id: &str) -> Result<Connection, String> {
    let mut reg = load_registry(dir)?;
    let entry = reg
        .accounts
        .iter()
        .find(|a| a.id == id)
        .cloned()
        .ok_or_else(|| "err_account_not_found".to_string())?;
    let path = file_of(dir, &entry);
    if !path.is_file() {
        return Err("err_account_not_found".into());
    }
    let conn = db::open(&path).map_err(err)?;
    reg.last = id.to_string();
    save_registry(dir, &reg)?;
    Ok(conn)
}

fn install(state: &AppState, conn: Connection) -> Result<(), String> {
    *state.db.lock().map_err(err)? = conn;
    *state.current_user.lock().map_err(err)? = None;
    Ok(())
}

// These work before anyone has signed in, because they are used on the login screen.

#[tauri::command]
pub fn list_accounts(state: State<AppState>) -> Result<Vec<AccountInfo>, String> {
    list_in(&state.data_dir)
}

#[tauri::command]
pub fn create_account(state: State<AppState>) -> Result<String, String> {
    let (id, conn) = create_in(&state.data_dir)?;
    install(&state, conn)?;
    Ok(id)
}

#[tauri::command]
pub fn switch_account(id: String, state: State<AppState>) -> Result<(), String> {
    let conn = switch_in(&state.data_dir, &id)?;
    install(&state, conn)
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::params;

    fn temp_dir(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("gym-accounts-{}-{}", std::process::id(), name));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    fn add_club(conn: &Connection, name: &str) {
        conn.execute(
            "INSERT INTO club (id, name, club_type) VALUES (1, ?1, 'gym')",
            params![name],
        )
        .unwrap();
    }

    fn club_of(conn: &Connection) -> String {
        conn.query_row("SELECT name FROM club WHERE id = 1", [], |r| r.get(0))
            .unwrap()
    }

    #[test]
    fn the_existing_database_is_the_first_account() {
        let dir = temp_dir("legacy");
        {
            let c = db::open(&dir.join(MAIN_FILE)).unwrap();
            add_club(&c, "Old Club");
        }
        let list = list_in(&dir).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].name, "Old Club");
        assert!(list[0].active);
    }

    #[test]
    fn creating_an_account_does_not_touch_the_existing_one() {
        let dir = temp_dir("create");
        let old_path = dir.join(MAIN_FILE);
        {
            let c = db::open(&old_path).unwrap();
            add_club(&c, "Old Club");
            c.execute("INSERT INTO members (first_name, last_name) VALUES ('Ali', 'R')", [])
                .unwrap();
        }
        let before = std::fs::read(&old_path).unwrap();

        let (new_id, new_conn) = create_in(&dir).unwrap();
        assert_ne!(new_id, MAIN_ID);
        assert_eq!(std::fs::read(&old_path).unwrap(), before, "old database changed");

        // Until its club is set up, the new account is not listed.
        assert_eq!(list_in(&dir).unwrap().len(), 1);

        add_club(&new_conn, "New Club");
        drop(new_conn);
        let list = list_in(&dir).unwrap();
        assert_eq!(list.len(), 2);
        assert!(list.iter().any(|a| a.name == "New Club" && a.active));
        assert!(list.iter().any(|a| a.name == "Old Club" && !a.active));
        assert_eq!(std::fs::read(&old_path).unwrap(), before, "old database changed");
    }

    #[test]
    fn switching_back_opens_the_original_data_and_members_stay_separate() {
        let dir = temp_dir("switch");
        {
            let c = db::open(&dir.join(MAIN_FILE)).unwrap();
            add_club(&c, "Old Club");
            c.execute("INSERT INTO members (first_name, last_name) VALUES ('Ali', 'R')", [])
                .unwrap();
        }
        let (new_id, new_conn) = create_in(&dir).unwrap();
        add_club(&new_conn, "New Club");
        drop(new_conn);

        let back = switch_in(&dir, MAIN_ID).unwrap();
        assert_eq!(club_of(&back), "Old Club");
        let members: i64 = back.query_row("SELECT COUNT(*) FROM members", [], |r| r.get(0)).unwrap();
        assert_eq!(members, 1);
        drop(back);

        let new = switch_in(&dir, &new_id).unwrap();
        assert_eq!(club_of(&new), "New Club");
        let members: i64 = new.query_row("SELECT COUNT(*) FROM members", [], |r| r.get(0)).unwrap();
        assert_eq!(members, 0, "the new account must start empty");
    }

    #[test]
    fn unknown_accounts_are_refused() {
        let dir = temp_dir("unknown");
        let _ = db::open(&dir.join(MAIN_FILE)).unwrap();
        assert_eq!(switch_in(&dir, "nope").err(), Some("err_account_not_found".to_string()));
    }

    #[test]
    fn startup_reopens_the_last_account_used() {
        let dir = temp_dir("last");
        {
            let c = db::open(&dir.join(MAIN_FILE)).unwrap();
            add_club(&c, "Old Club");
        }
        let (_, new_conn) = create_in(&dir).unwrap();
        add_club(&new_conn, "New Club");
        drop(new_conn);
        assert_eq!(club_of(&open_last(&dir).unwrap()), "New Club");
    }
}
