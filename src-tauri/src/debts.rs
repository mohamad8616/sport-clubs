//! Debts: money a member still owes (unpaid subscription months, class fees, ...).
//! A debt is stored on the member and listed in Accounting. Members can pay in parts;
//! every payment keeps its own payment date and counts as income on that date.

use std::collections::{HashMap, HashSet};

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::access::{require_manager, require_user};
use crate::jalali;
use crate::AppState;

const MAX_AMOUNT: i64 = 1_000_000_000_000;

#[derive(Serialize)]
pub struct DebtPaymentRow {
    pub id: i64,
    pub debt_id: i64,
    pub member_id: i64,
    pub member_name: String,
    pub paid_on: String,
    pub amount: i64,
    pub created_by: Option<String>,
    pub voided: bool,
}

#[derive(Serialize)]
pub struct DebtRow {
    pub id: i64,
    pub member_id: i64,
    pub member_name: String,
    pub title: String,
    /// The full amount that was owed when the debt was recorded.
    pub amount: i64,
    /// Sum of payments that are not voided.
    pub paid: i64,
    /// What is still owed (never negative).
    pub remaining: i64,
    pub incurred_on: String,
    pub plan_key: Option<String>,
    pub months: Option<i64>,
    pub created_by: Option<String>,
    pub voided: bool,
    /// True when the debt is fully paid (not voided and nothing left).
    pub settled: bool,
    pub payments: Vec<DebtPaymentRow>,
}

#[derive(Serialize)]
pub struct DebtsOverview {
    pub outstanding_total: i64,
    pub outstanding_count: i64,
    pub debtor_count: i64,
    /// All debts that are not voided: open ones first, then settled ones.
    pub debts: Vec<DebtRow>,
    pub collected_total: i64,
    pub collected_count: i64,
    /// Debt payments received in the requested date range.
    pub collected: Vec<DebtPaymentRow>,
}

#[derive(Deserialize, Clone)]
pub struct DebtInput {
    pub member_id: i64,
    #[serde(default)]
    pub title: String,
    /// Used when `plan_key` is not given. When a plan is chosen, the price comes from the plan.
    #[serde(default)]
    pub amount: i64,
    /// "YYYY-MM-DD". When empty, today is used.
    #[serde(default)]
    pub incurred_on: String,
    #[serde(default)]
    pub plan_key: Option<String>,
    #[serde(default)]
    pub months: Option<i64>,
}

#[derive(Deserialize)]
pub struct DebtPaymentInput {
    pub debt_id: i64,
    pub amount: i64,
    pub paid_on: String,
}

fn err<E: ToString>(e: E) -> String {
    e.to_string()
}

fn local_today(conn: &Connection) -> Result<String, String> {
    conn.query_row("SELECT date('now', 'localtime')", [], |r| r.get(0))
        .map_err(err)
}

fn member_name(conn: &Connection, member_id: i64) -> Result<Option<String>, String> {
    conn.query_row(
        "SELECT TRIM(COALESCE(first_name, '') || ' ' || COALESCE(last_name, '')) FROM members WHERE id = ?1",
        params![member_id],
        |r| r.get(0),
    )
    .optional()
    .map_err(err)
}

/// What a member still owes in total (open, non-voided debts).
pub fn member_debt_total(conn: &Connection, member_id: i64) -> rusqlite::Result<i64> {
    conn.query_row(
        "SELECT COALESCE(SUM(d.amount - COALESCE(
                    (SELECT SUM(p.amount) FROM debt_payments p
                     WHERE p.debt_id = d.id AND p.voided_at IS NULL), 0)), 0)
         FROM debts d
         WHERE d.member_id = ?1 AND d.voided_at IS NULL",
        params![member_id],
        |r| r.get(0),
    )
}

/// Records a new debt. When a plan is chosen the amount is the plan's monthly price times the
/// months, stored with the debt so later price changes don't alter it.
pub fn add_debt_inner(
    conn: &Connection,
    input: &DebtInput,
    user_id: i64,
    today: &str,
) -> Result<i64, String> {
    let title = input.title.trim().to_string();
    if title.is_empty() || title.chars().count() > 100 {
        return Err("err_debt_title".into());
    }

    let incurred_on = match input.incurred_on.trim() {
        "" => today.to_string(),
        d => {
            if jalali::parse_iso(d).is_none() {
                return Err("err_expense_date".into());
            }
            if d > today {
                return Err("err_date_future".into());
            }
            d.to_string()
        }
    };

    let exists: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM members WHERE id = ?1",
            params![input.member_id],
            |r| r.get(0),
        )
        .map_err(err)?;
    if exists == 0 {
        return Err("err_member_not_found".into());
    }

    let plan_key = input
        .plan_key
        .as_deref()
        .map(str::trim)
        .filter(|k| !k.is_empty());
    let (amount, months) = match plan_key {
        Some(key) => {
            let months = input.months.unwrap_or(0);
            if !(1..=24).contains(&months) {
                return Err("err_months".into());
            }
            let price: Option<i64> = conn
                .query_row(
                    "SELECT price_toman FROM plans WHERE key = ?1",
                    params![key],
                    |r| r.get(0),
                )
                .optional()
                .map_err(err)?;
            let price = price.ok_or_else(|| "err_plan_not_found".to_string())?;
            if price <= 0 {
                return Err("err_plan_price_not_set".into());
            }
            let amount = price * months;
            if amount > MAX_AMOUNT {
                return Err("err_amount".into());
            }
            (amount, Some(months))
        }
        None => {
            if !(1..=MAX_AMOUNT).contains(&input.amount) {
                return Err("err_amount".into());
            }
            (input.amount, None)
        }
    };

    conn.execute(
        "INSERT INTO debts (member_id, title, amount, incurred_on, plan_key, months, created_at, created_by)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, datetime('now', 'localtime'), ?7)",
        params![input.member_id, title, amount, incurred_on, plan_key, months, user_id],
    )
    .map_err(err)?;
    Ok(conn.last_insert_rowid())
}

/// Records a payment against a debt and returns what is still owed afterwards.
/// The payment cannot be more than the remaining amount and its date cannot be in the future.
pub fn record_payment_inner(
    conn: &Connection,
    input: &DebtPaymentInput,
    user_id: i64,
    today: &str,
) -> Result<i64, String> {
    if !(1..=MAX_AMOUNT).contains(&input.amount) {
        return Err("err_amount".into());
    }
    if jalali::parse_iso(&input.paid_on).is_none() {
        return Err("err_expense_date".into());
    }
    if input.paid_on.as_str() > today {
        return Err("err_date_future".into());
    }

    let debt: Option<(i64, i64, Option<String>)> = conn
        .query_row(
            "SELECT member_id, amount, voided_at FROM debts WHERE id = ?1",
            params![input.debt_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()
        .map_err(err)?;
    let (member_id, total, voided_at) = debt.ok_or_else(|| "err_debt_not_found".to_string())?;
    if voided_at.is_some() {
        return Err("err_debt_voided".into());
    }

    let paid: i64 = conn
        .query_row(
            "SELECT COALESCE(SUM(amount), 0) FROM debt_payments WHERE debt_id = ?1 AND voided_at IS NULL",
            params![input.debt_id],
            |r| r.get(0),
        )
        .map_err(err)?;
    let remaining = (total - paid).max(0);
    if remaining == 0 {
        return Err("err_debt_settled".into());
    }
    if input.amount > remaining {
        return Err("err_debt_overpay".into());
    }

    conn.execute(
        "INSERT INTO debt_payments (debt_id, member_id, paid_on, amount, created_at, created_by)
         VALUES (?1, ?2, ?3, ?4, datetime('now', 'localtime'), ?5)",
        params![input.debt_id, member_id, input.paid_on, input.amount, user_id],
    )
    .map_err(err)?;
    Ok(remaining - input.amount)
}

fn payment_rows(
    conn: &Connection,
    sql: &str,
    bind: &[&dyn rusqlite::ToSql],
) -> Result<Vec<DebtPaymentRow>, String> {
    let mut stmt = conn.prepare(sql).map_err(err)?;
    let rows = stmt
        .query_map(bind, |r| {
            Ok(DebtPaymentRow {
                id: r.get(0)?,
                debt_id: r.get(1)?,
                member_id: r.get(2)?,
                member_name: r.get(3)?,
                paid_on: r.get(4)?,
                amount: r.get(5)?,
                created_by: r.get(6)?,
                voided: r.get::<_, Option<String>>(7)?.is_some(),
            })
        })
        .map_err(err)?;
    let out: rusqlite::Result<Vec<DebtPaymentRow>> = rows.collect();
    out.map_err(err)
}

fn debt_rows(conn: &Connection, member_id: Option<i64>) -> Result<Vec<DebtRow>, String> {
    // (id, member_id, member_name, title, amount, incurred_on, plan_key, months, created_by, voided)
    type Raw = (i64, i64, String, String, i64, String, Option<String>, Option<i64>, Option<String>, bool);
    let mut stmt = conn
        .prepare(
            "SELECT d.id, d.member_id, TRIM(COALESCE(m.first_name, '') || ' ' || COALESCE(m.last_name, '')),
                    d.title, d.amount, d.incurred_on, d.plan_key, d.months, u.username, d.voided_at
             FROM debts d
             JOIN members m ON m.id = d.member_id
             LEFT JOIN users u ON u.id = d.created_by
             WHERE (?1 IS NULL OR d.member_id = ?1)
             ORDER BY d.id DESC",
        )
        .map_err(err)?;
    let mapped = stmt
        .query_map(params![member_id], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, i64>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, i64>(4)?,
                r.get::<_, String>(5)?,
                r.get::<_, Option<String>>(6)?,
                r.get::<_, Option<i64>>(7)?,
                r.get::<_, Option<String>>(8)?,
                r.get::<_, Option<String>>(9)?.is_some(),
            ))
        })
        .map_err(err)?;
    let mut raw: Vec<Raw> = Vec::new();
    for row in mapped {
        raw.push(row.map_err(err)?);
    }

    let payments = payment_rows(
        conn,
        "SELECT p.id, p.debt_id, p.member_id, TRIM(COALESCE(m.first_name, '') || ' ' || COALESCE(m.last_name, '')),
                p.paid_on, p.amount, u.username, p.voided_at
         FROM debt_payments p
         JOIN members m ON m.id = p.member_id
         LEFT JOIN users u ON u.id = p.created_by
         WHERE (?1 IS NULL OR p.member_id = ?1)
         ORDER BY p.paid_on DESC, p.id DESC",
        &[&member_id],
    )?;
    let mut by_debt: HashMap<i64, Vec<DebtPaymentRow>> = HashMap::new();
    for p in payments {
        by_debt.entry(p.debt_id).or_default().push(p);
    }

    let mut out = Vec::with_capacity(raw.len());
    for (id, mid, name, title, amount, incurred_on, plan_key, months, created_by, voided) in raw {
        let list = by_debt.remove(&id).unwrap_or_default();
        let paid: i64 = list.iter().filter(|p| !p.voided).map(|p| p.amount).sum();
        let remaining = if voided { 0 } else { (amount - paid).max(0) };
        let settled = !voided && remaining == 0;
        out.push(DebtRow {
            id,
            member_id: mid,
            member_name: name,
            title,
            amount,
            paid,
            remaining,
            incurred_on,
            plan_key,
            months,
            created_by,
            voided,
            settled,
            payments: list,
        });
    }
    Ok(out)
}

fn list_member_debts_inner(conn: &Connection, member_id: i64) -> Result<Vec<DebtRow>, String> {
    if member_name(conn, member_id)?.is_none() {
        return Err("err_member_not_found".into());
    }
    let mut rows = debt_rows(conn, Some(member_id))?;
    // Open debts first (newest first), then settled ones, then voided ones.
    rows.sort_by(|a, b| {
        let rank = |d: &DebtRow| if d.voided { 2 } else if d.settled { 1 } else { 0 };
        rank(a).cmp(&rank(b)).then(b.id.cmp(&a.id))
    });
    Ok(rows)
}

fn void_debt_inner(conn: &Connection, id: i64, user_id: i64) -> Result<(), String> {
    let voided_at: Option<Option<String>> = conn
        .query_row("SELECT voided_at FROM debts WHERE id = ?1", params![id], |r| r.get(0))
        .optional()
        .map_err(err)?;
    match voided_at {
        None => return Err("err_debt_not_found".into()),
        Some(Some(_)) => return Err("err_debt_already_voided".into()),
        Some(None) => {}
    }
    let active_payments: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM debt_payments WHERE debt_id = ?1 AND voided_at IS NULL",
            params![id],
            |r| r.get(0),
        )
        .map_err(err)?;
    if active_payments > 0 {
        return Err("err_debt_has_payments".into());
    }
    conn.execute(
        "UPDATE debts SET voided_at = datetime('now', 'localtime'), voided_by = ?1 WHERE id = ?2",
        params![user_id, id],
    )
    .map_err(err)?;
    Ok(())
}

fn void_payment_inner(conn: &Connection, id: i64, user_id: i64) -> Result<(), String> {
    let voided_at: Option<Option<String>> = conn
        .query_row(
            "SELECT voided_at FROM debt_payments WHERE id = ?1",
            params![id],
            |r| r.get(0),
        )
        .optional()
        .map_err(err)?;
    match voided_at {
        None => return Err("err_payment_not_found".into()),
        Some(Some(_)) => return Err("err_payment_already_voided".into()),
        Some(None) => {}
    }
    conn.execute(
        "UPDATE debt_payments SET voided_at = datetime('now', 'localtime'), voided_by = ?1 WHERE id = ?2",
        params![user_id, id],
    )
    .map_err(err)?;
    Ok(())
}

fn overview_inner(conn: &Connection, from: &str, to: &str) -> Result<DebtsOverview, String> {
    let mut debts = debt_rows(conn, None)?;
    debts.retain(|d| !d.voided);
    // Open debts first (newest first), then the settled ones.
    debts.sort_by(|a, b| a.settled.cmp(&b.settled).then(b.id.cmp(&a.id)));

    let mut outstanding_total = 0i64;
    let mut outstanding_count = 0i64;
    let mut debtors: HashSet<i64> = HashSet::new();
    for d in &debts {
        if d.remaining > 0 {
            outstanding_total += d.remaining;
            outstanding_count += 1;
            debtors.insert(d.member_id);
        }
    }

    let collected = payment_rows(
        conn,
        "SELECT p.id, p.debt_id, p.member_id, TRIM(COALESCE(m.first_name, '') || ' ' || COALESCE(m.last_name, '')),
                p.paid_on, p.amount, u.username, p.voided_at
         FROM debt_payments p
         JOIN debts d ON d.id = p.debt_id
         JOIN members m ON m.id = p.member_id
         LEFT JOIN users u ON u.id = p.created_by
         WHERE p.voided_at IS NULL AND d.voided_at IS NULL AND p.paid_on BETWEEN ?1 AND ?2
         ORDER BY p.paid_on DESC, p.id DESC",
        &[&from, &to],
    )?;
    let collected_total: i64 = collected.iter().map(|p| p.amount).sum();

    Ok(DebtsOverview {
        outstanding_total,
        outstanding_count,
        debtor_count: debtors.len() as i64,
        debts,
        collected_total,
        collected_count: collected.len() as i64,
        collected,
    })
}

#[tauri::command]
pub fn list_member_debts(member_id: i64, state: State<AppState>) -> Result<Vec<DebtRow>, String> {
    require_user(&state)?;
    let conn = state.db.lock().map_err(err)?;
    list_member_debts_inner(&conn, member_id)
}

#[tauri::command]
pub fn add_debt(input: DebtInput, state: State<AppState>) -> Result<i64, String> {
    let user = require_user(&state)?;
    let conn = state.db.lock().map_err(err)?;
    let today = local_today(&conn)?;
    let id = add_debt_inner(&conn, &input, user.id, &today)?;
    let name = member_name(&conn, input.member_id)?.unwrap_or_default();
    crate::audit::log(
        &conn,
        user.id,
        "debt_added",
        &format!("{} · {} · {}", name, input.title.trim(), input.amount),
    );
    Ok(id)
}

#[tauri::command]
pub fn record_debt_payment(input: DebtPaymentInput, state: State<AppState>) -> Result<i64, String> {
    let user = require_user(&state)?;
    let conn = state.db.lock().map_err(err)?;
    let today = local_today(&conn)?;
    let remaining = record_payment_inner(&conn, &input, user.id, &today)?;
    let info: Option<(String, String)> = conn
        .query_row(
            "SELECT TRIM(COALESCE(m.first_name, '') || ' ' || COALESCE(m.last_name, '')), d.title
             FROM debts d JOIN members m ON m.id = d.member_id WHERE d.id = ?1",
            params![input.debt_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(err)?;
    if let Some((name, title)) = info {
        crate::audit::log(
            &conn,
            user.id,
            "debt_payment_recorded",
            &format!("{name} · {title} · {}", input.amount),
        );
    }
    Ok(remaining)
}

#[tauri::command]
pub fn void_debt(id: i64, state: State<AppState>) -> Result<(), String> {
    let user = require_manager(&state)?;
    let conn = state.db.lock().map_err(err)?;
    let info: Option<(String, String, i64)> = conn
        .query_row(
            "SELECT TRIM(COALESCE(m.first_name, '') || ' ' || COALESCE(m.last_name, '')), d.title, d.amount
             FROM debts d JOIN members m ON m.id = d.member_id WHERE d.id = ?1",
            params![id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()
        .map_err(err)?;
    void_debt_inner(&conn, id, user.id)?;
    if let Some((name, title, amount)) = info {
        crate::audit::log(&conn, user.id, "debt_voided", &format!("{name} · {title} · {amount}"));
    }
    Ok(())
}

#[tauri::command]
pub fn void_debt_payment(id: i64, state: State<AppState>) -> Result<(), String> {
    let user = require_manager(&state)?;
    let conn = state.db.lock().map_err(err)?;
    let info: Option<(String, String, i64)> = conn
        .query_row(
            "SELECT TRIM(COALESCE(m.first_name, '') || ' ' || COALESCE(m.last_name, '')), d.title, p.amount
             FROM debt_payments p JOIN debts d ON d.id = p.debt_id
             JOIN members m ON m.id = p.member_id WHERE p.id = ?1",
            params![id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()
        .map_err(err)?;
    void_payment_inner(&conn, id, user.id)?;
    if let Some((name, title, amount)) = info {
        crate::audit::log(
            &conn,
            user.id,
            "debt_payment_voided",
            &format!("{name} · {title} · {amount}"),
        );
    }
    Ok(())
}

#[tauri::command]
pub fn debts_overview(from: String, to: String, state: State<AppState>) -> Result<DebtsOverview, String> {
    require_manager(&state)?;
    if jalali::parse_iso(&from).is_none() || jalali::parse_iso(&to).is_none() || from > to {
        return Err("err_expense_date".into());
    }
    let conn = state.db.lock().map_err(err)?;
    overview_inner(&conn, &from, &to)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    fn setup() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        db::init(&c).unwrap();
        c.execute_batch(
            "INSERT INTO members (id, first_name, last_name) VALUES (1, 'Ali', 'Rezaei'), (2, 'Sara', 'Ahmadi');
             INSERT INTO users (id, username, password_hash, role) VALUES (1, 'boss', 'x', 'owner');
             UPDATE plans SET price_toman = 2000000 WHERE key = 'public';
             UPDATE plans SET price_toman = 5000000 WHERE key = 'vip';",
        )
        .unwrap();
        c
    }

    fn debt(member_id: i64, amount: i64) -> DebtInput {
        DebtInput {
            member_id,
            title: "Unpaid subscription".into(),
            amount,
            incurred_on: "2026-05-01".into(),
            plan_key: None,
            months: None,
        }
    }

    fn pay(debt_id: i64, amount: i64, paid_on: &str) -> DebtPaymentInput {
        DebtPaymentInput {
            debt_id,
            amount,
            paid_on: paid_on.into(),
        }
    }

    #[test]
    fn a_debt_is_recorded_for_the_member_and_counted_in_their_total() {
        let c = setup();
        let id = add_debt_inner(&c, &debt(1, 4_000_000), 1, "2026-06-01").unwrap();
        let rows = list_member_debts_inner(&c, 1).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].id, id);
        assert_eq!(rows[0].member_name, "Ali Rezaei");
        assert_eq!((rows[0].amount, rows[0].paid, rows[0].remaining), (4_000_000, 0, 4_000_000));
        assert!(!rows[0].settled && !rows[0].voided);
        assert_eq!(member_debt_total(&c, 1).unwrap(), 4_000_000);
        assert_eq!(member_debt_total(&c, 2).unwrap(), 0);
    }

    #[test]
    fn a_debt_can_be_priced_from_a_plan_and_months() {
        let c = setup();
        let input = DebtInput {
            member_id: 1,
            title: "2 months public".into(),
            amount: 1,
            incurred_on: "2026-05-01".into(),
            plan_key: Some("public".into()),
            months: Some(2),
        };
        let id = add_debt_inner(&c, &input, 1, "2026-06-01").unwrap();
        let row = &list_member_debts_inner(&c, 1).unwrap()[0];
        assert_eq!(row.id, id);
        assert_eq!(row.amount, 4_000_000);
        assert_eq!((row.plan_key.as_deref(), row.months), (Some("public"), Some(2)));

        let mut bad = input.clone();
        bad.plan_key = Some("nope".into());
        assert_eq!(add_debt_inner(&c, &bad, 1, "2026-06-01").unwrap_err(), "err_plan_not_found");
        let mut unpriced = input.clone();
        unpriced.plan_key = Some("half_vip".into());
        assert_eq!(add_debt_inner(&c, &unpriced, 1, "2026-06-01").unwrap_err(), "err_plan_price_not_set");
        let mut no_months = input;
        no_months.months = Some(0);
        assert_eq!(add_debt_inner(&c, &no_months, 1, "2026-06-01").unwrap_err(), "err_months");
    }

    #[test]
    fn invalid_debts_are_rejected() {
        let c = setup();
        let mut bad = debt(1, 1000);
        bad.title = "   ".into();
        assert_eq!(add_debt_inner(&c, &bad, 1, "2026-06-01").unwrap_err(), "err_debt_title");
        bad.title = "a".repeat(101);
        assert_eq!(add_debt_inner(&c, &bad, 1, "2026-06-01").unwrap_err(), "err_debt_title");
        assert_eq!(add_debt_inner(&c, &debt(1, 0), 1, "2026-06-01").unwrap_err(), "err_amount");
        assert_eq!(add_debt_inner(&c, &debt(1, -5), 1, "2026-06-01").unwrap_err(), "err_amount");
        assert_eq!(add_debt_inner(&c, &debt(99, 1000), 1, "2026-06-01").unwrap_err(), "err_member_not_found");
        let mut future = debt(1, 1000);
        future.incurred_on = "2026-06-02".into();
        assert_eq!(add_debt_inner(&c, &future, 1, "2026-06-01").unwrap_err(), "err_date_future");
        let mut bad_date = debt(1, 1000);
        bad_date.incurred_on = "2026-02-30".into();
        assert_eq!(add_debt_inner(&c, &bad_date, 1, "2026-06-01").unwrap_err(), "err_expense_date");
        // Empty date means today.
        let mut today = debt(1, 1000);
        today.incurred_on = "".into();
        add_debt_inner(&c, &today, 1, "2026-06-01").unwrap();
        assert_eq!(list_member_debts_inner(&c, 1).unwrap()[0].incurred_on, "2026-06-01");
    }

    #[test]
    fn payments_reduce_the_debt_until_it_is_settled() {
        let c = setup();
        let id = add_debt_inner(&c, &debt(1, 3_000_000), 1, "2026-06-01").unwrap();
        // Partial payment, entered later with an earlier payment date.
        let left = record_payment_inner(&c, &pay(id, 1_000_000, "2026-05-20"), 1, "2026-06-10").unwrap();
        assert_eq!(left, 2_000_000);
        let row = &list_member_debts_inner(&c, 1).unwrap()[0];
        assert_eq!((row.paid, row.remaining), (1_000_000, 2_000_000));
        assert!(!row.settled);
        assert_eq!(row.payments.len(), 1);
        assert_eq!(row.payments[0].paid_on, "2026-05-20");
        assert_eq!(member_debt_total(&c, 1).unwrap(), 2_000_000);

        // Overpaying and paying again after settlement are refused.
        assert_eq!(
            record_payment_inner(&c, &pay(id, 2_500_000, "2026-06-10"), 1, "2026-06-10").unwrap_err(),
            "err_debt_overpay"
        );
        let left = record_payment_inner(&c, &pay(id, 2_000_000, "2026-06-10"), 1, "2026-06-10").unwrap();
        assert_eq!(left, 0);
        let row = &list_member_debts_inner(&c, 1).unwrap()[0];
        assert!(row.settled);
        assert_eq!((row.paid, row.remaining), (3_000_000, 0));
        assert_eq!(member_debt_total(&c, 1).unwrap(), 0);
        assert_eq!(
            record_payment_inner(&c, &pay(id, 1, "2026-06-10"), 1, "2026-06-10").unwrap_err(),
            "err_debt_settled"
        );
    }

    #[test]
    fn payment_validation() {
        let c = setup();
        let id = add_debt_inner(&c, &debt(1, 1_000_000), 1, "2026-06-01").unwrap();
        assert_eq!(record_payment_inner(&c, &pay(id, 0, "2026-06-01"), 1, "2026-06-10").unwrap_err(), "err_amount");
        assert_eq!(
            record_payment_inner(&c, &pay(99, 100, "2026-06-01"), 1, "2026-06-10").unwrap_err(),
            "err_debt_not_found"
        );
        assert_eq!(
            record_payment_inner(&c, &pay(id, 100, "2026-06-11"), 1, "2026-06-10").unwrap_err(),
            "err_date_future"
        );
        assert_eq!(
            record_payment_inner(&c, &pay(id, 100, "2026-13-01"), 1, "2026-06-10").unwrap_err(),
            "err_expense_date"
        );
    }

    #[test]
    fn voiding_payments_and_debts_keeps_the_books_consistent() {
        let c = setup();
        let id = add_debt_inner(&c, &debt(1, 2_000_000), 1, "2026-06-01").unwrap();
        record_payment_inner(&c, &pay(id, 500_000, "2026-06-02"), 1, "2026-06-10").unwrap();
        let pid = list_member_debts_inner(&c, 1).unwrap()[0].payments[0].id;

        // A debt with a live payment cannot be voided.
        assert_eq!(void_debt_inner(&c, id, 1).unwrap_err(), "err_debt_has_payments");
        assert_eq!(void_debt_inner(&c, 99, 1).unwrap_err(), "err_debt_not_found");

        // Voiding the payment makes the money owed again and reverses the income.
        void_payment_inner(&c, pid, 1).unwrap();
        assert_eq!(void_payment_inner(&c, pid, 1).unwrap_err(), "err_payment_already_voided");
        assert_eq!(void_payment_inner(&c, 99, 1).unwrap_err(), "err_payment_not_found");
        let row = &list_member_debts_inner(&c, 1).unwrap()[0];
        assert_eq!((row.paid, row.remaining), (0, 2_000_000));
        assert!(row.payments[0].voided);
        let rep = crate::finance::build_report(&c, "2026-06-01", "2026-06-30").unwrap();
        assert_eq!(rep.debt_collected_total, 0);

        // Now the debt itself can be voided and is no longer owed.
        void_debt_inner(&c, id, 1).unwrap();
        assert_eq!(void_debt_inner(&c, id, 1).unwrap_err(), "err_debt_already_voided");
        assert_eq!(member_debt_total(&c, 1).unwrap(), 0);
        let rows = list_member_debts_inner(&c, 1).unwrap();
        assert!(rows[0].voided && rows[0].remaining == 0);
        // A voided debt cannot receive payments.
        assert_eq!(
            record_payment_inner(&c, &pay(id, 100, "2026-06-02"), 1, "2026-06-10").unwrap_err(),
            "err_debt_voided"
        );
    }

    #[test]
    fn overview_totals_debtors_and_monthly_collections() {
        let c = setup();
        let a = add_debt_inner(&c, &debt(1, 2_000_000), 1, "2026-06-01").unwrap();
        let b = add_debt_inner(&c, &debt(1, 1_000_000), 1, "2026-06-01").unwrap();
        let s = add_debt_inner(&c, &debt(2, 3_000_000), 1, "2026-06-01").unwrap();
        record_payment_inner(&c, &pay(a, 500_000, "2026-06-05"), 1, "2026-06-10").unwrap();
        record_payment_inner(&c, &pay(s, 3_000_000, "2026-06-06"), 1, "2026-06-10").unwrap();
        record_payment_inner(&c, &pay(b, 1_000_000, "2026-07-02"), 1, "2026-07-02").unwrap();

        let o = overview_inner(&c, "2026-06-01", "2026-06-30").unwrap();
        assert_eq!(o.outstanding_total, 1_500_000);
        assert_eq!(o.outstanding_count, 1);
        assert_eq!(o.debtor_count, 1);
        assert_eq!((o.collected_total, o.collected_count), (3_500_000, 2));
        assert_eq!(o.collected[0].paid_on, "2026-06-06");
        assert_eq!(o.collected[1].member_name, "Ali Rezaei");
        // Open debts come before settled ones.
        assert_eq!(o.debts.len(), 3);
        assert_eq!(o.debts[0].id, a);
        assert!(!o.debts[0].settled && o.debts[1].settled && o.debts[2].settled);

        let july = overview_inner(&c, "2026-07-01", "2026-07-31").unwrap();
        assert_eq!((july.collected_total, july.collected_count), (1_000_000, 1));
        assert_eq!(july.outstanding_total, 1_500_000);
    }

    #[test]
    fn debt_payments_count_as_income_on_the_payment_date() {
        let c = setup();
        let id = add_debt_inner(&c, &debt(1, 2_000_000), 1, "2026-06-01").unwrap();
        record_payment_inner(&c, &pay(id, 2_000_000, "2026-05-30"), 1, "2026-06-14").unwrap();
        let may = crate::finance::build_report(&c, "2026-05-01", "2026-05-31").unwrap();
        assert_eq!((may.debt_collected_total, may.debt_collected_count), (2_000_000, 1));
        assert_eq!(may.income_total, 2_000_000);
        assert_eq!(may.net, 2_000_000);
        let june = crate::finance::build_report(&c, "2026-06-01", "2026-06-30").unwrap();
        assert_eq!(june.debt_collected_total, 0);
        assert_eq!(june.income_total, 0);
    }
}
