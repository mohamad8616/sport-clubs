use tauri::State;

use crate::auth::User;
use crate::AppState;

/// Returns the logged-in user, or an error key if nobody is logged in.
pub fn require_user(state: &State<AppState>) -> Result<User, String> {
    let guard = state.current_user.lock().map_err(|e| e.to_string())?;
    let user = guard.clone();
    user.ok_or_else(|| "err_not_logged_in".to_string())
}

/// Only the owner and managers may manage staff accounts.
pub fn require_manager(state: &State<AppState>) -> Result<User, String> {
    let user = require_user(state)?;
    if user.role == "owner" || user.role == "manager" {
        Ok(user)
    } else {
        Err("err_forbidden".into())
    }
}
