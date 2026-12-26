use std::sync::OnceLock;

use argon2::{
    password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
    Argon2,
};
use rand_core::OsRng;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::throttle;
use crate::AppState;

#[derive(Serialize, Deserialize, Clone, Debug)]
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

/// A real hash that no password matches. Unknown usernames are checked against it,
/// so a wrong username takes as long as a wrong password.
fn dummy_hash() -> &'static str {
    static DUMMY: OnceLock<String> = OnceLock::new();
    DUMMY.get_or_init(|| hash_password("not-a-real-password").unwrap_or_default())
}

/// Checks the credentials and applies the attempt limit.
/// Errors: "err_invalid_credentials" or "err_login_locked:<seconds>".
pub fn login_inner(conn: &Connection, username: &str, password: &str, now: i64) -> Result<User, String> {
    let name = username.trim().to_string();
    let key = throttle::key(&name);

    let wait = throttle::remaining(conn, &key, now).map_err(err)?;
    if wait > 0 {
        return Err(format!("err_login_locked:{}", wait));
    }

    let row: Option<(i64, String, String, String)> = conn
        .query_row(
            "SELECT id, username, password_hash, role FROM users WHERE username = ?1",
            params![name],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .optional()
        .map_err(err)?;

    let user = match row {
        Some((id, uname, hash, role)) => {
            if verify_password(password, &hash) {
                Some(User {
                    id,
                    username: uname,
                    role,
                })
            } else {
                None
            }
        }
        None => {
            let _ = verify_password(password, dummy_hash());
            None
        }
    };

    match user {
        Some(u) => {
            throttle::clear(conn, &key).map_err(err)?;
            Ok(u)
        }
        None => {
            let lock = throttle::record_failure(conn, &key, now).map_err(err)?;
            if lock > 0 {
                Err(format!("err_login_locked:{}", lock))
            } else {
                Err("err_invalid_credentials".into())
            }
        }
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

/// Languages the screens are translated into: English, Persian and Kurdish (Sorani).
pub fn valid_language(language: &str) -> bool {
    matches!(language, "en" | "fa" | "ku")
}

#[tauri::command]
pub fn set_language(language: String, state: State<AppState>) -> Result<(), String> {
    if !valid_language(&language) {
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
    let conn = state.db.lock().map_err(err)?;
    let user = login_inner(&conn, &username, &password, throttle::unix_now())?;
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

#[derive(Deserialize)]
pub struct ChangePasswordInput {
    pub current_password: String,
    pub new_password: String,
}

fn change_password_inner(
    conn: &Connection,
    user_id: i64,
    current_password: &str,
    new_password: &str,
) -> Result<(), String> {
    if new_password.chars().count() < 8 {
        return Err("err_password".into());
    }
    let hash: String = conn
        .query_row(
            "SELECT password_hash FROM users WHERE id = ?1",
            params![user_id],
            |r| r.get(0),
        )
        .map_err(err)?;
    if !verify_password(current_password, &hash) {
        return Err("err_current_password".into());
    }
    let new_hash = hash_password(new_password)?;
    conn.execute(
        "UPDATE users SET password_hash = ?1 WHERE id = ?2",
        params![new_hash, user_id],
    )
    .map_err(err)?;
    Ok(())
}

/// Lets a signed-in user change their own password by confirming their current one.
#[tauri::command]
pub fn change_my_password(input: ChangePasswordInput, state: State<AppState>) -> Result<(), String> {
    let user = crate::access::require_user(&state)?;
    let conn = state.db.lock().map_err(err)?;
    change_password_inner(&conn, user.id, &input.current_password, &input.new_password)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    fn setup() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        db::init(&conn).unwrap();
        let hash = hash_password("correct-horse").unwrap();
        conn.execute(
            "INSERT INTO users (username, password_hash, role) VALUES ('owner1', ?1, 'owner')",
            params![hash],
        )
        .unwrap();
        conn
    }

    #[test]
    fn changing_password_requires_current_password_and_min_length() {
        let conn = setup();
        assert_eq!(
            change_password_inner(&conn, 1, "wrong", "new-password-123"),
            Err("err_current_password".to_string())
        );
        assert_eq!(
            change_password_inner(&conn, 1, "correct-horse", "short"),
            Err("err_password".to_string())
        );
        change_password_inner(&conn, 1, "correct-horse", "new-password-123").unwrap();
        assert!(login_inner(&conn, "owner1", "new-password-123", 100_000).is_ok());
    }

    #[test]
    fn accepts_english_persian_and_kurdish_languages() {
        assert!(valid_language("en"));
        assert!(valid_language("fa"));
        assert!(valid_language("ku"));
        assert!(!valid_language("ar"));
        assert!(!valid_language(""));
    }

    #[test]
    fn correct_password_logs_in() {
        let c = setup();
        let u = login_inner(&c, "Owner1", "correct-horse", 1000).unwrap();
        assert_eq!((u.username.as_str(), u.role.as_str()), ("owner1", "owner"));
    }

    #[test]
    fn fifth_wrong_password_locks_the_account() {
        let c = setup();
        for _ in 0..4 {
            assert_eq!(login_inner(&c, "owner1", "wrong", 1000).unwrap_err(), "err_invalid_credentials");
        }
        assert_eq!(login_inner(&c, "owner1", "wrong", 1000).unwrap_err(), "err_login_locked:60");
    }

    #[test]
    fn correct_password_is_refused_while_locked_then_works_after_the_wait() {
        let c = setup();
        for _ in 0..5 {
            let _ = login_inner(&c, "owner1", "wrong", 1000);
        }
        assert_eq!(login_inner(&c, "owner1", "correct-horse", 1010).unwrap_err(), "err_login_locked:50");
        assert!(login_inner(&c, "owner1", "correct-horse", 1061).is_ok());
        // A successful login clears the counter.
        assert_eq!(login_inner(&c, "owner1", "wrong", 1062).unwrap_err(), "err_invalid_credentials");
    }

    #[test]
    fn unknown_usernames_are_limited_the_same_way() {
        let c = setup();
        for _ in 0..4 {
            assert_eq!(login_inner(&c, "ghost", "x", 1000).unwrap_err(), "err_invalid_credentials");
        }
        assert_eq!(login_inner(&c, "ghost", "x", 1000).unwrap_err(), "err_login_locked:60");
    }

    #[test]
    fn upper_and_lower_case_share_one_counter() {
        let c = setup();
        for name in ["owner1", "OWNER1", "Owner1", " owner1 "] {
            let _ = login_inner(&c, name, "wrong", 1000);
        }
        assert_eq!(login_inner(&c, "oWnEr1", "wrong", 1000).unwrap_err(), "err_login_locked:60");
    }
}
