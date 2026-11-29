use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use tauri::State;

use crate::access::require_user;
use crate::AppState;

#[derive(Serialize)]
pub struct Billing {
    pub status: String,
    pub end_date: Option<String>,
    pub class_id: Option<i64>,
}

fn err<E: ToString>(e: E) -> String {
    e.to_string()
}

/// Returns ("guest" | "paid" | "ending" | "unpaid", latest end date).
/// "ending" means 7 days or less left. Subscriptions end on the end date (exclusive).
pub fn payment_status(conn: &Connection, member_id: i64) -> rusqlite::Result<(String, Option<String>)> {
    let is_guest: i64 = conn
        .query_row(
            "SELECT is_guest FROM members WHERE id = ?1",
            params![member_id],
            |r| r.get(0),
        )
        .optional()?
        .unwrap_or(0);
    if is_guest == 1 {
        return Ok(("guest".to_string(), None));
    }

    let (end, days): (Option<String>, Option<f64>) = conn.query_row(
        "SELECT MAX(end_date), julianday(MAX(end_date)) - julianday(date('now', 'localtime'))
         FROM subscriptions WHERE member_id = ?1",
        params![member_id],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    let status = match days {
        Some(d) if d > 7.0 => "paid",
        Some(d) if d > 0.0 => "ending",
        _ => "unpaid",
    };
    Ok((status.to_string(), end))
}

#[tauri::command]
pub fn get_member_billing(member_id: i64, state: State<AppState>) -> Result<Billing, String> {
    require_user(&state)?;
    let conn = state.db.lock().map_err(err)?;
    let (status, end_date) = payment_status(&conn, member_id).map_err(err)?;
    let class_id: Option<i64> = conn
        .query_row(
            "SELECT class_id FROM member_classes WHERE member_id = ?1",
            params![member_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(err)?;
    Ok(Billing {
        status,
        end_date,
        class_id,
    })
}

/// Sells a subscription. The price is the plan's monthly price times the number of months,
/// stored with the subscription so later price changes don't alter past income.
#[tauri::command]
pub fn add_subscription(
    member_id: i64,
    months: i64,
    plan_key: String,
    state: State<AppState>,
) -> Result<String, String> {
    require_user(&state)?;
    if !(1..=24).contains(&months) {
        return Err("err_months".into());
    }
    let conn = state.db.lock().map_err(err)?;

    let is_guest: Option<i64> = conn
        .query_row(
            "SELECT is_guest FROM members WHERE id = ?1",
            params![member_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(err)?;
    match is_guest {
        None => return Err("err_member_not_found".into()),
        Some(1) => return Err("err_guest_no_subscription".into()),
        Some(_) => {}
    }

    let price: Option<i64> = conn
        .query_row(
            "SELECT price_toman FROM plans WHERE key = ?1",
            params![plan_key],
            |r| r.get(0),
        )
        .optional()
        .map_err(err)?;
    let price = price.ok_or_else(|| "err_plan_not_found".to_string())?;
    if price <= 0 {
        return Err("err_plan_price_not_set".into());
    }
    let amount = price * months;

    // A new subscription starts when the current one ends, or today if none is running.
    let start: String = conn
        .query_row(
            "SELECT CASE WHEN MAX(end_date) > date('now', 'localtime')
                         THEN MAX(end_date)
                         ELSE date('now', 'localtime') END
             FROM subscriptions WHERE member_id = ?1",
            params![member_id],
            |r| r.get(0),
        )
        .map_err(err)?;

    conn.execute(
        "INSERT INTO subscriptions (member_id, start_date, months, end_date, plan_key, amount, created_at)
         VALUES (?1, ?2, ?3, date(?2, '+' || ?3 || ' months'), ?4, ?5, date('now', 'localtime'))",
        params![member_id, start, months, plan_key, amount],
    )
    .map_err(err)?;

    let end: String = conn
        .query_row(
            "SELECT end_date FROM subscriptions WHERE id = last_insert_rowid()",
            [],
            |r| r.get(0),
        )
        .map_err(err)?;
    Ok(end)
}
