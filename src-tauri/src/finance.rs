use rusqlite::{params, Connection};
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
    require_manager(&state)?;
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
    require_manager(&state)?;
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
    Ok(conn.last_insert_rowid())
}

#[tauri::command]
pub fn delete_expense(id: i64, state: State<AppState>) -> Result<(), String> {
    require_manager(&state)?;
    let conn = state.db.lock().map_err(err)?;
    let changed = conn
        .execute("DELETE FROM expenses WHERE id = ?1", params![id])
        .map_err(err)?;
    if changed == 0 {
        return Err("err_generic".into());
    }
    Ok(())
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
}
