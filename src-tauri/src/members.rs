use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::access::require_user;
use crate::AppState;

#[derive(Serialize)]
pub struct Member {
    pub id: i64,
    pub first_name: String,
    pub last_name: String,
    pub active: bool,
    pub checked_in_today: bool,
    pub is_guest: bool,
}

#[derive(Deserialize)]
pub struct MemberInput {
    pub first_name: String,
    #[serde(default)]
    pub last_name: String,
    #[serde(default)]
    pub is_guest: bool,
}

#[derive(Serialize)]
pub struct CheckIn {
    pub member_id: i64,
    pub first_name: String,
    pub last_name: String,
    pub time: String,
}

fn err<E: ToString>(e: E) -> String {
    e.to_string()
}

/// The first name is required. The last name is optional and stored as "" when empty.
fn clean_name(input: &MemberInput) -> Result<(String, String), String> {
    let first = input.first_name.trim().to_string();
    let last = input.last_name.trim().to_string();
    if first.is_empty() || first.chars().count() > 50 || last.chars().count() > 50 {
        return Err("err_member_name".into());
    }
    Ok((first, last))
}

#[tauri::command]
pub fn list_members(search: Option<String>, state: State<AppState>) -> Result<Vec<Member>, String> {
    require_user(&state)?;
    let conn = state.db.lock().map_err(err)?;
    let pattern = format!("%{}%", search.unwrap_or_default().trim());

    let mut stmt = conn
        .prepare(
            "SELECT m.id, m.first_name, m.last_name, m.active, m.is_guest,
                    EXISTS (SELECT 1 FROM attendance a
                            WHERE a.member_id = m.id
                              AND date(a.checked_in_at) = date('now', 'localtime'))
             FROM members m
             WHERE m.first_name LIKE ?1 OR m.last_name LIKE ?1
                   OR (m.first_name || ' ' || m.last_name) LIKE ?1
             ORDER BY m.last_name, m.first_name",
        )
        .map_err(err)?;

    let rows = stmt
        .query_map(params![pattern], |r| {
            Ok(Member {
                id: r.get(0)?,
                first_name: r.get(1)?,
                last_name: r.get(2)?,
                active: r.get::<_, i64>(3)? == 1,
                is_guest: r.get::<_, i64>(4)? == 1,
                checked_in_today: r.get::<_, i64>(5)? == 1,
            })
        })
        .map_err(err)?;

    let members: Result<Vec<Member>, _> = rows.collect();
    members.map_err(err)
}

#[tauri::command]
pub fn create_member(input: MemberInput, state: State<AppState>) -> Result<i64, String> {
    require_user(&state)?;
    let (first, last) = clean_name(&input)?;
    let conn = state.db.lock().map_err(err)?;
    conn.execute(
        "INSERT INTO members (first_name, last_name, is_guest) VALUES (?1, ?2, ?3)",
        params![first, last, input.is_guest as i64],
    )
    .map_err(err)?;
    Ok(conn.last_insert_rowid())
}

#[tauri::command]
pub fn update_member(id: i64, input: MemberInput, state: State<AppState>) -> Result<(), String> {
    require_user(&state)?;
    let (first, last) = clean_name(&input)?;
    let conn = state.db.lock().map_err(err)?;
    let changed = conn
        .execute(
            "UPDATE members SET first_name = ?1, last_name = ?2, is_guest = ?3 WHERE id = ?4",
            params![first, last, input.is_guest as i64, id],
        )
        .map_err(err)?;
    if changed == 0 {
        return Err("err_member_not_found".into());
    }
    Ok(())
}

#[tauri::command]
pub fn set_member_active(id: i64, active: bool, state: State<AppState>) -> Result<(), String> {
    require_user(&state)?;
    let conn = state.db.lock().map_err(err)?;
    let changed = conn
        .execute(
            "UPDATE members SET active = ?1 WHERE id = ?2",
            params![if active { 1 } else { 0 }, id],
        )
        .map_err(err)?;
    if changed == 0 {
        return Err("err_member_not_found".into());
    }
    Ok(())
}

#[tauri::command]
pub fn check_in(member_id: i64, state: State<AppState>) -> Result<(), String> {
    require_user(&state)?;
    let conn = state.db.lock().map_err(err)?;

    let active: Option<i64> = conn
        .query_row(
            "SELECT active FROM members WHERE id = ?1",
            params![member_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(err)?;
    match active {
        None => return Err("err_member_not_found".into()),
        Some(0) => return Err("err_member_inactive".into()),
        Some(_) => {}
    }

    let already: bool = conn
        .query_row(
            "SELECT EXISTS (SELECT 1 FROM attendance
                            WHERE member_id = ?1
                              AND date(checked_in_at) = date('now', 'localtime'))",
            params![member_id],
            |r| r.get(0),
        )
        .map_err(err)?;
    if already {
        return Err("err_already_checked_in".into());
    }

    conn.execute(
        "INSERT INTO attendance (member_id, checked_in_at)
         VALUES (?1, datetime('now', 'localtime'))",
        params![member_id],
    )
    .map_err(err)?;
    Ok(())
}

#[tauri::command]
pub fn list_today_check_ins(state: State<AppState>) -> Result<Vec<CheckIn>, String> {
    require_user(&state)?;
    let conn = state.db.lock().map_err(err)?;
    let mut stmt = conn
        .prepare(
            "SELECT a.member_id, m.first_name, m.last_name, time(a.checked_in_at)
             FROM attendance a
             JOIN members m ON m.id = a.member_id
             WHERE date(a.checked_in_at) = date('now', 'localtime')
             ORDER BY a.checked_in_at DESC",
        )
        .map_err(err)?;
    let rows = stmt
        .query_map([], |r| {
            Ok(CheckIn {
                member_id: r.get(0)?,
                first_name: r.get(1)?,
                last_name: r.get(2)?,
                time: r.get(3)?,
            })
        })
        .map_err(err)?;
    let list: Result<Vec<CheckIn>, _> = rows.collect();
    list.map_err(err)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn input(first: &str, last: &str) -> MemberInput {
        MemberInput {
            first_name: first.into(),
            last_name: last.into(),
            is_guest: false,
        }
    }

    #[test]
    fn first_name_only_is_enough() {
        assert_eq!(clean_name(&input("  Ali ", "")).unwrap(), ("Ali".to_string(), "".to_string()));
        assert_eq!(clean_name(&input("Ali", "   ")).unwrap().1, "");
    }

    #[test]
    fn first_name_is_required_and_lengths_are_limited() {
        assert!(clean_name(&input("", "Rezaei")).is_err());
        assert!(clean_name(&input("   ", "")).is_err());
        assert!(clean_name(&input(&"a".repeat(51), "")).is_err());
        assert!(clean_name(&input("Ali", &"b".repeat(51))).is_err());
        assert!(clean_name(&input(&"a".repeat(50), &"b".repeat(50))).is_ok());
    }

    #[test]
    fn missing_last_name_in_json_is_accepted() {
        let parsed: MemberInput = serde_json::from_str(r#"{"first_name":"Ali"}"#).unwrap();
        assert_eq!(parsed.last_name, "");
        assert!(!parsed.is_guest);
    }
}
