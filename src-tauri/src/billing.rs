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
    /// Money this member still owes (open debts).
    pub debt_total: i64,
}

#[derive(Serialize)]
pub struct SubscriptionRow {
    pub id: i64,
    pub plan_key: String,
    pub months: i64,
    pub start_date: String,
    pub end_date: String,
    pub amount: i64,
    /// The payment date chosen when the subscription was recorded (used for receipts and income).
    pub sold_on: String,
    /// The day the subscription was entered into the app (may be later than the payment date).
    pub recorded_on: String,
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

/// Number of monthly periods (1..=120) needed to cover a subscription that starts on `start`
/// and ends on `end`: the smallest n for which start + n Jalali months is on or after `end`.
/// A started month counts as a whole month. Returns None when the dates are invalid, `end` is
/// not after `start`, or the period is longer than 120 months.
pub fn billed_months(start: &str, end: &str) -> Option<i64> {
    if jalali::parse_iso(start).is_none() || jalali::parse_iso(end).is_none() || end <= start {
        return None;
    }
    for n in 1..=120i64 {
        let limit = jalali::add_months_iso(start, n as i32)?;
        if limit.as_str() >= end {
            return Some(n);
        }
    }
    None
}

/// Sells a subscription of `months` Jalali months, paid on `today`.
pub fn sell_subscription(
    conn: &Connection,
    member_id: i64,
    months: i64,
    plan_key: &str,
    user_id: i64,
    today: &str,
) -> Result<String, String> {
    sell_subscription_on(conn, member_id, months, plan_key, user_id, today, today)
}

/// Sells a subscription of `months` Jalali months. The price is the plan's monthly price
/// times the months, stored with the sale so later price changes don't alter past income.
/// A new subscription starts when the current one ends, or on the payment date if none is running.
/// `today` is the day the sale is recorded; `paid_on` is the day the money was actually received
/// (it may be earlier when a payment is entered later). Income is counted on `paid_on`.
pub fn sell_subscription_on(
    conn: &Connection,
    member_id: i64,
    months: i64,
    plan_key: &str,
    user_id: i64,
    today: &str,
    paid_on: &str,
) -> Result<String, String> {
    sell_subscription_inner(conn, member_id, Some(months), plan_key, user_id, today, paid_on, None, None)
}

/// Sells a subscription that ends on a manually chosen date instead of a preset number of
/// months. The price is the plan's monthly price times the number of months the period covers
/// (a started month counts as a whole month); that number is stored as `months`.
pub fn sell_subscription_until(
    conn: &Connection,
    member_id: i64,
    plan_key: &str,
    user_id: i64,
    today: &str,
    paid_on: &str,
    end_date: &str,
) -> Result<String, String> {
    sell_subscription_inner(conn, member_id, None, plan_key, user_id, today, paid_on, Some(end_date), None)
}

#[allow(clippy::too_many_arguments)]
fn sell_subscription_inner(
    conn: &Connection,
    member_id: i64,
    months: Option<i64>,
    plan_key: &str,
    user_id: i64,
    today: &str,
    paid_on: &str,
    end_date: Option<&str>,
    custom_amount: Option<i64>,
) -> Result<String, String> {
    if let Some(a) = custom_amount {
        if a <= 0 {
            return Err("err_amount".into());
        }
    }
    if let Some(m) = months {
        if !(1..=24).contains(&m) {
            return Err("err_months".into());
        }
    }
    if jalali::parse_iso(paid_on).is_none() {
        return Err("err_expense_date".into());
    }
    if paid_on > today {
        return Err("err_date_future".into());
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
    if custom_amount.is_none() && price <= 0 {
        return Err("err_plan_price_not_set".into());
    }

    let latest_end: Option<String> = conn
        .query_row(
            "SELECT MAX(end_date) FROM subscriptions WHERE member_id = ?1 AND voided_at IS NULL",
            params![member_id],
            |r| r.get(0),
        )
        .map_err(err)?;
    let start = match latest_end {
        Some(e) if e.as_str() > paid_on => e,
        _ => paid_on.to_string(),
    };

    let (billed, end) = match end_date {
        Some(chosen) => {
            if jalali::parse_iso(chosen).is_none() || chosen <= start.as_str() {
                return Err("err_end_date".into());
            }
            let billed = billed_months(&start, chosen).ok_or_else(|| "err_end_too_long".to_string())?;
            (billed, chosen.to_string())
        }
        None => {
            let m = months.unwrap_or(0);
            let end = jalali::add_months_iso(&start, m as i32).ok_or_else(|| "err_generic".to_string())?;
            (m, end)
        }
    };
    let amount = match custom_amount {
        Some(a) => a,
        None => price.checked_mul(billed).ok_or_else(|| "err_amount".to_string())?,
    };

    conn.execute(
        "INSERT INTO subscriptions
            (member_id, start_date, months, end_date, plan_key, amount, created_at, created_by, paid_on)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![member_id, start, billed, end, plan_key, amount, today, user_id, paid_on],
    )
    .map_err(err)?;
    Ok(end)
}

/// Renews every active, non-guest member of a class for the given plan and months.
/// Each member gets a new paid subscription starting today (or after their current one ends).
/// Returns the number of renewed members.
#[tauri::command]
pub fn renew_class_members(
    class_id: i64,
    plan_key: String,
    months: i64,
    state: State<AppState>,
) -> Result<i64, String> {
    let user = require_manager(&state)?;
    let mut conn = state.db.lock().map_err(err)?;
    let today: String = conn
        .query_row("SELECT date('now', 'localtime')", [], |r| r.get(0))
        .map_err(err)?;
    let tx = conn.transaction().map_err(err)?;
    let exists: i64 = tx
        .query_row(
            "SELECT COUNT(*) FROM classes WHERE id = ?1",
            params![class_id],
            |r| r.get(0),
        )
        .map_err(err)?;
    if exists == 0 {
        return Err("err_class_not_found".into());
    }
    let members: Vec<i64> = {
        let mut stmt = tx
            .prepare(
                "SELECT m.id FROM member_classes mc
                 JOIN members m ON m.id = mc.member_id
                 WHERE mc.class_id = ?1 AND m.active = 1 AND m.is_guest = 0
                 ORDER BY m.id",
            )
            .map_err(err)?;
        let rows = stmt.query_map(params![class_id], |r| r.get(0)).map_err(err)?;
        rows.collect::<rusqlite::Result<Vec<i64>>>().map_err(err)?
    };
    let mut count = 0i64;
    for member_id in members {
        sell_subscription_inner(
            &tx,
            member_id,
            Some(months),
            &plan_key,
            user.id,
            &today,
            &today,
            None,
            None,
        )?;
        count += 1;
    }
    tx.commit().map_err(err)?;
    Ok(count)
}

pub fn list_subscriptions(conn: &Connection, member_id: i64) -> Result<Vec<SubscriptionRow>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT s.id, s.plan_key, s.months, s.start_date, s.end_date, s.amount,
                    COALESCE(NULLIF(s.paid_on, ''), substr(NULLIF(s.created_at, ''), 1, 10), s.start_date),
                    u.username, s.voided_at,
                    substr(COALESCE(s.created_at, ''), 1, 10)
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
                recorded_on: r.get(9)?,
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
    let debt_total = crate::debts::member_debt_total(&conn, member_id).map_err(err)?;
    Ok(Billing {
        status,
        end_date,
        class_id,
        debt_total,
    })
}

/// Sells a subscription. `paid_on` is the day the money was received; when it is not given
/// (or empty), today is used. A payment may be backdated, e.g. when it is entered weeks later.
/// When `end_date` is given, the subscription ends on that date instead of `months` months later.
#[tauri::command]
pub fn add_subscription(
    member_id: i64,
    months: i64,
    plan_key: String,
    paid_on: Option<String>,
    end_date: Option<String>,
    amount: Option<i64>,
    state: State<AppState>,
) -> Result<String, String> {
    let user = require_user(&state)?;
    let conn = state.db.lock().map_err(err)?;
    let today: String = conn
        .query_row("SELECT date('now', 'localtime')", [], |r| r.get(0))
        .map_err(err)?;
    let paid = match paid_on {
        Some(p) if !p.trim().is_empty() => p.trim().to_string(),
        _ => today.clone(),
    };
    let end = match end_date.map(|e| e.trim().to_string()).filter(|e| !e.is_empty()) {
        Some(end) => sell_subscription_inner(
            &conn,
            member_id,
            None,
            &plan_key,
            user.id,
            &today,
            &paid,
            Some(&end),
            amount,
        ),
        None => sell_subscription_inner(
            &conn,
            member_id,
            Some(months),
            &plan_key,
            user.id,
            &today,
            &paid,
            None,
            amount,
        ),
    }?;
    let member_name: String = conn
        .query_row(
            "SELECT TRIM(COALESCE(first_name, '') || ' ' || COALESCE(last_name, '')) FROM members WHERE id = ?1",
            params![member_id],
            |r| r.get(0),
        )
        .unwrap_or_default();
    let saved_amount: i64 = conn
        .query_row(
            "SELECT amount FROM subscriptions WHERE member_id = ?1 ORDER BY id DESC LIMIT 1",
            params![member_id],
            |r| r.get(0),
        )
        .unwrap_or(0);
    crate::audit::log(
        &conn,
        user.id,
        "subscription_added",
        &format!("{member_name} · {saved_amount}"),
    );
    Ok(end)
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
    let info: Option<(String, i64)> = conn
        .query_row(
            "SELECT TRIM(COALESCE(m.first_name, '') || ' ' || COALESCE(m.last_name, '')), s.amount
             FROM subscriptions s JOIN members m ON m.id = s.member_id WHERE s.id = ?1",
            params![id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(err)?;
    void_subscription_inner(&conn, id, user.id)?;
    if let Some((name, amount)) = info {
        crate::audit::log(&conn, user.id, "subscription_voided", &format!("{name} · {amount}"));
    }
    Ok(())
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

    #[test]
    fn payment_date_can_be_backdated_and_is_used_for_income() {
        let c = setup();
        // Recorded on 2026-06-14, but the member actually paid on 2026-05-30.
        let end = sell_subscription_on(&c, 1, 1, "public", 1, "2026-06-14", "2026-05-30").unwrap();
        let (start, paid_on, created_at): (String, String, String) = c
            .query_row("SELECT start_date, paid_on, created_at FROM subscriptions", [], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?))
            })
            .unwrap();
        assert_eq!(start, "2026-05-30");
        assert_eq!(paid_on, "2026-05-30");
        assert_eq!(created_at, "2026-06-14");
        assert_eq!(end, jalali::add_months_iso("2026-05-30", 1).unwrap());
        let row = &list_subscriptions(&c, 1).unwrap()[0];
        assert_eq!((row.sold_on.as_str(), row.recorded_on.as_str()), ("2026-05-30", "2026-06-14"));
    }

    #[test]
    fn payment_date_cannot_be_in_the_future_or_invalid() {
        let c = setup();
        assert_eq!(
            sell_subscription_on(&c, 1, 1, "public", 1, "2026-06-14", "2026-06-15").unwrap_err(),
            "err_date_future"
        );
        assert_eq!(
            sell_subscription_on(&c, 1, 1, "public", 1, "2026-06-14", "2026-02-30").unwrap_err(),
            "err_expense_date"
        );
        assert_eq!(
            sell_subscription_on(&c, 1, 1, "public", 1, "2026-06-14", "soon").unwrap_err(),
            "err_expense_date"
        );
    }

    #[test]
    fn backdated_payment_still_starts_after_an_active_subscription() {
        let c = setup();
        let first_end = sell_subscription_on(&c, 1, 1, "public", 1, "2026-05-01", "2026-05-01").unwrap();
        // Paid on 2026-05-10 while the first subscription runs until `first_end`.
        sell_subscription_on(&c, 1, 1, "public", 1, "2026-06-14", "2026-05-10").unwrap();
        let (start, paid_on): (String, String) = c
            .query_row("SELECT start_date, paid_on FROM subscriptions WHERE id = 2", [], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .unwrap();
        assert_eq!(start, first_end);
        assert_eq!(paid_on, "2026-05-10");
    }

    #[test]
    fn billed_months_counts_any_started_month_as_a_whole_month() {
        // 2026-12-29 is 8 Dey 1405; +1 Jalali month is 8 Bahman (2027-01-28), +2 is 8 Esfand (2027-02-27).
        assert_eq!(billed_months("2026-12-29", "2027-01-20"), Some(1)); // 30 Dey: same month
        assert_eq!(billed_months("2026-12-29", "2027-01-28"), Some(1)); // exactly one month
        assert_eq!(billed_months("2026-12-29", "2027-01-29"), Some(2)); // one day past one month
        assert_eq!(billed_months("2026-12-29", "2027-02-27"), Some(2)); // exactly two months
        assert_eq!(billed_months("2026-12-29", "2027-02-28"), Some(3));
        assert_eq!(billed_months("2026-12-29", "2026-12-29"), None);
        assert_eq!(billed_months("2026-12-29", "2026-12-20"), None);
        assert_eq!(billed_months("2026-12-29", "2026-02-30"), None);
        assert_eq!(billed_months("2026-12-29", "2040-01-01"), None); // more than 10 years
    }

    #[test]
    fn a_manual_end_date_is_stored_and_priced_by_the_months_it_covers() {
        let c = setup();
        // Paid on 2026-12-29 (8 Dey 1405), ends 2027-01-20 (30 Dey 1405): 22 days -> billed as 1 month.
        let end = sell_subscription_until(&c, 1, "public", 1, "2026-12-29", "2026-12-29", "2027-01-20").unwrap();
        assert_eq!(end, "2027-01-20");
        let (start, months, amount, plan): (String, i64, i64, String) = c
            .query_row("SELECT start_date, months, amount, plan_key FROM subscriptions WHERE id = 1", [], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
            })
            .unwrap();
        assert_eq!((start.as_str(), months, amount, plan.as_str()), ("2026-12-29", 1, 2_000_000, "public"));

        // Another member: 2026-12-29 -> 2027-02-27 is exactly two months (8 Esfand 1405).
        c.execute_batch(
            "INSERT INTO members (first_name, last_name, is_guest) VALUES ('Sara', 'A', 0);
             UPDATE plans SET price_toman = 5000000 WHERE key = 'vip';",
        )
        .unwrap();
        let end = sell_subscription_until(&c, 3, "vip", 1, "2026-12-29", "2026-12-29", "2027-02-27").unwrap();
        assert_eq!(end, "2027-02-27");
        let (months, amount): (i64, i64) = c
            .query_row("SELECT months, amount FROM subscriptions WHERE member_id = 3", [], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .unwrap();
        assert_eq!((months, amount), (2, 10_000_000));
        let stored_end: String = c
            .query_row("SELECT end_date FROM subscriptions WHERE member_id = 3", [], |r| r.get(0))
            .unwrap();
        assert_eq!(stored_end, "2027-02-27");
    }

    #[test]
    fn a_custom_amount_replaces_the_plan_price() {
        let c = setup();
        let end = sell_subscription_inner(
            &c,
            1,
            None,
            "public",
            1,
            "2026-12-29",
            "2026-12-29",
            Some("2027-01-11"),
            Some(350_000),
        )
        .unwrap();
        assert_eq!(end, "2027-01-11");
        let (amount, months): (i64, i64) = c
            .query_row("SELECT amount, months FROM subscriptions", [], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap();
        assert_eq!((amount, months), (350_000, 1));

        // A plan without a price still works when the amount is entered by hand.
        c.execute("UPDATE plans SET price_toman = 0 WHERE key = 'vip'", []).unwrap();
        sell_subscription_inner(&c, 1, Some(1), "vip", 1, "2026-12-29", "2026-12-29", None, Some(900_000)).unwrap();
        let vip_amount: i64 = c
            .query_row("SELECT amount FROM subscriptions WHERE plan_key = 'vip'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(vip_amount, 900_000);

        assert_eq!(
            sell_subscription_inner(&c, 1, Some(1), "public", 1, "2026-12-29", "2026-12-29", None, Some(0)).unwrap_err(),
            "err_amount"
        );
        assert_eq!(
            sell_subscription_inner(&c, 1, Some(1), "nope", 1, "2026-12-29", "2026-12-29", None, Some(1000)).unwrap_err(),
            "err_plan_not_found"
        );
    }

    #[test]
    fn manual_end_date_validation_and_chaining() {
        let c = setup();
        let t = "2026-12-29";
        assert_eq!(sell_subscription_until(&c, 1, "public", 1, t, t, t).unwrap_err(), "err_end_date");
        assert_eq!(
            sell_subscription_until(&c, 1, "public", 1, t, t, "2026-12-01").unwrap_err(),
            "err_end_date"
        );
        assert_eq!(
            sell_subscription_until(&c, 1, "public", 1, t, t, "2026-02-30").unwrap_err(),
            "err_end_date"
        );
        assert_eq!(
            sell_subscription_until(&c, 1, "public", 1, t, t, "2040-01-01").unwrap_err(),
            "err_end_too_long"
        );
        assert_eq!(
            sell_subscription_until(&c, 2, "public", 1, t, t, "2027-01-20").unwrap_err(),
            "err_guest_no_subscription"
        );
        assert_eq!(
            sell_subscription_until(&c, 1, "vip", 1, t, t, "2027-01-20").unwrap_err(),
            "err_plan_price_not_set"
        );

        // A running subscription keeps its end date: the new one starts there and must end later.
        let first_end = sell_subscription_until(&c, 1, "public", 1, t, t, "2027-01-20").unwrap();
        assert_eq!(
            sell_subscription_until(&c, 1, "public", 1, "2027-01-10", "2027-01-10", &first_end).unwrap_err(),
            "err_end_date"
        );
        let end = sell_subscription_until(&c, 1, "public", 1, "2027-01-10", "2027-01-10", "2027-03-01").unwrap();
        let (start, months): (String, i64) = c
            .query_row("SELECT start_date, months FROM subscriptions WHERE id = 2", [], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .unwrap();
        assert_eq!(start, first_end);
        assert_eq!(end, "2027-03-01");
        // 2027-01-20 -> 2027-02-19 is one month, -> 2027-03-20 is two months, so 2027-03-01 costs 2.
        assert_eq!(months, 2);
    }
}
