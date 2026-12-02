use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use tauri::State;

use crate::access::{require_manager, require_user};
use crate::jalali;
use crate::AppState;

#[derive(Serialize)]
pub struct Billing {
    pub status: String,
    pub end_date: Option<String>,
    pub class_id: Option<i64>,
}

#[derive(Serialize)]
pub struct SubscriptionRow {
    pub id: i64,
    pub plan_key: String,
    pub months: i64,
    pub start_date: String,
    pub end_date: String,
    pub amount: i64,
    pub sold_on: String,
    pub sold_by: Option<String>,
    pub voided: bool,
}

fn err<E: ToString>(e: E) -> String {
    e.to_string()
}

/// Returns ("guest" | "paid" | "ending" | "unpaid", latest end date).
/// "ending" means 7 days or less left. Subscriptions end on the end date (exclusive).
/// Voided subscriptions are ignored.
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
         FROM subscriptions WHERE member_id = ?1 AND voided_at IS NULL",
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

/// Sells a subscription of `months` Jalali months. The price is the plan's monthly price
/// times the months, stored with the sale so later price changes don't alter past income.
/// A new subscription starts when the current one ends, or today if none is running.
pub fn sell_subscription(
    conn: &Connection,
    member_id: i64,
    months: i64,
    plan_key: &str,
    user_id: i64,
    today: &str,
) -> Result<String, String> {
    if !(1..=24).contains(&months) {
        return Err("err_months".into());
    }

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

    let latest_end: Option<String> = conn
        .query_row(
            "SELECT MAX(end_date) FROM subscriptions WHERE member_id = ?1 AND voided_at IS NULL",
            params![member_id],
            |r| r.get(0),
        )
        .map_err(err)?;
    let start = match latest_end {
        Some(e) if e.as_str() > today => e,
        _ => today.to_string(),
    };
    let end = jalali::add_months_iso(&start, months as i32).ok_or_else(|| "err_generic".to_string())?;

    conn.execute(
        "INSERT INTO subscriptions
            (member_id, start_date, months, end_date, plan_key, amount, created_at, created_by)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![member_id, start, months, end, plan_key, amount, today, user_id],
    )
    .map_err(err)?;
    Ok(end)
}

pub fn list_subscriptions(conn: &Connection, member_id: i64) -> Result<Vec<SubscriptionRow>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT s.id, s.plan_key, s.months, s.start_date, s.end_date, s.amount,
                    COALESCE(NULLIF(s.created_at, ''), s.start_date), u.username, s.voided_at
             FROM subscriptions s
             LEFT JOIN users u ON u.id = s.created_by
             WHERE s.member_id = ?1
             ORDER BY s.id DESC",
        )
        .map_err(err)?;
    let rows = stmt
        .query_map(params![member_id], |r| {
            Ok(SubscriptionRow {
                id: r.get(0)?,
                plan_key: r.get(1)?,
                months: r.get(2)?,
                start_date: r.get(3)?,
                end_date: r.get(4)?,
                amount: r.get(5)?,
                sold_on: r.get(6)?,
                sold_by: r.get(7)?,
                voided: r.get::<_, Option<String>>(8)?.is_some(),
            })
        })
        .map_err(err)?;
    let out: rusqlite::Result<Vec<SubscriptionRow>> = rows.collect();
    out.map_err(err)
}

/// Cancels a sale made by mistake. Only a member's most recent subscription can be voided,
/// so the dates of later subscriptions never end up with a gap. The row is kept for the record.
pub fn void_subscription_inner(conn: &Connection, id: i64, user_id: i64) -> Result<(), String> {
    let row: Option<(i64, Option<String>)> = conn
        .query_row(
            "SELECT member_id, voided_at FROM subscriptions WHERE id = ?1",
            params![id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(err)?;
    let (member_id, voided_at) = row.ok_or_else(|| "err_subscription_not_found".to_string())?;
    if voided_at.is_some() {
        return Err("err_void_already".into());
    }
    let latest: Option<i64> = conn
        .query_row(
            "SELECT id FROM subscriptions
             WHERE member_id = ?1 AND voided_at IS NULL ORDER BY id DESC LIMIT 1",
            params![member_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(err)?;
    if latest != Some(id) {
        return Err("err_void_latest_only".into());
    }
    conn.execute(
        "UPDATE subscriptions SET voided_at = datetime('now', 'localtime'), voided_by = ?1 WHERE id = ?2",
        params![user_id, id],
    )
    .map_err(err)?;
    Ok(())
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

#[tauri::command]
pub fn add_subscription(
    member_id: i64,
    months: i64,
    plan_key: String,
    state: State<AppState>,
) -> Result<String, String> {
    let user = require_user(&state)?;
    let conn = state.db.lock().map_err(err)?;
    let today: String = conn
        .query_row("SELECT date('now', 'localtime')", [], |r| r.get(0))
        .map_err(err)?;
    sell_subscription(&conn, member_id, months, &plan_key, user.id, &today)
}

#[tauri::command]
pub fn list_member_subscriptions(
    member_id: i64,
    state: State<AppState>,
) -> Result<Vec<SubscriptionRow>, String> {
    require_user(&state)?;
    let conn = state.db.lock().map_err(err)?;
    list_subscriptions(&conn, member_id)
}

#[tauri::command]
pub fn void_subscription(id: i64, state: State<AppState>) -> Result<(), String> {
    let user = require_manager(&state)?;
    let conn = state.db.lock().map_err(err)?;
    void_subscription_inner(&conn, id, user.id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    fn setup() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        db::init(&c).unwrap();
        c.execute_batch(
            "INSERT INTO members (first_name, last_name, is_guest) VALUES ('Ali', 'R', 0), ('Guest', '', 1);
             INSERT INTO users (username, password_hash, role) VALUES ('boss', 'x', 'owner');
             UPDATE plans SET price_toman = 2000000 WHERE key = 'public';",
        )
        .unwrap();
        c
    }

    fn today(c: &Connection) -> String {
        c.query_row("SELECT date('now', 'localtime')", [], |r| r.get(0)).unwrap()
    }

    /// The end date of a one-month sale started on `start`, as a Jalali date.
    fn end_of_one_month_sale(start: &str) -> (i32, i32, i32) {
        let c = setup();
        let end = sell_subscription(&c, 1, 1, "public", 1, start).unwrap();
        let (y, m, d) = jalali::parse_iso(&end).unwrap();
        jalali::to_jalali(y, m, d)
    }

    #[test]
    fn one_month_means_one_jalali_month() {
        // 15 Dey 1404 (2026-01-05) -> 15 Bahman 1404
        assert_eq!(end_of_one_month_sale("2026-01-05"), (1404, 11, 15));
        // 1 Mehr 1405 (2026-09-23) -> 1 Aban 1405
        assert_eq!(end_of_one_month_sale("2026-09-23"), (1405, 8, 1));
    }

    #[test]
    fn month_end_dates_are_clamped_and_never_skip_a_month() {
        // 31 Shahrivar 1405 (2026-09-22): Mehr has only 30 days -> 30 Mehr.
        assert_eq!(end_of_one_month_sale("2026-09-22"), (1405, 7, 30));
        // 11 Bahman 1404 (2026-01-31) -> 11 Esfand 1404. A Gregorian "+1 month" would have
        // jumped to 3 March here, skipping February altogether.
        assert_eq!(end_of_one_month_sale("2026-01-31"), (1404, 12, 11));
    }

    #[test]
    fn twelve_months_is_one_jalali_year() {
        let c = setup();
        let end = sell_subscription(&c, 1, 12, "public", 1, "2026-03-21").unwrap();
        assert_eq!(end, "2027-03-21"); // 1 Farvardin 1405 -> 1 Farvardin 1406
    }

    #[test]
    fn sale_is_priced_and_recorded() {
        let c = setup();
        sell_subscription(&c, 1, 3, "public", 1, "2026-05-01").unwrap();
        let (amount, plan, by): (i64, String, i64) = c
            .query_row("SELECT amount, plan_key, created_by FROM subscriptions", [], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?))
            })
            .unwrap();
        assert_eq!((amount, plan.as_str(), by), (6_000_000, "public", 1));
    }

    #[test]
    fn rejects_guests_unpriced_plans_and_bad_months() {
        let c = setup();
        assert_eq!(sell_subscription(&c, 2, 1, "public", 1, "2026-05-01").unwrap_err(), "err_guest_no_subscription");
        assert_eq!(sell_subscription(&c, 1, 1, "vip", 1, "2026-05-01").unwrap_err(), "err_plan_price_not_set");
        assert_eq!(sell_subscription(&c, 1, 1, "nope", 1, "2026-05-01").unwrap_err(), "err_plan_not_found");
        assert_eq!(sell_subscription(&c, 1, 0, "public", 1, "2026-05-01").unwrap_err(), "err_months");
        assert_eq!(sell_subscription(&c, 1, 25, "public", 1, "2026-05-01").unwrap_err(), "err_months");
        assert_eq!(sell_subscription(&c, 99, 1, "public", 1, "2026-05-01").unwrap_err(), "err_member_not_found");
    }

    #[test]
    fn second_subscription_starts_when_the_first_ends() {
        let c = setup();
        let first_end = sell_subscription(&c, 1, 1, "public", 1, "2026-05-01").unwrap();
        sell_subscription(&c, 1, 1, "public", 1, "2026-05-10").unwrap();
        let start: String = c
            .query_row("SELECT start_date FROM subscriptions WHERE id = 2", [], |r| r.get(0))
            .unwrap();
        assert_eq!(start, first_end);
    }

    #[test]
    fn expired_subscription_restarts_from_today() {
        let c = setup();
        sell_subscription(&c, 1, 1, "public", 1, "2026-01-01").unwrap();
        sell_subscription(&c, 1, 1, "public", 1, "2026-06-01").unwrap();
        let start: String = c
            .query_row("SELECT start_date FROM subscriptions WHERE id = 2", [], |r| r.get(0))
            .unwrap();
        assert_eq!(start, "2026-06-01");
    }

    #[test]
    fn voiding_removes_the_subscription_from_the_status() {
        let c = setup();
        let t = today(&c);
        sell_subscription(&c, 1, 2, "public", 1, &t).unwrap();
        assert_eq!(payment_status(&c, 1).unwrap().0, "paid");
        void_subscription_inner(&c, 1, 1).unwrap();
        assert_eq!(payment_status(&c, 1).unwrap().0, "unpaid");
        assert_eq!(void_subscription_inner(&c, 1, 1).unwrap_err(), "err_void_already");
        assert_eq!(void_subscription_inner(&c, 42, 1).unwrap_err(), "err_subscription_not_found");
        // The row is kept for the record.
        assert!(list_subscriptions(&c, 1).unwrap()[0].voided);
    }

    #[test]
    fn only_the_latest_subscription_can_be_voided() {
        let c = setup();
        let t = today(&c);
        sell_subscription(&c, 1, 1, "public", 1, &t).unwrap();
        sell_subscription(&c, 1, 1, "public", 1, &t).unwrap();
        assert_eq!(void_subscription_inner(&c, 1, 1).unwrap_err(), "err_void_latest_only");
        void_subscription_inner(&c, 2, 1).unwrap();
        void_subscription_inner(&c, 1, 1).unwrap();
    }

    #[test]
    fn guests_show_as_guest() {
        let c = setup();
        assert_eq!(payment_status(&c, 2).unwrap().0, "guest");
    }
}
