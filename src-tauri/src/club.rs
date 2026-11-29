use rusqlite::params;
use tauri::State;

use crate::access::require_manager;
use crate::AppState;

fn err<E: ToString>(e: E) -> String {
    e.to_string()
}

#[tauri::command]
pub fn update_club_name(name: String, state: State<AppState>) -> Result<(), String> {
    require_manager(&state)?;
    let name = name.trim().to_string();
    if name.is_empty() || name.chars().count() > 100 {
        return Err("err_club_name".into());
    }
    let conn = state.db.lock().map_err(err)?;
    let changed = conn
        .execute("UPDATE club SET name = ?1 WHERE id = 1", params![name])
        .map_err(err)?;
    if changed == 0 {
        return Err("err_generic".into());
    }
    Ok(())
}
