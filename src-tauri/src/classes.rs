use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::access::{require_manager, require_user};
use crate::billing::payment_status;
use crate::AppState;

#[derive(Serialize)]
pub struct ClassInfo {
    pub id: i64,
    pub name: String,
    pub weekdays: Vec<i64>,
    pub start_time: String,
    pub end_time: String,
    pub duration_minutes: i64,
    pub member_count: i64,
}

#[derive(Deserialize)]
pub struct ClassInput {
    pub name: String,
    pub weekdays: Vec<i64>,
    pub start_time: String,
    pub end_time: String,
}

#[derive(Serialize)]
pub struct RosterEntry {
    pub member_id: i64,
    pub first_name: String,
    pub last_name: String,
    pub status: String,
    pub end_date: Option<String>,
}

#[derive(Serialize)]
pub struct CurrentClass {
    /// "current" (running now), "next" (later today), or "none".
    pub state: String,
    pub class: Option<ClassInfo>,
    pub roster: Vec<RosterEntry>,
    /// Current local time as "HH:MM".
    pub now: String,
}

fn err<E: ToString>(e: E) -> String {
    e.to_string()
}

/// Parses "HH:MM" (24-hour) into minutes since midnight.
fn parse_hhmm(s: &str) -> Option<i64> {
    let parts: Vec<&str> = s.trim().split(':').collect();
    if parts.len() != 2 {
        return None;
    }
    match (parts[0].parse::<i64>(), parts[1].parse::<i64>()) {
        (Ok(h), Ok(m)) if (0..24).contains(&h) && (0..60).contains(&m) => Some(h * 60 + m),
        _ => None,
    }
}

/// Formats minutes since midnight as "HH:MM".
fn format_hhmm(total: i64) -> String {
    let t = total.rem_euclid(24 * 60);
    format!("{:02}:{:02}", t / 60, t % 60)
}

/// Validates a class. Returns (name, sorted days, start "HH:MM", duration in minutes).
fn clean_class(input: &ClassInput) -> Result<(String, Vec<i64>, String, i64), String> {
    let name = input.name.trim().to_string();
    if name.is_empty() || name.chars().count() > 60 {
        return Err("err_class_name".into());
    }
    if input.weekdays.is_empty() {
        return Err("err_class_days".into());
    }
    if input.weekdays.iter().any(|d| !(0..=6).contains(d)) {
        return Err("err_class_time".into());
    }
    let mut days = input.weekdays.clone();
    days.sort();
    days.dedup();

    let start = parse_hhmm(&input.start_time).ok_or_else(|| "err_class_time".to_string())?;
    let end = parse_hhmm(&input.end_time).ok_or_else(|| "err_class_time".to_string())?;
    if end <= start {
        return Err("err_class_end".into());
    }
    let duration = end - start;
    if !(30..=240).contains(&duration) {
        return Err("err_class_duration".into());
    }
    Ok((name, days, format_hhmm(start), duration))
}

fn weekdays_of(conn: &Connection, class_id: i64) -> rusqlite::Result<Vec<i64>> {
    let mut stmt = conn.prepare("SELECT weekday FROM class_days WHERE class_id = ?1 ORDER BY weekday")?;
    let rows = stmt.query_map(params![class_id], |r| r.get::<_, i64>(0))?;
    let out: rusqlite::Result<Vec<i64>> = rows.collect();
    out
}

fn class_info(conn: &Connection, id: i64) -> rusqlite::Result<ClassInfo> {
    let (name, start_time, duration_minutes, member_count): (String, String, i64, i64) = conn.query_row(
        "SELECT c.name, c.start_time, c.duration_minutes,
                (SELECT COUNT(*) FROM member_classes mc WHERE mc.class_id = c.id)
         FROM classes c WHERE c.id = ?1",
        params![id],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
    )?;
    let start_min = parse_hhmm(&start_time).unwrap_or(0);
    Ok(ClassInfo {
        id,
        name,
        weekdays: weekdays_of(conn, id)?,
        end_time: format_hhmm(start_min + duration_minutes),
        start_time,
        duration_minutes,
        member_count,
    })
}

fn roster_for(conn: &Connection, class_id: i64) -> Result<Vec<RosterEntry>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT m.id, m.first_name, m.last_name
             FROM member_classes mc
             JOIN members m ON m.id = mc.member_id
             WHERE mc.class_id = ?1 AND m.active = 1
             ORDER BY m.last_name, m.first_name",
        )
        .map_err(err)?;
    let mapped = stmt
        .query_map(params![class_id], |r| {
            Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?))
        })
        .map_err(err)?;

    let mut people = Vec::new();
    for row in mapped {
        people.push(row.map_err(err)?);
    }

    let mut roster = Vec::new();
    for (member_id, first_name, last_name) in people {
        let (status, end_date) = payment_status(conn, member_id).map_err(err)?;
        roster.push(RosterEntry {
            member_id,
            first_name,
            last_name,
            status,
            end_date,
        });
    }
    Ok(roster)
}

#[tauri::command]
pub fn list_classes(state: State<AppState>) -> Result<Vec<ClassInfo>, String> {
    require_user(&state)?;
    let conn = state.db.lock().map_err(err)?;
    let mut stmt = conn
        .prepare("SELECT id FROM classes ORDER BY start_time, name")
        .map_err(err)?;
    let rows = stmt.query_map([], |r| r.get::<_, i64>(0)).map_err(err)?;
    let mut out = Vec::new();
    for row in rows {
        let id = row.map_err(err)?;
        out.push(class_info(&conn, id).map_err(err)?);
    }
    Ok(out)
}

#[tauri::command]
pub fn create_class(input: ClassInput, state: State<AppState>) -> Result<i64, String> {
    require_manager(&state)?;
    let (name, days, start, duration) = clean_class(&input)?;
    let mut conn = state.db.lock().map_err(err)?;
    let tx = conn.transaction().map_err(err)?;
    tx.execute(
        "INSERT INTO classes (name, weekday, start_time, duration_minutes) VALUES (?1, ?2, ?3, ?4)",
        params![name, days[0], start, duration],
    )
    .map_err(err)?;
    let id = tx.last_insert_rowid();
    for d in &days {
        tx.execute(
            "INSERT INTO class_days (class_id, weekday) VALUES (?1, ?2)",
            params![id, d],
        )
        .map_err(err)?;
    }
    tx.commit().map_err(err)?;
    Ok(id)
}

#[tauri::command]
pub fn update_class(id: i64, input: ClassInput, state: State<AppState>) -> Result<(), String> {
    require_manager(&state)?;
    let (name, days, start, duration) = clean_class(&input)?;
    let mut conn = state.db.lock().map_err(err)?;
    let tx = conn.transaction().map_err(err)?;
    let changed = tx
        .execute(
            "UPDATE classes SET name = ?1, weekday = ?2, start_time = ?3, duration_minutes = ?4
             WHERE id = ?5",
            params![name, days[0], start, duration, id],
        )
        .map_err(err)?;
    if changed == 0 {
        return Err("err_class_not_found".into());
    }
    tx.execute("DELETE FROM class_days WHERE class_id = ?1", params![id])
        .map_err(err)?;
    for d in &days {
        tx.execute(
            "INSERT INTO class_days (class_id, weekday) VALUES (?1, ?2)",
            params![id, d],
        )
        .map_err(err)?;
    }
    tx.commit().map_err(err)?;
    Ok(())
}

#[tauri::command]
pub fn delete_class(id: i64, state: State<AppState>) -> Result<(), String> {
    require_manager(&state)?;
    let conn = state.db.lock().map_err(err)?;
    let members: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM member_classes WHERE class_id = ?1",
            params![id],
            |r| r.get(0),
        )
        .map_err(err)?;
    if members > 0 {
        return Err("err_class_has_members".into());
    }
    conn.execute("DELETE FROM class_days WHERE class_id = ?1", params![id])
        .map_err(err)?;
    let changed = conn
        .execute("DELETE FROM classes WHERE id = ?1", params![id])
        .map_err(err)?;
    if changed == 0 {
        return Err("err_class_not_found".into());
    }
    Ok(())
}

#[tauri::command]
pub fn class_roster(class_id: i64, state: State<AppState>) -> Result<Vec<RosterEntry>, String> {
    require_user(&state)?;
    let conn = state.db.lock().map_err(err)?;
    roster_for(&conn, class_id)
}

#[tauri::command]
pub fn set_member_class(
    member_id: i64,
    class_id: Option<i64>,
    state: State<AppState>,
) -> Result<(), String> {
    require_manager(&state)?;
    let conn = state.db.lock().map_err(err)?;
    match class_id {
        None => {
            conn.execute(
                "DELETE FROM member_classes WHERE member_id = ?1",
                params![member_id],
            )
            .map_err(err)?;
        }
        Some(cid) => {
            let exists: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM classes WHERE id = ?1",
                    params![cid],
                    |r| r.get(0),
                )
                .map_err(err)?;
            if exists == 0 {
                return Err("err_class_not_found".into());
            }
            conn.execute(
                "INSERT INTO member_classes (member_id, class_id) VALUES (?1, ?2)
                 ON CONFLICT(member_id) DO UPDATE SET class_id = excluded.class_id",
                params![member_id, cid],
            )
            .map_err(err)?;
        }
    }
    Ok(())
}

/// Finds the class running right now (or the next one today) for martial arts clubs.
#[tauri::command]
pub fn current_class(state: State<AppState>) -> Result<CurrentClass, String> {
    require_user(&state)?;
    let conn = state.db.lock().map_err(err)?;

    let now_min: i64 = conn
        .query_row(
            "SELECT CAST(strftime('%H', 'now', 'localtime') AS INTEGER) * 60
                    + CAST(strftime('%M', 'now', 'localtime') AS INTEGER)",
            [],
            |r| r.get(0),
        )
        .map_err(err)?;
    let today: i64 = conn
        .query_row(
            "SELECT CAST(strftime('%w', 'now', 'localtime') AS INTEGER)",
            [],
            |r| r.get(0),
        )
        .map_err(err)?;
    let now_label: String = conn
        .query_row("SELECT strftime('%H:%M', 'now', 'localtime')", [], |r| r.get(0))
        .map_err(err)?;

    let candidates: Vec<(i64, String, i64)> = {
        let mut stmt = conn
            .prepare(
                "SELECT c.id, c.start_time, c.duration_minutes
                 FROM classes c
                 JOIN class_days d ON d.class_id = c.id
                 WHERE d.weekday = ?1
                 ORDER BY c.start_time",
            )
            .map_err(err)?;
        let rows = stmt
            .query_map(params![today], |r| {
                Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, i64>(2)?))
            })
            .map_err(err)?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(err)?);
        }
        out
    };

    let mut chosen: Option<i64> = None;
    let mut state_label = "none";

    for (id, start, duration) in &candidates {
        let start_min = parse_hhmm(start).unwrap_or(0);
        if start_min <= now_min && now_min < start_min + *duration {
            chosen = Some(*id);
            state_label = "current";
            break;
        }
    }
    if chosen.is_none() {
        for (id, start, _) in &candidates {
            if parse_hhmm(start).unwrap_or(0) > now_min {
                chosen = Some(*id);
                state_label = "next";
                break;
            }
        }
    }

    let (class, roster) = match chosen {
        Some(id) => (
            Some(class_info(&conn, id).map_err(err)?),
            roster_for(&conn, id)?,
        ),
        None => (None, Vec::new()),
    };

    Ok(CurrentClass {
        state: state_label.to_string(),
        class,
        roster,
        now: now_label,
    })
}
