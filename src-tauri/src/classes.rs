use rusqlite::{params, Connection, OptionalExtension};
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
    /// Subscription plan used by default when a member of this class pays.
    pub default_plan_key: Option<String>,
}

#[derive(Deserialize)]
pub struct ClassInput {
    pub name: String,
    pub weekdays: Vec<i64>,
    pub start_time: String,
    pub end_time: String,
    pub default_plan_key: Option<String>,
}

#[derive(Serialize)]
pub struct RosterEntry {
    pub member_id: i64,
    pub first_name: String,
    pub last_name: String,
    pub status: String,
    pub end_date: Option<String>,
    pub active: bool,
    pub checked_in_today: bool,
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

/// Validates a class. Returns (name, sorted days, start "HH:MM", duration in minutes, default plan).
fn clean_class(
    input: &ClassInput,
    conn: &Connection,
) -> Result<(String, Vec<i64>, String, i64, Option<String>), String> {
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
    let default_plan_key = match input.default_plan_key.as_deref().map(str::trim) {
        Some(k) if !k.is_empty() => {
            let exists: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM plans WHERE key = ?1",
                    params![k],
                    |r| r.get(0),
                )
                .map_err(err)?;
            if exists == 0 {
                return Err("err_plan_not_found".into());
            }
            Some(k.to_string())
        }
        _ => None,
    };
    Ok((name, days, format_hhmm(start), duration, default_plan_key))
}

fn weekdays_of(conn: &Connection, class_id: i64) -> rusqlite::Result<Vec<i64>> {
    let mut stmt = conn.prepare("SELECT weekday FROM class_days WHERE class_id = ?1 ORDER BY weekday")?;
    let rows = stmt.query_map(params![class_id], |r| r.get::<_, i64>(0))?;
    let out: rusqlite::Result<Vec<i64>> = rows.collect();
    out
}

fn class_info(conn: &Connection, id: i64) -> rusqlite::Result<ClassInfo> {
    let (name, start_time, duration_minutes, member_count, default_plan_key): (
        String,
        String,
        i64,
        i64,
        Option<String>,
    ) = conn.query_row(
        "SELECT c.name, c.start_time, c.duration_minutes,
                (SELECT COUNT(*) FROM member_classes mc WHERE mc.class_id = c.id),
                c.default_plan_key
         FROM classes c WHERE c.id = ?1",
        params![id],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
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
        default_plan_key,
    })
}

/// Everyone assigned to the class. Inactive members are included (the screens dim them),
/// active members come first.
fn roster_for(conn: &Connection, class_id: i64) -> Result<Vec<RosterEntry>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT m.id, m.first_name, m.last_name, m.active,
                    EXISTS (SELECT 1 FROM attendance a
                            WHERE a.member_id = m.id
                              AND date(a.checked_in_at) = date('now', 'localtime'))
             FROM member_classes mc
             JOIN members m ON m.id = mc.member_id
             WHERE mc.class_id = ?1
             ORDER BY m.active DESC, m.last_name, m.first_name",
        )
        .map_err(err)?;
    let mapped = stmt
        .query_map(params![class_id], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, i64>(3)?,
                r.get::<_, i64>(4)?,
            ))
        })
        .map_err(err)?;

    let mut people = Vec::new();
    for row in mapped {
        people.push(row.map_err(err)?);
    }

    let mut roster = Vec::new();
    for (member_id, first_name, last_name, active, checked_in) in people {
        let (status, end_date) = payment_status(conn, member_id).map_err(err)?;
        roster.push(RosterEntry {
            member_id,
            first_name,
            last_name,
            status,
            end_date,
            active: active == 1,
            checked_in_today: checked_in == 1,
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
    let mut conn = state.db.lock().map_err(err)?;
    let (name, days, start, duration, default_plan_key) = clean_class(&input, &conn)?;
    let tx = conn.transaction().map_err(err)?;
    tx.execute(
        "INSERT INTO classes (name, weekday, start_time, duration_minutes, default_plan_key)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![name, days[0], start, duration, default_plan_key],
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

fn update_class_inner(conn: &mut Connection, id: i64, input: &ClassInput) -> Result<(), String> {
    let (name, days, start, duration, default_plan_key) = clean_class(input, conn)?;
    let tx = conn.transaction().map_err(err)?;
    let old_key: Option<String> = tx
        .query_row(
            "SELECT default_plan_key FROM classes WHERE id = ?1",
            params![id],
            |r| r.get(0),
        )
        .optional()
        .map_err(err)?
        .flatten();
    let changed = tx
        .execute(
            "UPDATE classes SET name = ?1, weekday = ?2, start_time = ?3, duration_minutes = ?4,
                    default_plan_key = ?5
             WHERE id = ?6",
            params![name, days[0], start, duration, default_plan_key, id],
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

    // When the class default plan changes, existing payments of the class members that used
    // the old default plan move to the new plan, with the amount recalculated from its price.
    if let Some(new_key) = default_plan_key.as_deref() {
        let old_key = old_key.unwrap_or_else(|| "public".to_string());
        if old_key != new_key {
            let price: i64 = tx
                .query_row(
                    "SELECT price_toman FROM plans WHERE key = ?1",
                    params![new_key],
                    |r| r.get(0),
                )
                .map_err(err)?;
            tx.execute(
                "UPDATE subscriptions
                 SET plan_key = ?1, amount = ?2 * months
                 WHERE voided_at IS NULL AND plan_key = ?3
                   AND member_id IN (SELECT member_id FROM member_classes WHERE class_id = ?4)",
                params![new_key, price, old_key, id],
            )
            .map_err(err)?;
        }
    }

    tx.commit().map_err(err)?;
    Ok(())
}

#[tauri::command]
pub fn update_class(id: i64, input: ClassInput, state: State<AppState>) -> Result<(), String> {
    require_manager(&state)?;
    let mut conn = state.db.lock().map_err(err)?;
    update_class_inner(&mut conn, id, &input)
}

/// Deletes a class. Its members are unassigned, never deleted.
pub fn delete_class_inner(conn: &mut Connection, id: i64) -> Result<(), String> {
    let tx = conn.transaction().map_err(err)?;
    tx.execute("DELETE FROM member_classes WHERE class_id = ?1", params![id])
        .map_err(err)?;
    tx.execute("DELETE FROM class_days WHERE class_id = ?1", params![id])
        .map_err(err)?;
    let changed = tx
        .execute("DELETE FROM classes WHERE id = ?1", params![id])
        .map_err(err)?;
    if changed == 0 {
        return Err("err_class_not_found".into());
    }
    tx.commit().map_err(err)?;
    Ok(())
}

#[tauri::command]
pub fn delete_class(id: i64, state: State<AppState>) -> Result<(), String> {
    require_manager(&state)?;
    let mut conn = state.db.lock().map_err(err)?;
    delete_class_inner(&mut conn, id)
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    fn setup() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        db::init(&c).unwrap();
        c.execute_batch(
            "INSERT INTO classes (id, name, weekday, start_time, duration_minutes) VALUES (1, 'Kids', 0, '16:00', 90);
             INSERT INTO class_days (class_id, weekday) VALUES (1, 0), (1, 2);
             INSERT INTO members (id, first_name, last_name, active, is_guest) VALUES
                (1, 'Active', 'One', 1, 0),
                (2, 'Inactive', 'Two', 0, 0),
                (3, 'Guest', '', 1, 1);
             INSERT INTO member_classes (member_id, class_id) VALUES (1, 1), (2, 1), (3, 1);",
        )
        .unwrap();
        c
    }

    #[test]
    fn roster_includes_inactive_members_after_active_ones() {
        let c = setup();
        let roster = roster_for(&c, 1).unwrap();
        assert_eq!(roster.len(), 3);
        assert!(roster[0].active && roster[1].active);
        assert!(!roster[2].active);
        assert_eq!(roster[2].first_name, "Inactive");
    }

    #[test]
    fn roster_reports_checkin_and_guest_status() {
        let c = setup();
        c.execute(
            "INSERT INTO attendance (member_id, checked_in_at) VALUES (1, datetime('now', 'localtime'))",
            [],
        )
        .unwrap();
        let roster = roster_for(&c, 1).unwrap();
        let one = roster.iter().find(|r| r.member_id == 1).unwrap();
        let guest = roster.iter().find(|r| r.member_id == 3).unwrap();
        assert!(one.checked_in_today);
        assert!(!guest.checked_in_today);
        assert_eq!(guest.status, "guest");
    }

    #[test]
    fn deleting_a_class_unassigns_members_without_deleting_them() {
        let mut c = setup();
        delete_class_inner(&mut c, 1).unwrap();
        let members: i64 = c.query_row("SELECT COUNT(*) FROM members", [], |r| r.get(0)).unwrap();
        let links: i64 = c.query_row("SELECT COUNT(*) FROM member_classes", [], |r| r.get(0)).unwrap();
        let classes: i64 = c.query_row("SELECT COUNT(*) FROM classes", [], |r| r.get(0)).unwrap();
        assert_eq!((members, links, classes), (3, 0, 0));
        assert_eq!(delete_class_inner(&mut c, 1).unwrap_err(), "err_class_not_found");
    }

    fn input(start: &str, end: &str) -> ClassInput {
        ClassInput {
            name: "Boxing".into(),
            weekdays: vec![2, 0, 2],
            start_time: start.into(),
            end_time: end.into(),
            default_plan_key: None,
        }
    }

    #[test]
    fn class_validation() {
        let c = setup();
        let (name, days, start, minutes, plan) = clean_class(&input("14:50", "16:05"), &c).unwrap();
        assert_eq!((name.as_str(), days, start.as_str(), minutes, plan), ("Boxing", vec![0, 2], "14:50", 75, None));
        assert_eq!(clean_class(&input("16:00", "16:00"), &c).unwrap_err(), "err_class_end");
        assert_eq!(clean_class(&input("17:00", "16:00"), &c).unwrap_err(), "err_class_end");
        assert_eq!(clean_class(&input("16:00", "16:20"), &c).unwrap_err(), "err_class_duration");
        assert_eq!(clean_class(&input("08:00", "13:00"), &c).unwrap_err(), "err_class_duration");
        assert_eq!(clean_class(&input("25:00", "26:00"), &c).unwrap_err(), "err_class_time");
        let mut no_days = input("10:00", "11:00");
        no_days.weekdays.clear();
        assert_eq!(clean_class(&no_days, &c).unwrap_err(), "err_class_days");
        let mut with_plan = input("10:00", "11:00");
        with_plan.default_plan_key = Some("vip".into());
        assert_eq!(clean_class(&with_plan, &c).unwrap().4.as_deref(), Some("vip"));
        with_plan.default_plan_key = Some("nope".into());
        assert_eq!(clean_class(&with_plan, &c).unwrap_err(), "err_plan_not_found");
    }

    #[test]
    fn changing_default_plan_updates_class_member_payments() {
        let mut c = setup();
        c.execute_batch(
            "UPDATE plans SET price_toman = 1000000 WHERE key = 'public';
             UPDATE plans SET price_toman = 5000000 WHERE key = 'vip';
             INSERT INTO plans (key, price_toman, name) VALUES ('custom_1', 600000, 'Kids');
             UPDATE classes SET default_plan_key = 'public' WHERE id = 1;
             INSERT INTO members (id, first_name, last_name) VALUES (4, 'No', 'Class');
             INSERT INTO subscriptions (id, member_id, start_date, months, end_date, plan_key, amount, voided_at) VALUES
                (1, 1, '2026-01-01', 2, '2026-03-01', 'public', 2000000, NULL),
                (2, 2, '2026-01-01', 1, '2026-02-01', 'public', 1000000, NULL),
                (3, 3, '2026-01-01', 1, '2026-02-01', 'vip', 5000000, NULL),
                (4, 4, '2026-01-01', 1, '2026-02-01', 'public', 1000000, NULL),
                (5, 1, '2026-01-01', 1, '2026-02-01', 'public', 1000000, '2026-01-02');",
        )
        .unwrap();

        let mut kids = input("16:00", "17:30");
        kids.default_plan_key = Some("custom_1".into());
        update_class_inner(&mut c, 1, &kids).unwrap();

        let rows: Vec<(i64, String, i64, Option<String>)> = {
            let mut stmt = c
                .prepare("SELECT id, plan_key, amount, voided_at FROM subscriptions ORDER BY id")
                .unwrap();
            let mapped = stmt
                .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
                .unwrap();
            mapped.map(|r| r.unwrap()).collect()
        };
        assert_eq!(rows[0], (1, "custom_1".into(), 1_200_000, None));
        assert_eq!(rows[1], (2, "custom_1".into(), 600_000, None));
        assert_eq!(rows[2], (3, "vip".into(), 5_000_000, None));
        assert_eq!(rows[3], (4, "public".into(), 1_000_000, None));
        assert_eq!(rows[4], (5, "public".into(), 1_000_000, Some("2026-01-02".into())));
    }
}
