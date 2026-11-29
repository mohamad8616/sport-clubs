use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::access::{require_manager, require_user};
use crate::AppState;

#[derive(Serialize, Deserialize, Default)]
pub struct Profile {
    pub full_name: String,
    pub website: String,
    pub email: String,
    pub phone: String,
    /// Photo as a data URL (for example "data:image/png;base64,...").
    pub photo: String,
}

/// About 2 MB of base64 text.
const MAX_PHOTO_CHARS: usize = 3_000_000;

fn err<E: ToString>(e: E) -> String {
    e.to_string()
}

#[tauri::command]
pub fn get_profile(state: State<AppState>) -> Result<Profile, String> {
    require_user(&state)?;
    let conn = state.db.lock().map_err(err)?;
    let profile = conn
        .query_row(
            "SELECT full_name, website, email, phone, photo FROM profile WHERE id = 1",
            [],
            |r| {
                Ok(Profile {
                    full_name: r.get(0)?,
                    website: r.get(1)?,
                    email: r.get(2)?,
                    phone: r.get(3)?,
                    photo: r.get(4)?,
                })
            },
        )
        .optional()
        .map_err(err)?;
    Ok(profile.unwrap_or_default())
}

#[tauri::command]
pub fn save_profile(input: Profile, state: State<AppState>) -> Result<(), String> {
    require_manager(&state)?;

    let full_name = input.full_name.trim().to_string();
    let website = input.website.trim().to_string();
    let email = input.email.trim().to_string();
    let phone = input.phone.trim().to_string();

    if full_name.chars().count() > 100 {
        return Err("err_profile_name".into());
    }
    if !email.is_empty() && (!email.contains('@') || email.contains(' ')) {
        return Err("err_email".into());
    }
    if input.photo.chars().count() > MAX_PHOTO_CHARS {
        return Err("err_photo_too_big".into());
    }

    let conn = state.db.lock().map_err(err)?;
    conn.execute(
        "INSERT INTO profile (id, full_name, website, email, phone, photo)
         VALUES (1, ?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(id) DO UPDATE SET
            full_name = excluded.full_name,
            website   = excluded.website,
            email     = excluded.email,
            phone     = excluded.phone,
            photo     = excluded.photo",
        params![full_name, website, email, phone, input.photo],
    )
    .map_err(err)?;
    Ok(())
}
