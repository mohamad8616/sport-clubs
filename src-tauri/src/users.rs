use rusqlite::params;
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::access::require_manager;
use crate::auth::hash_password;
use crate::AppState;

#[derive(Serialize)]
pub struct StaffUser {
    pub id: i64,
    pub username: String,
    pub role: String,
}

#[derive(Deserialize)]
pub struct StaffInput {
    pub username: String,
    pub password: String,
}

#[derive(Deserialize)]
pub struct ResetPasswordInput {
    pub id: i64,
    pub password: String,
}

fn err<E: ToString>(e: E) -> String {
    e.to_string()
}

fn valid_username(u: &str) -> bool {
    let n = u.chars().count();
    (3..=32).contains(&n) && u.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
}

#[tauri::command]
pub fn list_staff(state: State<AppState>) -> Result<Vec<StaffUser>, String> {
    require_manager(&state)?;
    let conn = state.db.lock().map_err(err)?;
    let mut stmt = conn
        .prepare(
            "SELECT id, username, role FROM users
             ORDER BY CASE role WHEN 'owner' THEN 0 WHEN 'manager' THEN 1 ELSE 2 END, username",
        )
        .map_err(err)?;
    let rows = stmt
        .query_map([], |r| {
            Ok(StaffUser {
                id: r.get(0)?,
                username: r.get(1)?,
                role: r.get(2)?,
            })
        })
        .map_err(err)?;
    let list: Result<Vec<StaffUser>, _> = rows.collect();
    list.map_err(err)
}

#[tauri::command]
pub fn create_receptionist(input: StaffInput, state: State<AppState>) -> Result<(), String> {
    require_manager(&state)?;
    let username = input.username.trim().to_string();
    if !valid_username(&username) {
        return Err("err_username".into());
    }
    if input.password.chars().count() < 8 {
        return Err("err_password".into());
    }
    let hash = hash_password(&input.password)?;

    let conn = state.db.lock().map_err(err)?;
    conn.execute(
        "INSERT INTO users (username, password_hash, role) VALUES (?1, ?2, 'receptionist')",
        params![username, hash],
    )
    .map_err(|e| {
        if e.to_string().contains("UNIQUE") {
            "err_username_taken".to_string()
        } else {
            e.to_string()
        }
    })?;
    Ok(())
}

#[tauri::command]
pub fn remove_receptionist(id: i64, state: State<AppState>) -> Result<(), String> {
    require_manager(&state)?;
    let conn = state.db.lock().map_err(err)?;
    let changed = conn
        .execute(
            "DELETE FROM users WHERE id = ?1 AND role = 'receptionist'",
            params![id],
        )
        .map_err(err)?;
    if changed == 0 {
        return Err("err_receptionist_only".into());
    }
    Ok(())
}

/// Sets a new password for a receptionist without needing their old one (manager only).
#[tauri::command]
pub fn reset_receptionist_password(input: ResetPasswordInput, state: State<AppState>) -> Result<(), String> {
    require_manager(&state)?;
    if input.password.chars().count() < 8 {
        return Err("err_password".into());
    }
    let hash = hash_password(&input.password)?;
    let conn = state.db.lock().map_err(err)?;
    let changed = conn
        .execute(
            "UPDATE users SET password_hash = ?1 WHERE id = ?2 AND role = 'receptionist'",
            params![hash, input.id],
        )
        .map_err(err)?;
    if changed == 0 {
        return Err("err_receptionist_only".into());
    }
    Ok(())
}
