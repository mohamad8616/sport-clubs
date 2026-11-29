use argon2::{
    password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
    Argon2,
};
use rand_core::OsRng;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::AppState;

#[derive(Serialize, Deserialize, Clone)]
pub struct User {
    pub id: i64,
    pub username: String,
    pub role: String,
}

#[derive(Serialize)]
pub struct AppStateInfo {
    pub language: Option<String>,
    pub setup_complete: bool,
    pub club_name: Option<String>,
    pub club_type: Option<String>,
}

#[derive(Deserialize)]
pub struct SetupInput {
    pub club_type: String,
    pub club_name: String,
    pub username: String,
    pub password: String,
}

// Error values are translation keys; the frontend turns them into text.
fn err<E: ToString>(e: E) -> String {
    e.to_string()
}

fn get_setting(conn: &Connection, key: &str) -> rusqlite::Result<Option<String>> {
    conn.query_row(
        "SELECT value FROM settings WHERE key = ?1",
        params![key],
        |row| row.get(0),
    )
    .optional()
}

fn validate(club_type: &str, club_name: &str, username: &str, password: &str) -> Result<(), String> {
    if club_type != "gym" && club_type != "martial_arts" {
        return Err("err_club_type".into());
    }
    if club_name.is_empty() || club_name.chars().count() > 100 {
        return Err("err_club_name".into());
    }
    let name_len = username.chars().count();
    let valid_chars = username.chars().all(|c| c.is_ascii_alphanumeric() || c == '_');
    if !(3..=32).contains(&name_len) || !valid_chars {
        return Err("err_username".into());
    }
    if password.chars().count() < 8 {
        return Err("err_password".into());
    }
    Ok(())
}

pub fn hash_password(password: &str) -> Result<String, String> {
    let salt = SaltString::generate(&mut OsRng);
    Argon2::default()
        .hash_password(password.as_bytes(), &salt)
        .map(|h| h.to_string())
        .map_err(err)
}

fn verify_password(password: &str, hash: &str) -> bool {
    match PasswordHash::new(hash) {
        Ok(parsed) => Argon2::default()
            .verify_password(password.as_bytes(), &parsed)
            .is_ok(),
        Err(_) => false,
    }
}

#[tauri::command]
pub fn get_app_state(state: State<AppState>) -> Result<AppStateInfo, String> {
    let conn = state.db.lock().map_err(err)?;
    let language = get_setting(&conn, "language").map_err(err)?;
    let club: Option<(String, String)> = conn
        .query_row("SELECT name, club_type FROM club WHERE id = 1", [], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })
        .optional()
        .map_err(err)?;

    Ok(AppStateInfo {
        language,
        setup_complete: club.is_some(),
        club_name: club.as_ref().map(|c| c.0.clone()),
        club_type: club.map(|c| c.1),
    })
}

#[tauri::command]
pub fn set_language(language: String, state: State<AppState>) -> Result<(), String> {
    if language != "en" && language != "fa" {
        return Err("err_language".into());
    }
    let conn = state.db.lock().map_err(err)?;
    conn.execute(
        "INSERT INTO settings (key, value) VALUES ('language', ?1)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![language],
    )
    .map_err(err)?;
    Ok(())
}

#[tauri::command]
pub fn complete_setup(input: SetupInput, state: State<AppState>) -> Result<User, String> {
    let club_name = input.club_name.trim().to_string();
    let username = input.username.trim().to_string();
    validate(&input.club_type, &club_name, &username, &input.password)?;

    let mut conn = state.db.lock().map_err(err)?;

    let existing: i64 = conn
        .query_row("SELECT COUNT(*) FROM club", [], |r| r.get(0))
        .map_err(err)?;
    if existing > 0 {
        return Err("err_already_setup".into());
    }

    let hash = hash_password(&input.password)?;

    let tx = conn.transaction().map_err(err)?;
    tx.execute(
        "INSERT INTO club (id, name, club_type) VALUES (1, ?1, ?2)",
        params![club_name, input.club_type],
    )
    .map_err(err)?;
    tx.execute(
        "INSERT INTO users (username, password_hash, role) VALUES (?1, ?2, 'owner')",
        params![username, hash],
    )
    .map_err(err)?;
    let id = tx.last_insert_rowid();
    tx.commit().map_err(err)?;

    let user = User {
        id,
        username,
        role: "owner".into(),
    };
    *state.current_user.lock().map_err(err)? = Some(user.clone());
    Ok(user)
}

#[tauri::command]
pub fn login(username: String, password: String, state: State<AppState>) -> Result<User, String> {
    let username = username.trim().to_string();
    let conn = state.db.lock().map_err(err)?;

    let row: Option<(i64, String, String, String)> = conn
        .query_row(
            "SELECT id, username, password_hash, role FROM users WHERE username = ?1",
            params![username],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .optional()
        .map_err(err)?;

    let (id, name, hash, role) = row.ok_or_else(|| "err_invalid_credentials".to_string())?;
    if !verify_password(&password, &hash) {
        return Err("err_invalid_credentials".into());
    }

    let user = User {
        id,
        username: name,
        role,
    };
    *state.current_user.lock().map_err(err)? = Some(user.clone());
    Ok(user)
}

#[tauri::command]
pub fn logout(state: State<AppState>) -> Result<(), String> {
    *state.current_user.lock().map_err(err)? = None;
    Ok(())
}

#[tauri::command]
pub fn get_current_user(state: State<AppState>) -> Result<Option<User>, String> {
    Ok(state.current_user.lock().map_err(err)?.clone())
}
