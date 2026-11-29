use rusqlite::{params, OptionalExtension};
use tauri::State;

use crate::AppState;

fn err<E: ToString>(e: E) -> String {
    e.to_string()
}

/// Returns "dark" (black and yellow, the default) or "light" (white and orange).
#[tauri::command]
pub fn get_theme(state: State<AppState>) -> Result<String, String> {
    let conn = state.db.lock().map_err(err)?;
    let theme: Option<String> = conn
        .query_row("SELECT value FROM settings WHERE key = 'theme'", [], |r| r.get(0))
        .optional()
        .map_err(err)?;
    Ok(theme.unwrap_or_else(|| "dark".to_string()))
}

#[tauri::command]
pub fn set_theme(theme: String, state: State<AppState>) -> Result<(), String> {
    if theme != "dark" && theme != "light" {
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
