//! Correcting dates that were saved with a wrong system clock.
//! A date is wrong when it is in the future or before the year 2000 (for example 2027 or 1960).
//! Only wrong dates can be changed once, and the new date must be a real past date.

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::access::require_manager;
use crate::jalali;
use crate::AppState;

#[derive(Serialize)]
pub struct BadSubscription {
    pub id: i64,
    pub plan_key: String,
    pub plan_name: String,
    pub months: i64,
    pub amount: i64,
    pub paid_on: String,
}

#[derive(Serialize)]
pub struct BadDebt {
    pub id: i64,
    pub title: String,
    pub incurred_on: String,
}

#[derive(Serialize)]
pub struct BadDebtPayment {
    pub id: i64,
    pub debt_id: i64,
    pub title: String,
    pub paid_on: String,
    pub amount: i64,
}

#[derive(Serialize)]
pub struct BadDates {
    pub member_id: i64,
    pub member_name: String,
    pub created_at: String,
    pub created_at_wrong: bool,
    pub subscriptions: Vec<BadSubscription>,
    pub debts: Vec<BadDebt>,
    pub debt_payments: Vec<BadDebtPayment>,
}

#[derive(Deserialize)]
pub struct IdDate {
    pub id: i64,
    pub date: String,
}

#[derive(Deserialize)]
pub struct DateFixInput {
    pub member_id: i64,
    pub created_at: Option<String>,
    #[serde(default)]
    pub subscriptions: Vec<IdDate>,
    #[serde(default)]
    pub debts: Vec<IdDate>,
    #[serde(default)]
    pub debt_payments: Vec<IdDate>,
}

/// Dates before this day are treated as a wrong system clock (for example the year 1960).
const MIN_VALID_DATE: &str = "2000-01-01";

fn err<E: ToString>(e: E) -> String {
    e.to_string()
}

fn is_wrong_date(date: &str, today: &str) -> bool {
    !date.is_empty() && (date > today || date < MIN_VALID_DATE)
}

fn today(conn: &Connection) -> Result<String, String> {
    conn.query_row("SELECT date('now', 'localtime')", [], |r| r.get(0))
        .map_err(err)
}

/// Finds members with dates in the future (wrong dates). With `member_id`, only that member.
fn bad_dates_for(conn: &Connection, member_id: Option<i64>) -> Result<Vec<BadDates>, String> {
    let today = today(conn)?;
    let mut stmt = conn
        .prepare(
            "SELECT m.id, TRIM(COALESCE(m.first_name, '') || ' ' || COALESCE(m.last_name, '')),
                    substr(COALESCE(m.created_at, ''), 1, 10)
             FROM members m
             WHERE (?1 IS NULL OR m.id = ?1)
             ORDER BY m.id",
        )
        .map_err(err)?;
    let members: Vec<(i64, String, String)> = {
        let rows = stmt
            .query_map(params![member_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .map_err(err)?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(err)?);
        }
        out
    };

    let mut out = Vec::new();
    for (mid, name, created_at) in members {
        let created_at_wrong = is_wrong_date(&created_at, &today);

        let subscriptions: Vec<BadSubscription> = {
            let mut s = conn
                .prepare(
                    "SELECT s.id, s.plan_key, COALESCE(p.name, ''), s.months, s.amount,
                            COALESCE(NULLIF(s.paid_on, ''), substr(NULLIF(s.created_at, ''), 1, 10), s.start_date)
                     FROM subscriptions s
                     LEFT JOIN plans p ON p.key = s.plan_key
                     WHERE s.member_id = ?1 AND s.voided_at IS NULL
                       AND (COALESCE(NULLIF(s.paid_on, ''), substr(NULLIF(s.created_at, ''), 1, 10), s.start_date) > ?2
                            OR COALESCE(NULLIF(s.paid_on, ''), substr(NULLIF(s.created_at, ''), 1, 10), s.start_date) < ?3)
                     ORDER BY s.id",
                )
                .map_err(err)?;
            let rows = s
                .query_map(params![mid, today, MIN_VALID_DATE], |r| {
                    Ok(BadSubscription {
                        id: r.get(0)?,
                        plan_key: r.get(1)?,
                        plan_name: r.get(2)?,
                        months: r.get(3)?,
                        amount: r.get(4)?,
                        paid_on: r.get(5)?,
                    })
                })
                .map_err(err)?;
            let mut list = Vec::new();
            for row in rows {
                list.push(row.map_err(err)?);
            }
            list
        };

        let debts: Vec<BadDebt> = {
            let mut s = conn
                .prepare(
                    "SELECT id, title, incurred_on FROM debts
                     WHERE member_id = ?1 AND voided_at IS NULL AND (incurred_on > ?2 OR incurred_on < ?3)
                     ORDER BY id",
                )
                .map_err(err)?;
            let rows = s
                .query_map(params![mid, today, MIN_VALID_DATE], |r| {
                    Ok(BadDebt {
                        id: r.get(0)?,
                        title: r.get(1)?,
                        incurred_on: r.get(2)?,
                    })
                })
                .map_err(err)?;
            let mut list = Vec::new();
            for row in rows {
                list.push(row.map_err(err)?);
            }
            list
        };

        let debt_payments: Vec<BadDebtPayment> = {
            let mut s = conn
                .prepare(
                    "SELECT p.id, p.debt_id, d.title, p.paid_on, p.amount
                     FROM debt_payments p
                     JOIN debts d ON d.id = p.debt_id
                     WHERE p.member_id = ?1 AND p.voided_at IS NULL AND d.voided_at IS NULL
                       AND (p.paid_on > ?2 OR p.paid_on < ?3)
                     ORDER BY p.id",
                )
                .map_err(err)?;
            let rows = s
                .query_map(params![mid, today, MIN_VALID_DATE], |r| {
                    Ok(BadDebtPayment {
                        id: r.get(0)?,
                        debt_id: r.get(1)?,
                        title: r.get(2)?,
                        paid_on: r.get(3)?,
                        amount: r.get(4)?,
                    })
                })
                .map_err(err)?;
            let mut list = Vec::new();
            for row in rows {
                list.push(row.map_err(err)?);
            }
            list
        };

        if created_at_wrong || !subscriptions.is_empty() || !debts.is_empty() || !debt_payments.is_empty() {
            out.push(BadDates {
                member_id: mid,
                member_name: name,
                created_at,
                created_at_wrong,
                subscriptions,
                debts,
                debt_payments,
            });
        }
    }
    Ok(out)
}

fn check_new_date(date: &str, today: &str) -> Result<(), String> {
    if jalali::parse_iso(date).is_none() {
        return Err("err_expense_date".into());
    }
    if date > today {
        return Err("err_date_future".into());
    }
    if date < MIN_VALID_DATE {
        return Err("err_date_too_old".into());
    }
    Ok(())
}

fn fix_dates_inner(conn: &Connection, input: &DateFixInput) -> Result<(), String> {
    let today = today(conn)?;
    let tx = conn.unchecked_transaction().map_err(err)?;

    if let Some(new_date) = input.created_at.as_deref() {
        check_new_date(new_date, &today)?;
        let current: Option<String> = tx
            .query_row(
                "SELECT substr(COALESCE(created_at, ''), 1, 10) FROM members WHERE id = ?1",
                params![input.member_id],
                |r| r.get(0),
            )
            .ok();
        let current = current.ok_or_else(|| "err_member_not_found".to_string())?;
        if !is_wrong_date(&current, &today) {
            return Err("err_date_not_wrong".into());
        }
        tx.execute(
            "UPDATE members SET created_at = ?1 WHERE id = ?2",
            params![new_date, input.member_id],
        )
        .map_err(err)?;
    }

    for item in &input.subscriptions {
        check_new_date(&item.date, &today)?;
        let row: Option<(String, String, String)> = tx
            .query_row(
                "SELECT COALESCE(NULLIF(paid_on, ''), substr(NULLIF(created_at, ''), 1, 10), start_date),
                        start_date, end_date
                 FROM subscriptions
                 WHERE id = ?1 AND member_id = ?2 AND voided_at IS NULL",
                params![item.id, input.member_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .ok();
        let (old_paid, start, end) = row.ok_or_else(|| "err_subscription_not_found".to_string())?;
        if !is_wrong_date(&old_paid, &today) {
            return Err("err_date_not_wrong".into());
        }
        // Shift the subscription period by the same number of days as the payment date.
        let delta: i64 = tx
            .query_row(
                "SELECT CAST(julianday(?1) - julianday(?2) AS INTEGER)",
                params![item.date, old_paid],
                |r| r.get(0),
            )
            .map_err(err)?;
        let modifier = format!("{} days", delta);
        let new_start: String = tx
            .query_row("SELECT date(?1, ?2)", params![start, modifier], |r| r.get(0))
            .map_err(err)?;
        let new_end: String = tx
            .query_row("SELECT date(?1, ?2)", params![end, modifier], |r| r.get(0))
            .map_err(err)?;
        tx.execute(
            "UPDATE subscriptions SET paid_on = ?1, start_date = ?2, end_date = ?3 WHERE id = ?4",
            params![item.date, new_start, new_end, item.id],
        )
        .map_err(err)?;
    }

    for item in &input.debts {
        check_new_date(&item.date, &today)?;
        let old: Option<String> = tx
            .query_row(
                "SELECT incurred_on FROM debts WHERE id = ?1 AND member_id = ?2 AND voided_at IS NULL",
                params![item.id, input.member_id],
                |r| r.get(0),
            )
            .ok();
        let old = old.ok_or_else(|| "err_debt_not_found".to_string())?;
        if !is_wrong_date(&old, &today) {
            return Err("err_date_not_wrong".into());
        }
        tx.execute(
            "UPDATE debts SET incurred_on = ?1 WHERE id = ?2",
            params![item.date, item.id],
        )
        .map_err(err)?;
    }

    for item in &input.debt_payments {
        check_new_date(&item.date, &today)?;
        let old: Option<String> = tx
            .query_row(
                "SELECT paid_on FROM debt_payments WHERE id = ?1 AND member_id = ?2 AND voided_at IS NULL",
                params![item.id, input.member_id],
                |r| r.get(0),
            )
            .ok();
        let old = old.ok_or_else(|| "err_debt_not_found".to_string())?;
        if !is_wrong_date(&old, &today) {
            return Err("err_date_not_wrong".into());
        }
        tx.execute(
            "UPDATE debt_payments SET paid_on = ?1 WHERE id = ?2",
            params![item.date, item.id],
        )
        .map_err(err)?;
    }

    tx.commit().map_err(err)?;
    Ok(())
}

#[tauri::command]
pub fn bad_dates_overview(state: State<AppState>) -> Result<Vec<BadDates>, String> {
    require_manager(&state)?;
    let conn = state.db.lock().map_err(err)?;
    bad_dates_for(&conn, None)
}

#[tauri::command]
pub fn member_bad_dates(member_id: i64, state: State<AppState>) -> Result<Option<BadDates>, String> {
    require_manager(&state)?;
    let conn = state.db.lock().map_err(err)?;
    Ok(bad_dates_for(&conn, Some(member_id))?.into_iter().next())
}

#[tauri::command]
pub fn fix_member_dates(input: DateFixInput, state: State<AppState>) -> Result<(), String> {
    require_manager(&state)?;
    let conn = state.db.lock().map_err(err)?;
    fix_dates_inner(&conn, &input)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    fn setup() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        db::init(&c).unwrap();
        c
    }

    #[test]
    fn future_dates_are_found_and_only_wrong_dates_can_be_fixed() {
        let c = setup();
        c.execute_batch(
            "INSERT INTO members (id, first_name, last_name, created_at) VALUES
                (1, 'Wrong', 'Dates', '2027-05-01 10:00:00'),
                (2, 'Good', 'Dates', '2020-05-01 10:00:00');
             INSERT INTO subscriptions (id, member_id, start_date, months, end_date, plan_key, amount, created_at, paid_on)
                VALUES (1, 1, '2027-05-01', 1, '2027-06-01', 'public', 2000000, '2027-05-01', '2027-05-01');
             INSERT INTO debts (id, member_id, title, amount, incurred_on)
                VALUES (1, 1, 'Old debt', 500000, '2027-05-02');
             INSERT INTO debt_payments (id, debt_id, member_id, paid_on, amount)
                VALUES (1, 1, 1, '2027-05-03', 200000);",
        )
        .unwrap();

        let all = bad_dates_for(&c, None).unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].member_id, 1);
        assert!(all[0].created_at_wrong);
        assert_eq!(all[0].subscriptions.len(), 1);
        assert_eq!(all[0].debts.len(), 1);
        assert_eq!(all[0].debt_payments.len(), 1);
        assert!(bad_dates_for(&c, Some(2)).unwrap().is_empty());

        let input = DateFixInput {
            member_id: 1,
            created_at: Some("2021-05-01".into()),
            subscriptions: vec![IdDate { id: 1, date: "2021-05-01".into() }],
            debts: vec![IdDate { id: 1, date: "2021-05-02".into() }],
            debt_payments: vec![IdDate { id: 1, date: "2021-05-03".into() }],
        };
        fix_dates_inner(&c, &input).unwrap();
        assert!(bad_dates_for(&c, None).unwrap().is_empty());

        let (created, start, end, paid): (String, String, String, String) = c
            .query_row(
                "SELECT m.created_at, s.start_date, s.end_date, s.paid_on
                 FROM members m JOIN subscriptions s ON s.member_id = m.id WHERE m.id = 1",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .unwrap();
        assert_eq!(created, "2021-05-01");
        assert_eq!((paid.as_str(), start.as_str(), end.as_str()), ("2021-05-01", "2021-05-01", "2021-06-01"));
        let incurred: String = c.query_row("SELECT incurred_on FROM debts WHERE id = 1", [], |r| r.get(0)).unwrap();
        assert_eq!(incurred, "2021-05-02");
        let pay_date: String = c
            .query_row("SELECT paid_on FROM debt_payments WHERE id = 1", [], |r| r.get(0))
            .unwrap();
        assert_eq!(pay_date, "2021-05-03");

        // A correct date cannot be changed again.
        let again = DateFixInput {
            member_id: 1,
            created_at: Some("2020-01-01".into()),
            subscriptions: vec![],
            debts: vec![],
            debt_payments: vec![],
        };
        assert_eq!(fix_dates_inner(&c, &again).unwrap_err(), "err_date_not_wrong");

        // A new date in the future is refused.
        c.execute("UPDATE members SET created_at = '2027-05-01 10:00:00' WHERE id = 1", [])
            .unwrap();
        let future_date: String = c
            .query_row("SELECT date('now', 'localtime', '+1 year')", [], |r| r.get(0))
            .unwrap();
        let future = DateFixInput {
            member_id: 1,
            created_at: Some(future_date),
            subscriptions: vec![],
            debts: vec![],
            debt_payments: vec![],
        };
        assert_eq!(fix_dates_inner(&c, &future).unwrap_err(), "err_date_future");
    }

    #[test]
    fn very_old_dates_are_fixed_once_and_new_dates_cannot_be_too_old() {
        let c = setup();
        c.execute_batch(
            "INSERT INTO members (id, first_name, last_name, created_at) VALUES
                (1, 'Old', 'Clock', '1960-05-01 10:00:00');
             INSERT INTO subscriptions (id, member_id, start_date, months, end_date, plan_key, amount, created_at, paid_on)
                VALUES (1, 1, '1960-05-01', 1, '1960-06-01', 'public', 2000000, '1960-05-01', '1960-05-01');",
        )
        .unwrap();
        let all = bad_dates_for(&c, None).unwrap();
        assert_eq!(all.len(), 1);
        assert!(all[0].created_at_wrong);
        assert_eq!(all[0].subscriptions.len(), 1);

        let too_old = DateFixInput {
            member_id: 1,
            created_at: Some("1990-01-01".into()),
            subscriptions: vec![],
            debts: vec![],
            debt_payments: vec![],
        };
        assert_eq!(fix_dates_inner(&c, &too_old).unwrap_err(), "err_date_too_old");

        let fix = DateFixInput {
            member_id: 1,
            created_at: Some("2024-05-01".into()),
            subscriptions: vec![IdDate { id: 1, date: "2024-05-02".into() }],
            debts: vec![],
            debt_payments: vec![],
        };
        fix_dates_inner(&c, &fix).unwrap();
        assert!(bad_dates_for(&c, None).unwrap().is_empty());

        // The date is no longer wrong, so it cannot be changed a second time.
        let again = DateFixInput {
            member_id: 1,
            created_at: Some("2023-01-01".into()),
            subscriptions: vec![],
            debts: vec![],
            debt_payments: vec![],
        };
        assert_eq!(fix_dates_inner(&c, &again).unwrap_err(), "err_date_not_wrong");
    }
}
