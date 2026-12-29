use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::access::{require_manager, require_user};
use crate::income;
use crate::AppState;

#[derive(Debug, Serialize)]
pub struct Plan {
    pub key: String,
    /// Empty for the built-in plans (their names come from the language files).
    pub name: String,
    pub price_toman: i64,
}

#[derive(Serialize)]
pub struct Expense {
    pub id: i64,
    pub spent_on: String,
    pub title: String,
    pub category: String,
    pub amount: i64,
}

#[derive(Deserialize)]
pub struct ExpenseInput {
    pub spent_on: String,
    pub title: String,
    pub category: String,
    pub amount: i64,
}

#[derive(Serialize)]
pub struct PlanIncome {
    pub plan_key: String,
    pub amount: i64,
    pub count: i64,
}

#[derive(Serialize)]
pub struct CategoryTotal {
    pub category: String,
    pub amount: i64,
    pub count: i64,
}

#[derive(Serialize)]
pub struct Report {
    /// Subscription income plus other income (private classes, tips, services).
    pub income_total: i64,
    pub sales_count: i64,
    pub income_by_plan: Vec<PlanIncome>,
    pub other_income_total: i64,
    pub other_income_by_service: Vec<income::ServiceIncome>,
    /// Product sales revenue (net of invoice discounts).
    pub product_sales_count: i64,
    pub product_sales_total: i64,
    /// Cost of goods sold for the products sold in the range (moving weighted average).
    pub product_cogs_total: i64,
    pub product_profit_total: i64,
    pub expense_total: i64,
    pub expense_by_category: Vec<CategoryTotal>,
    /// Debt payments received in the range (money collected from members who owed the club).
    pub debt_collected_total: i64,
    pub debt_collected_count: i64,
    /// income_total + product_profit_total - expense_total.
    pub net: i64,
}

const CATEGORIES: [&str; 5] = ["rent", "salary", "equipment", "utilities", "other"];
const MAX_AMOUNT: i64 = 1_000_000_000_000;

fn err<E: ToString>(e: E) -> String {
    e.to_string()
}

/// Checks a "YYYY-MM-DD" date string.
pub fn valid_date(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 10
        && b[4] == b'-'
        && b[7] == b'-'
        && b.iter().enumerate().all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit())
}

fn check_range(from: &str, to: &str) -> Result<(), String> {
    if valid_date(from) && valid_date(to) && from <= to {
        Ok(())
    } else {
        Err("err_expense_date".into())
    }
}

#[tauri::command]
pub fn list_plans(state: State<AppState>) -> Result<Vec<Plan>, String> {
    require_user(&state)?;
    let conn = state.db.lock().map_err(err)?;
    let mut stmt = conn
        .prepare(
            "SELECT key, price_toman, name FROM plans
             ORDER BY CASE key WHEN 'public' THEN 0 WHEN 'half_vip' THEN 1 WHEN 'vip' THEN 2 ELSE 3 END, rowid",
        )
        .map_err(err)?;
    let rows = stmt
        .query_map([], |r| {
            Ok(Plan {
                key: r.get(0)?,
                price_toman: r.get(1)?,
                name: r.get(2)?,
            })
        })
        .map_err(err)?;
    let out: rusqlite::Result<Vec<Plan>> = rows.collect();
    out.map_err(err)
}

/// Adds a new subscription plan with a manager-chosen name and monthly price.
#[tauri::command]
pub fn create_plan(name: String, price: i64, state: State<AppState>) -> Result<Plan, String> {
    require_manager(&state)?;
    let conn = state.db.lock().map_err(err)?;
    create_plan_inner(&conn, &name, price)
}

pub fn create_plan_inner(conn: &Connection, name: &str, price: i64) -> Result<Plan, String> {
    let name = name.trim().to_string();
    if name.is_empty() || name.chars().count() > 40 {
        return Err("err_plan_name".into());
    }
    if !(0..=MAX_AMOUNT).contains(&price) {
        return Err("err_amount".into());
    }
    let mut key = String::new();
    for n in 1..=10_000i64 {
        let candidate = format!("custom_{n}");
        let taken: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM plans WHERE key = ?1",
                params![candidate],
                |r| r.get(0),
            )
            .map_err(err)?;
        if taken == 0 {
            key = candidate;
            break;
        }
    }
    if key.is_empty() {
        return Err("err_generic".into());
    }
    conn.execute(
        "INSERT INTO plans (key, price_toman, name) VALUES (?1, ?2, ?3)",
        params![key, price, name],
    )
    .map_err(err)?;
    Ok(Plan { key, name, price_toman: price })
}

#[tauri::command]
pub fn update_plan_price(key: String, price: i64, state: State<AppState>) -> Result<(), String> {
    let user = require_manager(&state)?;
    if !(0..=MAX_AMOUNT).contains(&price) {
        return Err("err_amount".into());
    }
    let conn = state.db.lock().map_err(err)?;
    let changed = conn
        .execute(
            "UPDATE plans SET price_toman = ?1 WHERE key = ?2",
            params![price, key],
        )
        .map_err(err)?;
    if changed == 0 {
        return Err("err_plan_not_found".into());
    }
    crate::audit::log(&conn, user.id, "plan_price_changed", &format!("{key} · {price}"));
    Ok(())
}

#[tauri::command]
pub fn list_expenses(from: String, to: String, state: State<AppState>) -> Result<Vec<Expense>, String> {
    require_manager(&state)?;
    check_range(&from, &to)?;
    let conn = state.db.lock().map_err(err)?;
    let mut stmt = conn
        .prepare(
            "SELECT id, spent_on, title, category, amount FROM expenses
             WHERE spent_on BETWEEN ?1 AND ?2
             ORDER BY spent_on DESC, id DESC",
        )
        .map_err(err)?;
    let rows = stmt
        .query_map(params![from, to], |r| {
            Ok(Expense {
                id: r.get(0)?,
                spent_on: r.get(1)?,
                title: r.get(2)?,
                category: r.get(3)?,
                amount: r.get(4)?,
            })
        })
        .map_err(err)?;
    let out: rusqlite::Result<Vec<Expense>> = rows.collect();
    out.map_err(err)
}

#[tauri::command]
pub fn add_expense(input: ExpenseInput, state: State<AppState>) -> Result<i64, String> {
    let user = require_manager(&state)?;
    if !valid_date(&input.spent_on) {
        return Err("err_expense_date".into());
    }
    let title = input.title.trim().to_string();
    if title.is_empty() || title.chars().count() > 100 {
        return Err("err_expense_title".into());
    }
    if !CATEGORIES.contains(&input.category.as_str()) {
        return Err("err_expense_category".into());
    }
    if !(1..=MAX_AMOUNT).contains(&input.amount) {
        return Err("err_expense_amount".into());
    }
    let conn = state.db.lock().map_err(err)?;
    conn.execute(
        "INSERT INTO expenses (spent_on, title, category, amount) VALUES (?1, ?2, ?3, ?4)",
        params![input.spent_on, title, input.category, input.amount],
    )
    .map_err(err)?;
    let id = conn.last_insert_rowid();
    crate::audit::log(&conn, user.id, "expense_added", &format!("{title} · {}", input.amount));
    Ok(id)
}

#[tauri::command]
pub fn delete_expense(id: i64, state: State<AppState>) -> Result<(), String> {
    let user = require_manager(&state)?;
    let conn = state.db.lock().map_err(err)?;
    let old: Option<(String, i64)> = conn
        .query_row(
            "SELECT title, amount FROM expenses WHERE id = ?1",
            params![id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(err)?;
    let changed = conn
        .execute("DELETE FROM expenses WHERE id = ?1", params![id])
        .map_err(err)?;
    if changed == 0 {
        return Err("err_generic".into());
    }
    if let Some((title, amount)) = old {
        crate::audit::log(&conn, user.id, "expense_deleted", &format!("{title} · {amount}"));
    }
    Ok(())
}

#[derive(Serialize)]
pub struct RecurringExpense {
    pub id: i64,
    pub title: String,
    pub category: String,
    pub amount: i64,
    pub day_of_month: i64,
    pub active: bool,
    pub last_added_month: String,
}

#[derive(Deserialize)]
pub struct RecurringInput {
    pub title: String,
    pub category: String,
    pub amount: i64,
    pub day_of_month: i64,
}

fn clean_recurring(input: &RecurringInput) -> Result<(String, String), String> {
    let title = input.title.trim().to_string();
    if title.is_empty() || title.chars().count() > 100 {
        return Err("err_expense_title".into());
    }
    if !CATEGORIES.contains(&input.category.as_str()) {
        return Err("err_expense_category".into());
    }
    if !(1..=MAX_AMOUNT).contains(&input.amount) {
        return Err("err_expense_amount".into());
    }
    if !(1..=28).contains(&input.day_of_month) {
        return Err("err_recurring_day".into());
    }
    Ok((title, input.category.clone()))
}

fn next_month(ym: &str) -> Option<String> {
    let (y, m) = ym.split_once('-')?;
    let y: i32 = y.parse().ok()?;
    let m: i32 = m.parse().ok()?;
    if !(1..=12).contains(&m) {
        return None;
    }
    Some(if m == 12 {
        format!("{:04}-01", y + 1)
    } else {
        format!("{:04}-{:02}", y, m + 1)
    })
}

/// Creates the expenses that are due for active recurring templates (for example monthly rent).
/// Missed months are added too. Returns the number of new expense rows.
pub fn apply_recurring_inner(conn: &Connection) -> Result<i64, String> {
    let today: String = conn
        .query_row("SELECT date('now', 'localtime')", [], |r| r.get(0))
        .map_err(err)?;
    let current_month = today[..7].to_string();
    let current_day: i64 = today[8..10].parse().map_err(err)?;
    let rows: Vec<(i64, String, String, i64, i64, String)> = {
        let mut stmt = conn
            .prepare(
                "SELECT id, title, category, amount, day_of_month, last_added_month
                 FROM recurring_expenses WHERE active = 1 ORDER BY id",
            )
            .map_err(err)?;
        let mapped = stmt
            .query_map([], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?))
            })
            .map_err(err)?;
        mapped.collect::<rusqlite::Result<Vec<_>>>().map_err(err)?
    };
    let tx = conn.unchecked_transaction().map_err(err)?;
    let mut added = 0i64;
    for (id, title, category, amount, day, last) in rows {
        let mut month = if last.is_empty() {
            Some(current_month.clone())
        } else {
            next_month(&last)
        };
        let mut last_done = last.clone();
        let mut guard = 0;
        while let Some(m) = month {
            if m > current_month || guard >= 120 {
                break;
            }
            guard += 1;
            if m == current_month && day > current_day {
                break;
            }
            let due = format!("{m}-{day:02}");
            tx.execute(
                "INSERT INTO expenses (spent_on, title, category, amount) VALUES (?1, ?2, ?3, ?4)",
                params![due, title, category, amount],
            )
            .map_err(err)?;
            added += 1;
            last_done = m.clone();
            month = next_month(&m);
        }
        if last_done != last {
            tx.execute(
                "UPDATE recurring_expenses SET last_added_month = ?1 WHERE id = ?2",
                params![last_done, id],
            )
            .map_err(err)?;
        }
    }
    tx.commit().map_err(err)?;
    Ok(added)
}

#[tauri::command]
pub fn list_recurring_expenses(state: State<AppState>) -> Result<Vec<RecurringExpense>, String> {
    require_manager(&state)?;
    let conn = state.db.lock().map_err(err)?;
    let mut stmt = conn
        .prepare(
            "SELECT id, title, category, amount, day_of_month, active, last_added_month
             FROM recurring_expenses ORDER BY id",
        )
        .map_err(err)?;
    let rows = stmt
        .query_map([], |r| {
            Ok(RecurringExpense {
                id: r.get(0)?,
                title: r.get(1)?,
                category: r.get(2)?,
                amount: r.get(3)?,
                day_of_month: r.get(4)?,
                active: r.get::<_, i64>(5)? == 1,
                last_added_month: r.get(6)?,
            })
        })
        .map_err(err)?;
    rows.collect::<rusqlite::Result<Vec<_>>>().map_err(err)
}

#[tauri::command]
pub fn add_recurring_expense(input: RecurringInput, state: State<AppState>) -> Result<i64, String> {
    let user = require_manager(&state)?;
    let (title, category) = clean_recurring(&input)?;
    let conn = state.db.lock().map_err(err)?;
    conn.execute(
        "INSERT INTO recurring_expenses (title, category, amount, day_of_month)
         VALUES (?1, ?2, ?3, ?4)",
        params![title, category, input.amount, input.day_of_month],
    )
    .map_err(err)?;
    let id = conn.last_insert_rowid();
    crate::audit::log(
        &conn,
        user.id,
        "recurring_added",
        &format!("{title} · {} · {}", input.amount, input.day_of_month),
    );
    Ok(id)
}

#[tauri::command]
pub fn set_recurring_expense_active(id: i64, active: bool, state: State<AppState>) -> Result<(), String> {
    require_manager(&state)?;
    let conn = state.db.lock().map_err(err)?;
    let changed = conn
        .execute(
            "UPDATE recurring_expenses SET active = ?1 WHERE id = ?2",
            params![if active { 1 } else { 0 }, id],
        )
        .map_err(err)?;
    if changed == 0 {
        return Err("err_recurring_not_found".into());
    }
    Ok(())
}

#[tauri::command]
pub fn delete_recurring_expense(id: i64, state: State<AppState>) -> Result<(), String> {
    require_manager(&state)?;
    let conn = state.db.lock().map_err(err)?;
    let changed = conn
        .execute("DELETE FROM recurring_expenses WHERE id = ?1", params![id])
        .map_err(err)?;
    if changed == 0 {
        return Err("err_recurring_not_found".into());
    }
    Ok(())
}

/// Adds all recurring expenses that are due now. Returns the number added. Manager only.
#[tauri::command]
pub fn apply_recurring_expenses(state: State<AppState>) -> Result<i64, String> {
    require_manager(&state)?;
    let conn = state.db.lock().map_err(err)?;
    apply_recurring_inner(&conn)
}

/// Income from subscriptions sold in the range, and expenses in the range.
/// Voided sales and old sales recorded without a price (amount 0) are left out.
/// Subscriptions count on their payment date (`paid_on`), falling back to the record date for
/// rows created before payment dates were stored separately. Debt payments count on their
/// payment date as well.
pub fn build_report(conn: &Connection, from: &str, to: &str) -> Result<Report, String> {
    let income_by_plan: Vec<PlanIncome> = {
        let mut stmt = conn
            .prepare(
                "SELECT plan_key, COALESCE(SUM(amount), 0), COUNT(*)
                 FROM subscriptions
                 WHERE voided_at IS NULL AND amount > 0
                   AND COALESCE(NULLIF(paid_on, ''), substr(NULLIF(created_at, ''), 1, 10), start_date)
                       BETWEEN ?1 AND ?2
                 GROUP BY plan_key ORDER BY plan_key",
            )
            .map_err(err)?;
        let rows = stmt
            .query_map(params![from, to], |r| {
                Ok(PlanIncome {
                    plan_key: r.get(0)?,
                    amount: r.get(1)?,
                    count: r.get(2)?,
                })
            })
            .map_err(err)?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(err)?);
        }
        out
    };

    let expense_by_category: Vec<CategoryTotal> = {
        let mut stmt = conn
            .prepare(
                "SELECT category, COALESCE(SUM(amount), 0), COUNT(*)
                 FROM expenses
                 WHERE spent_on BETWEEN ?1 AND ?2
                 GROUP BY category ORDER BY category",
            )
            .map_err(err)?;
        let rows = stmt
            .query_map(params![from, to], |r| {
                Ok(CategoryTotal {
                    category: r.get(0)?,
                    amount: r.get(1)?,
                    count: r.get(2)?,
                })
            })
            .map_err(err)?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(err)?);
        }
        out
    };

    let (other_income_by_service, other_income_total) = income::summary(conn, from, to)?;

    // Product sales: revenue net of discounts, and the matching cost of goods sold.
    // Wholesale purchases are inventory (an asset), so they never appear as an expense here.
    let (product_sales_count, product_sales_total): (i64, i64) = conn
        .query_row(
            "SELECT COUNT(*), COALESCE(SUM(total), 0) FROM product_sales
             WHERE voided_at IS NULL AND sold_on BETWEEN ?1 AND ?2",
            params![from, to],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(err)?;
    let product_cogs_total: i64 = conn
        .query_row(
            "SELECT COALESCE(SUM(i.cogs), 0)
             FROM product_sale_items i
             JOIN product_sales s ON s.id = i.sale_id
             WHERE s.voided_at IS NULL AND s.sold_on BETWEEN ?1 AND ?2",
            params![from, to],
            |r| r.get(0),
        )
        .map_err(err)?;
    let product_profit_total = product_sales_total - product_cogs_total;

    let (debt_collected_count, debt_collected_total): (i64, i64) = conn
        .query_row(
            "SELECT COUNT(*), COALESCE(SUM(p.amount), 0)
             FROM debt_payments p
             JOIN debts d ON d.id = p.debt_id
             WHERE p.voided_at IS NULL AND d.voided_at IS NULL AND p.paid_on BETWEEN ?1 AND ?2",
            params![from, to],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(err)?;

    let subscription_total: i64 = income_by_plan.iter().map(|p| p.amount).sum();
    let sales_count: i64 = income_by_plan.iter().map(|p| p.count).sum();
    let income_total = subscription_total + other_income_total + debt_collected_total;
    let expense_total: i64 = expense_by_category.iter().map(|c| c.amount).sum();

    Ok(Report {
        income_total,
        sales_count,
        income_by_plan,
        other_income_total,
        other_income_by_service,
        product_sales_count,
        product_sales_total,
        product_cogs_total,
        product_profit_total,
        expense_total,
        expense_by_category,
        debt_collected_total,
        debt_collected_count,
        net: income_total + product_profit_total - expense_total,
    })
}

#[tauri::command]
pub fn report(from: String, to: String, state: State<AppState>) -> Result<Report, String> {
    require_manager(&state)?;
    check_range(&from, &to)?;
    let conn = state.db.lock().map_err(err)?;
    build_report(&conn, &from, &to)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    #[test]
    fn report_counts_only_real_sales_inside_the_range() {
        let c = Connection::open_in_memory().unwrap();
        db::init(&c).unwrap();
        c.execute_batch(
            "INSERT INTO members (id, first_name, last_name) VALUES (1, 'Ali', 'R');
             INSERT INTO subscriptions (member_id, start_date, months, end_date, plan_key, amount, created_at, voided_at) VALUES
                (1, '2026-02-10', 1, '2026-03-12', 'public',   2000000, '2026-02-10', NULL),
                (1, '2026-02-15', 2, '2026-04-15', 'vip',      9000000, '2026-02-15', NULL),
                (1, '2026-02-20', 1, '2026-03-20', 'public',   2000000, '2026-02-20', '2026-02-21 10:00:00'),
                (1, '2026-02-25', 1, '2026-03-25', 'public',   0,       '',           NULL),
                (1, '2026-03-05', 1, '2026-04-05', 'public',   2000000, '2026-03-05', NULL);
             INSERT INTO expenses (spent_on, title, category, amount) VALUES
                ('2026-02-01', 'Rent', 'rent', 5000000),
                ('2026-02-28', 'Gloves', 'equipment', 1000000),
                ('2026-03-01', 'Rent', 'rent', 5000000);",
        )
        .unwrap();

        let r = build_report(&c, "2026-02-01", "2026-02-28").unwrap();
        assert_eq!(r.income_total, 11_000_000); // voided and unpriced sales left out
        assert_eq!(r.sales_count, 2);
        assert_eq!(r.expense_total, 6_000_000);
        assert_eq!(r.net, 5_000_000);
        assert_eq!(r.income_by_plan.len(), 2);
        assert_eq!(r.expense_by_category.len(), 2);

        let empty = build_report(&c, "2025-01-01", "2025-01-31").unwrap();
        assert_eq!((empty.income_total, empty.expense_total, empty.net), (0, 0, 0));
    }

    #[test]
    fn custom_plans_can_be_added_and_listed() {
        let c = Connection::open_in_memory().unwrap();
        db::init(&c).unwrap();
        let plan = create_plan_inner(&c, "Kids", 1_500_000).unwrap();
        assert_eq!((plan.key.as_str(), plan.name.as_str(), plan.price_toman), ("custom_1", "Kids", 1_500_000));
        assert_eq!(create_plan_inner(&c, "  ", 100).unwrap_err(), "err_plan_name");
        assert_eq!(create_plan_inner(&c, "x".repeat(41).as_str(), 100).unwrap_err(), "err_plan_name");
        assert_eq!(create_plan_inner(&c, "Other", 500_000).unwrap().key, "custom_2");
        let stored: (String, i64) = c
            .query_row("SELECT name, price_toman FROM plans WHERE key = 'custom_1'", [], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .unwrap();
        assert_eq!(stored, ("Kids".to_string(), 1_500_000));
    }

    #[test]
    fn subscriptions_count_on_their_payment_date_not_the_entry_date() {
        let c = Connection::open_in_memory().unwrap();
        db::init(&c).unwrap();
        c.execute_batch(
            "INSERT INTO members (id, first_name, last_name) VALUES (1, 'Ali', 'R');
             -- Paid on 2026-05-30 but entered two weeks later on 2026-06-14.
             INSERT INTO subscriptions (member_id, start_date, months, end_date, plan_key, amount, created_at, paid_on)
                VALUES (1, '2026-05-30', 1, '2026-06-30', 'public', 2000000, '2026-06-14', '2026-05-30');",
        )
        .unwrap();
        let may = build_report(&c, "2026-05-01", "2026-05-31").unwrap();
        assert_eq!(may.income_total, 2_000_000);
        assert_eq!(may.sales_count, 1);
        let june = build_report(&c, "2026-06-01", "2026-06-30").unwrap();
        assert_eq!(june.income_total, 0);
    }

    #[test]
    fn recurring_expenses_are_added_once_per_month() {
        let c = Connection::open_in_memory().unwrap();
        db::init(&c).unwrap();
        c.execute_batch(
            "INSERT INTO recurring_expenses (id, title, category, amount, day_of_month, active, last_added_month)
                VALUES (1, 'Rent', 'rent', 5000000, 1, 1, ''),
                       (2, 'Paused', 'other', 100000, 1, 0, '');",
        )
        .unwrap();
        let added = apply_recurring_inner(&c).unwrap();
        assert_eq!(added, 1);
        let (title, amount, spent_on): (String, i64, String) = c
            .query_row("SELECT title, amount, spent_on FROM expenses", [], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?))
            })
            .unwrap();
        let today: String = c.query_row("SELECT date('now', 'localtime')", [], |r| r.get(0)).unwrap();
        assert_eq!(title, "Rent");
        assert_eq!(amount, 5_000_000);
        assert!(spent_on.ends_with("-01") && spent_on <= today);
        assert_eq!(apply_recurring_inner(&c).unwrap(), 0);
        assert_eq!(next_month("2026-12"), Some("2027-01".to_string()));
        assert_eq!(next_month("2026-01"), Some("2026-02".to_string()));
        assert_eq!(next_month("bad"), None);
    }
}
