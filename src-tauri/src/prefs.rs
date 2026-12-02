use rusqlite::{params, OptionalExtension};
use tauri::State;

use crate::AppState;

/// The color themes. The first one is the default.
pub const THEMES: [&str; 6] = ["dark", "light", "ocean", "forest", "rose", "sand"];

pub fn is_valid_theme(theme: &str) -> bool {
    THEMES.contains(&theme)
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
        return Err("err_generic".into());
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
}
