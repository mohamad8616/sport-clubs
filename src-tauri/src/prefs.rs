use rusqlite::{params, Connection, OptionalExtension};
use tauri::State;

use crate::access::{require_manager, require_user};
use crate::AppState;

/// The color themes. The first one is the default.
pub const THEMES: [&str; 6] = ["dark", "light", "ocean", "forest", "rose", "sand"];

/// Text sizes. The middle one is the default.
pub const FONT_SIZES: [&str; 3] = ["small", "medium", "large"];

pub fn is_valid_theme(theme: &str) -> bool {
    THEMES.contains(&theme)
}

pub fn is_valid_font_size(size: &str) -> bool {
    FONT_SIZES.contains(&size)
}

fn err<E: ToString>(e: E) -> String {
    e.to_string()
}

#[tauri::command]
pub fn get_theme(state: State<AppState>) -> Result<String, String> {
    let conn = state.db.lock().map_err(err)?;
    let theme: Option<String> = conn
        .query_row("SELECT value FROM settings WHERE key = 'theme'", [], |r| r.get(0))
        .optional()
        .map_err(err)?;
    Ok(theme
        .filter(|t| is_valid_theme(t))
        .unwrap_or_else(|| "dark".to_string()))
}

#[tauri::command]
pub fn set_theme(theme: String, state: State<AppState>) -> Result<(), String> {
    if !is_valid_theme(&theme) {
        return Err("err_theme".into());
    }
    let conn = state.db.lock().map_err(err)?;
    conn.execute(
        "INSERT INTO settings (key, value) VALUES ('theme', ?1)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![theme],
    )
    .map_err(err)?;
    Ok(())
}

/// Text size for readability ("small", "medium" or "large"). Defaults to "medium".
#[tauri::command]
pub fn get_font_size(state: State<AppState>) -> Result<String, String> {
    let conn = state.db.lock().map_err(err)?;
    let size: Option<String> = conn
        .query_row("SELECT value FROM settings WHERE key = 'font_size'", [], |r| r.get(0))
        .optional()
        .map_err(err)?;
    Ok(size
        .filter(|s| is_valid_font_size(s))
        .unwrap_or_else(|| "medium".to_string()))
}

#[tauri::command]
pub fn set_font_size(size: String, state: State<AppState>) -> Result<(), String> {
    if !is_valid_font_size(&size) {
        return Err("err_font_size".into());
    }
    let conn = state.db.lock().map_err(err)?;
    conn.execute(
        "INSERT INTO settings (key, value) VALUES ('font_size', ?1)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![size],
    )
    .map_err(err)?;
    Ok(())
}

/// Maximum discount (toman) a receptionist may give on a product sale. 0 blocks all discounts.
pub fn receptionist_discount_limit(conn: &Connection) -> rusqlite::Result<i64> {
    let raw: Option<String> = conn
        .query_row(
            "SELECT value FROM settings WHERE key = 'receptionist_max_discount'",
            [],
            |r| r.get(0),
        )
        .optional()?;
    Ok(raw.and_then(|s| s.parse::<i64>().ok()).unwrap_or(0).max(0))
}

#[tauri::command]
pub fn get_receptionist_discount_limit(state: State<AppState>) -> Result<i64, String> {
    require_user(&state)?;
    let conn = state.db.lock().map_err(err)?;
    receptionist_discount_limit(&conn).map_err(err)
}

#[tauri::command]
pub fn set_receptionist_discount_limit(limit: i64, state: State<AppState>) -> Result<(), String> {
    require_manager(&state)?;
    if !(0..=1_000_000_000_000).contains(&limit) {
        return Err("err_amount".into());
    }
    let conn = state.db.lock().map_err(err)?;
    conn.execute(
        "INSERT INTO settings (key, value) VALUES ('receptionist_max_discount', ?1)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![limit.to_string()],
    )
    .map_err(err)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn themes_are_checked_and_dark_is_the_default() {
        assert_eq!(THEMES[0], "dark");
        assert!(is_valid_theme("ocean"));
        assert!(is_valid_theme("sand"));
        assert!(!is_valid_theme("neon"));
        assert!(!is_valid_theme(""));
    }

    #[test]
    fn receptionist_discount_limit_defaults_to_zero() {
        let c = Connection::open_in_memory().unwrap();
        crate::db::init(&c).unwrap();
        assert_eq!(receptionist_discount_limit(&c).unwrap(), 0);
        c.execute(
            "INSERT INTO settings (key, value) VALUES ('receptionist_max_discount', '50000')",
            [],
        )
        .unwrap();
        assert_eq!(receptionist_discount_limit(&c).unwrap(), 50000);
    }

    #[test]
    fn font_sizes_are_checked() {
        assert_eq!(FONT_SIZES[1], "medium");
        assert!(is_valid_font_size("small"));
        assert!(is_valid_font_size("large"));
        assert!(!is_valid_font_size("huge"));
        assert!(!is_valid_font_size(""));
    }
}
