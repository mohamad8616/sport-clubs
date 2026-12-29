//! Income that is not a subscription: private classes, tips and other one-time payments.
//! Services have prices that the manager sets. Each recorded payment keeps its own amount,
//! so changing a price later never changes past income.

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::access::{require_manager, require_user};
use crate::finance::valid_date;
use crate::AppState;

#[derive(Serialize)]
pub struct Service {
    pub id: i64,
    pub name: String,
    pub price_toman: i64,
    pub active: bool,
}

#[derive(Deserialize)]
pub struct ServiceInput {
    pub name: String,
    pub price_toman: i64,
}

#[derive(Serialize)]
pub struct IncomeRow {
    pub id: i64,
    pub income_on: String,
    pub title: String,
    pub member: Option<String>,
    pub quantity: i64,
    pub amount: i64,
}

#[derive(Deserialize)]
pub struct IncomeInput {
    pub income_on: String,
    /// When set, the price comes from the service. Otherwise `title` and `amount` are used (tips etc.).
    pub service_id: Option<i64>,
    pub title: String,
    pub member_id: Option<i64>,
    pub quantity: i64,
    pub amount: i64,
}

#[derive(Serialize)]
pub struct ServiceIncome {
    pub title: String,
    pub amount: i64,
    pub count: i64,
}

const MAX_AMOUNT: i64 = 1_000_000_000_000;
const MAX_QUANTITY: i64 = 100;

fn err<E: ToString>(e: E) -> String {
    e.to_string()
}

/// Checks a service. A price of 0 is allowed while it is being set up; it blocks sales until changed.
pub fn clean_service(input: &ServiceInput) -> Result<(String, i64), String> {
    let name = input.name.trim().to_string();
    if name.is_empty() || name.chars().count() > 60 {
        return Err("err_service_name".into());
    }
    if !(0..=MAX_AMOUNT).contains(&input.price_toman) {
        return Err("err_service_price".into());
    }
    Ok((name, input.price_toman))
}

/// Works out the title and total amount of a new income entry.
pub fn price_income(conn: &Connection, input: &IncomeInput) -> Result<(String, i64), String> {
    if !valid_date(&input.income_on) {
        return Err("err_expense_date".into());
    }
    if !(1..=MAX_QUANTITY).contains(&input.quantity) {
        return Err("err_income_quantity".into());
    }
    if let Some(mid) = input.member_id {
        let found: i64 = conn
            .query_row("SELECT COUNT(*) FROM members WHERE id = ?1", params![mid], |r| r.get(0))
            .map_err(err)?;
        if found == 0 {
            return Err("err_member_not_found".into());
        }
    }

    match input.service_id {
        Some(sid) => {
            let row: Option<(String, i64, i64)> = conn
                .query_row(
                    "SELECT name, price_toman, active FROM services WHERE id = ?1",
                    params![sid],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )
                .optional()
                .map_err(err)?;
            let (name, price, active) = row.ok_or_else(|| "err_service_not_found".to_string())?;
            if active != 1 {
                return Err("err_service_not_found".into());
            }
            if price <= 0 {
                return Err("err_service_price_not_set".into());
            }
            let amount = price * input.quantity;
            if amount > MAX_AMOUNT {
                return Err("err_income_amount".into());
            }
            Ok((name, amount))
        }
        None => {
            let title = input.title.trim().to_string();
            if title.is_empty() || title.chars().count() > 100 {
                return Err("err_income_title".into());
            }
            if !(1..=MAX_AMOUNT).contains(&input.amount) {
                return Err("err_income_amount".into());
            }
            Ok((title, input.amount))
        }
    }
}

pub fn add_income_inner(conn: &Connection, input: &IncomeInput, user_id: i64) -> Result<i64, String> {
    let (title, amount) = price_income(conn, input)?;
    conn.execute(
        "INSERT INTO income (income_on, title, service_id, member_id, quantity, amount, created_by)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![
            input.income_on,
            title,
            input.service_id,
            input.member_id,
            input.quantity,
            amount,
            user_id
        ],
    )
    .map_err(err)?;
    Ok(conn.last_insert_rowid())
}

/// Other income in a date range: rows grouped by title, and the total.
pub fn summary(conn: &Connection, from: &str, to: &str) -> Result<(Vec<ServiceIncome>, i64), String> {
    let mut stmt = conn
        .prepare(
            "SELECT title, SUM(amount), COUNT(*) FROM income
             WHERE income_on BETWEEN ?1 AND ?2
             GROUP BY title ORDER BY SUM(amount) DESC",
        )
        .map_err(err)?;
    let rows = stmt
        .query_map(params![from, to], |r| {
            Ok(ServiceIncome {
                title: r.get(0)?,
                amount: r.get(1)?,
                count: r.get(2)?,
            })
        })
        .map_err(err)?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row.map_err(err)?);
    }
    let total: i64 = out.iter().map(|s| s.amount).sum();
    Ok((out, total))
}

#[tauri::command]
pub fn list_services(state: State<AppState>) -> Result<Vec<Service>, String> {
    require_user(&state)?;
    let conn = state.db.lock().map_err(err)?;
    let mut stmt = conn
        .prepare("SELECT id, name, price_toman, active FROM services ORDER BY active DESC, name")
        .map_err(err)?;
    let rows = stmt
        .query_map([], |r| {
            Ok(Service {
                id: r.get(0)?,
                name: r.get(1)?,
                price_toman: r.get(2)?,
                active: r.get::<_, i64>(3)? == 1,
            })
        })
        .map_err(err)?;
    let out: rusqlite::Result<Vec<Service>> = rows.collect();
    out.map_err(err)
}

#[tauri::command]
pub fn add_service(input: ServiceInput, state: State<AppState>) -> Result<i64, String> {
    require_manager(&state)?;
    let (name, price) = clean_service(&input)?;
    let conn = state.db.lock().map_err(err)?;
    conn.execute(
        "INSERT INTO services (name, price_toman, active) VALUES (?1, ?2, 1)",
        params![name, price],
    )
    .map_err(err)?;
    Ok(conn.last_insert_rowid())
}

#[tauri::command]
pub fn update_service_price(id: i64, price: i64, state: State<AppState>) -> Result<(), String> {
    require_manager(&state)?;
    if !(0..=MAX_AMOUNT).contains(&price) {
        return Err("err_service_price".into());
    }
    let conn = state.db.lock().map_err(err)?;
    let changed = conn
        .execute("UPDATE services SET price_toman = ?1 WHERE id = ?2", params![price, id])
        .map_err(err)?;
    if changed == 0 {
        return Err("err_service_not_found".into());
    }
    Ok(())
}

#[tauri::command]
pub fn set_service_active(id: i64, active: bool, state: State<AppState>) -> Result<(), String> {
    require_manager(&state)?;
    let conn = state.db.lock().map_err(err)?;
    let changed = conn
        .execute(
            "UPDATE services SET active = ?1 WHERE id = ?2",
            params![if active { 1 } else { 0 }, id],
        )
        .map_err(err)?;
    if changed == 0 {
        return Err("err_service_not_found".into());
    }
    Ok(())
}

#[tauri::command]
pub fn list_income(from: String, to: String, state: State<AppState>) -> Result<Vec<IncomeRow>, String> {
    require_manager(&state)?;
    if !valid_date(&from) || !valid_date(&to) || from > to {
        return Err("err_expense_date".into());
    }
    let conn = state.db.lock().map_err(err)?;
    let mut stmt = conn
        .prepare(
            "SELECT i.id, i.income_on, i.title,
                    TRIM(COALESCE(m.first_name, '') || ' ' || COALESCE(m.last_name, '')),
                    i.quantity, i.amount
             FROM income i
             LEFT JOIN members m ON m.id = i.member_id
             WHERE i.income_on BETWEEN ?1 AND ?2
             ORDER BY i.income_on DESC, i.id DESC",
        )
        .map_err(err)?;
    let rows = stmt
        .query_map(params![from, to], |r| {
            let member: String = r.get(3)?;
            Ok(IncomeRow {
                id: r.get(0)?,
                income_on: r.get(1)?,
                title: r.get(2)?,
                member: if member.is_empty() { None } else { Some(member) },
                quantity: r.get(4)?,
                amount: r.get(5)?,
            })
        })
        .map_err(err)?;
    let out: rusqlite::Result<Vec<IncomeRow>> = rows.collect();
    out.map_err(err)
}

#[tauri::command]
pub fn add_income(input: IncomeInput, state: State<AppState>) -> Result<i64, String> {
    let user = require_user(&state)?;
    let conn = state.db.lock().map_err(err)?;
    let id = add_income_inner(&conn, &input, user.id)?;
    let (title, amount): (String, i64) = conn
        .query_row(
            "SELECT title, amount FROM income WHERE id = ?1",
            params![id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .unwrap_or_default();
    crate::audit::log(&conn, user.id, "income_added", &format!("{title} · {amount}"));
    Ok(id)
}

#[tauri::command]
pub fn delete_income(id: i64, state: State<AppState>) -> Result<(), String> {
    let user = require_manager(&state)?;
    let conn = state.db.lock().map_err(err)?;
    let old: Option<(String, i64)> = conn
        .query_row(
            "SELECT title, amount FROM income WHERE id = ?1",
            params![id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(err)?;
    let changed = conn
        .execute("DELETE FROM income WHERE id = ?1", params![id])
        .map_err(err)?;
    if changed == 0 {
        return Err("err_generic".into());
    }
    if let Some((title, amount)) = old {
        crate::audit::log(&conn, user.id, "income_deleted", &format!("{title} · {amount}"));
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
            "INSERT INTO members (id, first_name, last_name) VALUES (1, 'Ali', 'R');
             INSERT INTO services (id, name, price_toman, active) VALUES
                (1, 'Private class 1h', 400000, 1),
                (2, 'Old service', 300000, 0),
                (3, 'Not priced yet', 0, 1);",
        )
        .unwrap();
        c
    }

    fn service_sale(service_id: i64, quantity: i64) -> IncomeInput {
        IncomeInput {
            income_on: "2026-03-10".into(),
            service_id: Some(service_id),
            title: "ignored".into(),
            member_id: Some(1),
            quantity,
            amount: 1,
        }
    }

    fn custom(title: &str, amount: i64) -> IncomeInput {
        IncomeInput {
            income_on: "2026-03-10".into(),
            service_id: None,
            title: title.into(),
            member_id: None,
            quantity: 1,
            amount,
        }
    }

    #[test]
    fn a_service_is_priced_by_the_manager_price_times_quantity() {
        let c = setup();
        let (title, amount) = price_income(&c, &service_sale(1, 2)).unwrap();
        assert_eq!((title.as_str(), amount), ("Private class 1h", 800_000));
    }

    #[test]
    fn a_tip_takes_the_amount_as_entered() {
        let c = setup();
        let (title, amount) = price_income(&c, &custom("Tip", 50_000)).unwrap();
        assert_eq!((title.as_str(), amount), ("Tip", 50_000));
    }

    #[test]
    fn refuses_hidden_unpriced_and_invalid_entries() {
        let c = setup();
        assert_eq!(price_income(&c, &service_sale(2, 1)).unwrap_err(), "err_service_not_found");
        assert_eq!(price_income(&c, &service_sale(3, 1)).unwrap_err(), "err_service_price_not_set");
        assert_eq!(price_income(&c, &service_sale(9, 1)).unwrap_err(), "err_service_not_found");
        assert_eq!(price_income(&c, &service_sale(1, 0)).unwrap_err(), "err_income_quantity");
        assert_eq!(price_income(&c, &service_sale(1, 101)).unwrap_err(), "err_income_quantity");

        let mut bad_member = service_sale(1, 1);
        bad_member.member_id = Some(42);
        assert_eq!(price_income(&c, &bad_member).unwrap_err(), "err_member_not_found");

        let mut bad_date = service_sale(1, 1);
        bad_date.income_on = "2026-02-30x".into();
        assert_eq!(price_income(&c, &bad_date).unwrap_err(), "err_expense_date");

        assert_eq!(price_income(&c, &custom("   ", 100)).unwrap_err(), "err_income_title");
        assert_eq!(price_income(&c, &custom("Tip", 0)).unwrap_err(), "err_income_amount");
    }

    #[test]
    fn a_recorded_sale_keeps_its_amount_when_the_price_changes() {
        let c = setup();
        add_income_inner(&c, &service_sale(1, 1), 1).unwrap();
        c.execute("UPDATE services SET price_toman = 999 WHERE id = 1", []).unwrap();
        let stored: i64 = c.query_row("SELECT amount FROM income", [], |r| r.get(0)).unwrap();
        assert_eq!(stored, 400_000);
    }

    #[test]
    fn summary_counts_only_the_range() {
        let c = setup();
        add_income_inner(&c, &service_sale(1, 1), 1).unwrap();
        add_income_inner(&c, &custom("Tip", 50_000), 1).unwrap();
        let mut march_later = custom("Tip", 70_000);
        march_later.income_on = "2026-04-02".into();
        add_income_inner(&c, &march_later, 1).unwrap();

        let (rows, total) = summary(&c, "2026-03-01", "2026-03-31").unwrap();
        assert_eq!(total, 450_000);
        assert_eq!(rows.iter().map(|r| r.count).sum::<i64>(), 2);
    }

    #[test]
    fn other_income_is_part_of_the_monthly_report() {
        let c = setup();
        add_income_inner(&c, &custom("Tip", 1_000_000), 1).unwrap();
        let r = crate::finance::build_report(&c, "2026-03-01", "2026-03-31").unwrap();
        assert_eq!(r.other_income_total, 1_000_000);
        assert_eq!(r.income_total, 1_000_000);
        assert_eq!(r.net, 1_000_000);
    }

    #[test]
    fn service_validation() {
        assert!(clean_service(&ServiceInput { name: "  ".into(), price_toman: 5 }).is_err());
        assert!(clean_service(&ServiceInput { name: "Class".into(), price_toman: -1 }).is_err());
        assert_eq!(
            clean_service(&ServiceInput { name: " Class ".into(), price_toman: 0 }).unwrap(),
            ("Class".to_string(), 0)
        );
    }
}
