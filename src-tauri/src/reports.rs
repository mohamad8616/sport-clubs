//! Business reports for the Accounting screen, plus the previous-period totals for comparison.

use rusqlite::{params, Connection};
use serde::Serialize;
use tauri::State;

use crate::access::require_manager;
use crate::finance::{self, Report};
use crate::jalali;
use crate::products::{self, ProductReport};
use crate::AppState;

#[derive(Serialize)]
pub struct Totals {
    pub income_total: i64,
    pub sales_count: i64,
    pub product_sales_total: i64,
    pub expense_total: i64,
    pub product_profit_total: i64,
    pub debt_collected_total: i64,
    pub net: i64,
}

#[derive(Serialize)]
pub struct Comparison {
    pub from: String,
    pub to: String,
    pub current: Totals,
    pub previous: Totals,
}

#[derive(Serialize)]
pub struct ClassIncome {
    pub class_id: i64,
    pub name: String,
    pub member_count: i64,
    pub count: i64,
    pub amount: i64,
}

#[derive(Serialize)]
pub struct ReceivableItem {
    pub debt_id: i64,
    pub member_id: i64,
    pub member_name: String,
    pub title: String,
    pub remaining: i64,
    pub incurred_on: String,
    pub days_old: i64,
}

#[derive(Serialize)]
pub struct AgingBucket {
    /// "0_30", "31_60" or "61_plus".
    pub bucket: String,
    pub count: i64,
    pub amount: i64,
}

#[derive(Serialize)]
pub struct ReceivablesReport {
    pub total: i64,
    pub count: i64,
    pub debtors: i64,
    pub aging: Vec<AgingBucket>,
    pub items: Vec<ReceivableItem>,
}

#[derive(Serialize)]
pub struct ExpenseMonth {
    pub jy: i32,
    pub jm: i32,
    pub amount: i64,
    pub count: i64,
}

#[derive(Serialize)]
pub struct TopExpense {
    pub id: i64,
    pub spent_on: String,
    pub title: String,
    pub category: String,
    pub amount: i64,
}

#[derive(Serialize)]
pub struct ExpenseReport {
    pub total: i64,
    pub count: i64,
    pub by_category: Vec<finance::CategoryTotal>,
    pub months: Vec<ExpenseMonth>,
    pub top: Vec<TopExpense>,
}

#[derive(Serialize)]
pub struct CashflowMonth {
    pub jy: i32,
    pub jm: i32,
    pub inflow: i64,
    pub outflow: i64,
    pub net: i64,
}

#[derive(Serialize)]
pub struct CashflowReport {
    pub inflow: i64,
    pub outflow: i64,
    pub net: i64,
    pub months: Vec<CashflowMonth>,
}

#[derive(Serialize)]
pub struct NewMember {
    pub member_id: i64,
    pub name: String,
    pub created_at: String,
}

#[derive(Serialize)]
pub struct ExpiringMemberRow {
    pub member_id: i64,
    pub name: String,
    pub phone: String,
    pub end_date: String,
    pub days_left: i64,
}

#[derive(Serialize)]
pub struct MemberStats {
    pub new_members: Vec<NewMember>,
    pub new_count: i64,
    pub renewed_count: i64,
    pub active_count: i64,
    pub inactive_count: i64,
    pub expired_count: i64,
    pub expiring: Vec<ExpiringMemberRow>,
}

#[derive(Serialize)]
pub struct BusinessReports {
    pub report: Report,
    pub comparison: Comparison,
    pub income_by_class: Vec<ClassIncome>,
    pub receivables: ReceivablesReport,
    pub products: ProductReport,
    pub expenses: ExpenseReport,
    pub cashflow: CashflowReport,
    pub members: MemberStats,
}

fn err<E: ToString>(e: E) -> String {
    e.to_string()
}

fn valid_range(from: &str, to: &str) -> Result<(), String> {
    if jalali::parse_iso(from).is_some() && jalali::parse_iso(to).is_some() && from <= to {
        Ok(())
    } else {
        Err("err_expense_date".into())
    }
}

fn totals(r: &Report) -> Totals {
    Totals {
        income_total: r.income_total,
        sales_count: r.sales_count,
        product_sales_total: r.product_sales_total,
        expense_total: r.expense_total,
        product_profit_total: r.product_profit_total,
        debt_collected_total: r.debt_collected_total,
        net: r.net,
    }
}

fn month_bounds(jy: i32, jm: i32) -> (String, String) {
    let (gy, gm, gd) = jalali::to_gregorian(jy, jm, 1);
    let dim = jalali::days_in_month(jy, jm);
    let (ey, em, ed) = jalali::to_gregorian(jy, jm, dim);
    (
        jalali::format_iso(gy, gm, gd),
        jalali::format_iso(ey, em, ed),
    )
}

fn shift_month(jy: i32, jm: i32, delta: i32) -> (i32, i32) {
    let total = (jm - 1) + delta;
    (jy + total.div_euclid(12), total.rem_euclid(12) + 1)
}

fn sum_between(conn: &Connection, sql: &str, from: &str, to: &str) -> Result<i64, String> {
    conn.query_row(sql, params![from, to], |r| r.get(0))
        .map_err(err)
}

/// Money that actually entered and left the club in the range.
fn cashflow_for(conn: &Connection, from: &str, to: &str) -> Result<(i64, i64), String> {
    let subscriptions = sum_between(
        conn,
        "SELECT COALESCE(SUM(amount), 0) FROM subscriptions
         WHERE voided_at IS NULL AND amount > 0
           AND COALESCE(NULLIF(paid_on, ''), substr(NULLIF(created_at, ''), 1, 10), start_date)
               BETWEEN ?1 AND ?2",
        from,
        to,
    )?;
    let other_income = sum_between(
        conn,
        "SELECT COALESCE(SUM(amount), 0) FROM income WHERE income_on BETWEEN ?1 AND ?2",
        from,
        to,
    )?;
    let debt_payments = sum_between(
        conn,
        "SELECT COALESCE(SUM(p.amount), 0)
         FROM debt_payments p JOIN debts d ON d.id = p.debt_id
         WHERE p.voided_at IS NULL AND d.voided_at IS NULL AND p.paid_on BETWEEN ?1 AND ?2",
        from,
        to,
    )?;
    let product_sales = sum_between(
        conn,
        "SELECT COALESCE(SUM(total), 0) FROM product_sales
         WHERE voided_at IS NULL AND sold_on BETWEEN ?1 AND ?2",
        from,
        to,
    )?;
    let expenses = sum_between(
        conn,
        "SELECT COALESCE(SUM(amount), 0) FROM expenses WHERE spent_on BETWEEN ?1 AND ?2",
        from,
        to,
    )?;
    let purchases = sum_between(
        conn,
        "SELECT COALESCE(SUM(total_cost), 0) FROM product_purchases
         WHERE voided_at IS NULL AND purchased_on BETWEEN ?1 AND ?2",
        from,
        to,
    )?;
    Ok((
        subscriptions + other_income + debt_payments + product_sales,
        expenses + purchases,
    ))
}

fn income_by_class(conn: &Connection, from: &str, to: &str) -> Result<Vec<ClassIncome>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT c.id, c.name,
                    (SELECT COUNT(*) FROM member_classes mc2 WHERE mc2.class_id = c.id),
                    COUNT(s.id), COALESCE(SUM(s.amount), 0)
             FROM classes c
             LEFT JOIN member_classes mc ON mc.class_id = c.id
             LEFT JOIN subscriptions s
               ON s.member_id = mc.member_id
              AND s.voided_at IS NULL AND s.amount > 0
              AND COALESCE(NULLIF(s.paid_on, ''), substr(NULLIF(s.created_at, ''), 1, 10), s.start_date)
                  BETWEEN ?1 AND ?2
             GROUP BY c.id
             ORDER BY COALESCE(SUM(s.amount), 0) DESC, c.name",
        )
        .map_err(err)?;
    let rows = stmt
        .query_map(params![from, to], |r| {
            Ok(ClassIncome {
                class_id: r.get(0)?,
                name: r.get(1)?,
                member_count: r.get(2)?,
                count: r.get(3)?,
                amount: r.get(4)?,
            })
        })
        .map_err(err)?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row.map_err(err)?);
    }
    Ok(out)
}

fn receivables(conn: &Connection) -> Result<ReceivablesReport, String> {
    let mut stmt = conn
        .prepare(
            "SELECT d.id, d.member_id,
                    TRIM(COALESCE(m.first_name, '') || ' ' || COALESCE(m.last_name, '')),
                    d.title, d.amount,
                    COALESCE((SELECT SUM(p.amount) FROM debt_payments p
                              WHERE p.debt_id = d.id AND p.voided_at IS NULL), 0),
                    d.incurred_on,
                    CAST(julianday(date('now', 'localtime')) - julianday(d.incurred_on) AS INTEGER)
             FROM debts d JOIN members m ON m.id = d.member_id
             WHERE d.voided_at IS NULL
             ORDER BY d.incurred_on, d.id",
        )
        .map_err(err)?;
    let rows = stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, i64>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, i64>(4)?,
                r.get::<_, i64>(5)?,
                r.get::<_, String>(6)?,
                r.get::<_, i64>(7)?,
            ))
        })
        .map_err(err)?;

    let mut items = Vec::new();
    let mut total = 0i64;
    let mut debtors = std::collections::HashSet::new();
    let mut buckets = vec![
        AgingBucket { bucket: "0_30".into(), count: 0, amount: 0 },
        AgingBucket { bucket: "31_60".into(), count: 0, amount: 0 },
        AgingBucket { bucket: "61_plus".into(), count: 0, amount: 0 },
    ];
    for row in rows {
        let (debt_id, member_id, member_name, title, amount, paid, incurred_on, days_old) =
            row.map_err(err)?;
        let remaining = amount - paid;
        if remaining <= 0 {
            continue;
        }
        let days_old = days_old.max(0);
        total += remaining;
        debtors.insert(member_id);
        let idx = if days_old <= 30 {
            0
        } else if days_old <= 60 {
            1
        } else {
            2
        };
        buckets[idx].count += 1;
        buckets[idx].amount += remaining;
        items.push(ReceivableItem {
            debt_id,
            member_id,
            member_name,
            title,
            remaining,
            incurred_on,
            days_old,
        });
    }
    // Oldest debts first.
    items.sort_by(|a, b| b.days_old.cmp(&a.days_old).then(a.debt_id.cmp(&b.debt_id)));
    Ok(ReceivablesReport {
        total,
        count: items.len() as i64,
        debtors: debtors.len() as i64,
        aging: buckets,
        items,
    })
}

fn expense_report(
    conn: &Connection,
    from: &str,
    to: &str,
    base_jy: i32,
    base_jm: i32,
) -> Result<ExpenseReport, String> {
    let (total, count): (i64, i64) = conn
        .query_row(
            "SELECT COALESCE(SUM(amount), 0), COUNT(*) FROM expenses
             WHERE spent_on BETWEEN ?1 AND ?2",
            params![from, to],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(err)?;

    let by_category: Vec<finance::CategoryTotal> = {
        let mut stmt = conn
            .prepare(
                "SELECT category, COALESCE(SUM(amount), 0), COUNT(*) FROM expenses
                 WHERE spent_on BETWEEN ?1 AND ?2
                 GROUP BY category ORDER BY SUM(amount) DESC",
            )
            .map_err(err)?;
        let rows = stmt
            .query_map(params![from, to], |r| {
                Ok(finance::CategoryTotal {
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

    let mut months = Vec::new();
    for delta in -5..=0 {
        let (jy, jm) = shift_month(base_jy, base_jm, delta);
        let (mf, mt) = month_bounds(jy, jm);
        let (amount, count): (i64, i64) = conn
            .query_row(
                "SELECT COALESCE(SUM(amount), 0), COUNT(*) FROM expenses
                 WHERE spent_on BETWEEN ?1 AND ?2",
                params![mf, mt],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .map_err(err)?;
        months.push(ExpenseMonth { jy, jm, amount, count });
    }

    let top: Vec<TopExpense> = {
        let mut stmt = conn
            .prepare(
                "SELECT id, spent_on, title, category, amount FROM expenses
                 WHERE spent_on BETWEEN ?1 AND ?2
                 ORDER BY amount DESC, id DESC LIMIT 5",
            )
            .map_err(err)?;
        let rows = stmt
            .query_map(params![from, to], |r| {
                Ok(TopExpense {
                    id: r.get(0)?,
                    spent_on: r.get(1)?,
                    title: r.get(2)?,
                    category: r.get(3)?,
                    amount: r.get(4)?,
                })
            })
            .map_err(err)?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(err)?);
        }
        out
    };

    Ok(ExpenseReport { total, count, by_category, months, top })
}

fn cashflow_report(
    conn: &Connection,
    from: &str,
    to: &str,
    base_jy: i32,
    base_jm: i32,
) -> Result<CashflowReport, String> {
    let (inflow, outflow) = cashflow_for(conn, from, to)?;
    let mut months = Vec::new();
    for delta in -5..=0 {
        let (jy, jm) = shift_month(base_jy, base_jm, delta);
        let (mf, mt) = month_bounds(jy, jm);
        let (mi, mo) = cashflow_for(conn, &mf, &mt)?;
        months.push(CashflowMonth { jy, jm, inflow: mi, outflow: mo, net: mi - mo });
    }
    Ok(CashflowReport { inflow, outflow, net: inflow - outflow, months })
}

fn member_stats(conn: &Connection, from: &str, to: &str) -> Result<MemberStats, String> {
    let new_members: Vec<NewMember> = {
        let mut stmt = conn
            .prepare(
                "SELECT id, TRIM(COALESCE(first_name, '') || ' ' || COALESCE(last_name, '')),
                        substr(COALESCE(created_at, ''), 1, 10)
                 FROM members
                 WHERE is_guest = 0 AND substr(COALESCE(created_at, ''), 1, 10) BETWEEN ?1 AND ?2
                 ORDER BY created_at DESC, id DESC",
            )
            .map_err(err)?;
        let rows = stmt
            .query_map(params![from, to], |r| {
                Ok(NewMember {
                    member_id: r.get(0)?,
                    name: r.get(1)?,
                    created_at: r.get(2)?,
                })
            })
            .map_err(err)?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(err)?);
        }
        out
    };
    let new_count = new_members.len() as i64;

    let renewed_count: i64 = conn
        .query_row(
            "SELECT COUNT(DISTINCT s.member_id) FROM subscriptions s
             WHERE s.voided_at IS NULL
               AND COALESCE(NULLIF(s.paid_on, ''), substr(NULLIF(s.created_at, ''), 1, 10), s.start_date)
                   BETWEEN ?1 AND ?2
               AND EXISTS (
                   SELECT 1 FROM subscriptions p
                   WHERE p.member_id = s.member_id AND p.voided_at IS NULL
                     AND COALESCE(NULLIF(p.paid_on, ''), substr(NULLIF(p.created_at, ''), 1, 10), p.start_date) < ?1
               )",
            params![from, to],
            |r| r.get(0),
        )
        .map_err(err)?;

    let active_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM members WHERE active = 1 AND is_guest = 0", [], |r| r.get(0))
        .map_err(err)?;
    let inactive_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM members WHERE active = 0 AND is_guest = 0", [], |r| r.get(0))
        .map_err(err)?;
    let expired_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM members m
             JOIN (SELECT member_id, MAX(end_date) AS end_date FROM subscriptions
                   WHERE voided_at IS NULL GROUP BY member_id) x ON x.member_id = m.id
             WHERE m.active = 1 AND m.is_guest = 0 AND x.end_date < date('now', 'localtime')",
            [],
            |r| r.get(0),
        )
        .map_err(err)?;

    let expiring: Vec<ExpiringMemberRow> = {
        let mut stmt = conn
            .prepare(
                "SELECT m.id, TRIM(COALESCE(m.first_name, '') || ' ' || COALESCE(m.last_name, '')),
                        m.phone, x.end_date,
                        CAST(julianday(x.end_date) - julianday(date('now', 'localtime')) AS INTEGER)
                 FROM members m
                 JOIN (SELECT member_id, MAX(end_date) AS end_date FROM subscriptions
                       WHERE voided_at IS NULL GROUP BY member_id) x ON x.member_id = m.id
                 WHERE m.is_guest = 0 AND m.active = 1
                   AND x.end_date > date('now', 'localtime')
                   AND x.end_date <= date('now', 'localtime', '+30 days')
                 ORDER BY x.end_date ASC, m.last_name, m.first_name",
            )
            .map_err(err)?;
        let rows = stmt
            .query_map([], |r| {
                Ok(ExpiringMemberRow {
                    member_id: r.get(0)?,
                    name: r.get(1)?,
                    phone: r.get(2)?,
                    end_date: r.get(3)?,
                    days_left: r.get(4)?,
                })
            })
            .map_err(err)?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(err)?);
        }
        out
    };

    Ok(MemberStats {
        new_members,
        new_count,
        renewed_count,
        active_count,
        inactive_count,
        expired_count,
        expiring,
    })
}

pub fn build_reports(
    conn: &Connection,
    from: &str,
    to: &str,
    prev_from: &str,
    prev_to: &str,
) -> Result<BusinessReports, String> {
    valid_range(from, to)?;
    valid_range(prev_from, prev_to)?;

    let report = finance::build_report(conn, from, to)?;
    let previous_report = finance::build_report(conn, prev_from, prev_to)?;
    let comparison = Comparison {
        from: prev_from.to_string(),
        to: prev_to.to_string(),
        current: totals(&report),
        previous: totals(&previous_report),
    };

    let (gy, gm, gd) = jalali::parse_iso(to).ok_or_else(|| "err_expense_date".to_string())?;
    let (base_jy, base_jm, _) = jalali::to_jalali(gy, gm, gd);

    let products_report = products::report_inner(conn, from, to)?;

    Ok(BusinessReports {
        income_by_class: income_by_class(conn, from, to)?,
        receivables: receivables(conn)?,
        expenses: expense_report(conn, from, to, base_jy, base_jm)?,
        cashflow: cashflow_report(conn, from, to, base_jy, base_jm)?,
        members: member_stats(conn, from, to)?,
        products: products_report,
        comparison,
        report,
    })
}

#[tauri::command]
pub fn business_reports(
    from: String,
    to: String,
    prev_from: String,
    prev_to: String,
    state: State<AppState>,
) -> Result<BusinessReports, String> {
    require_manager(&state)?;
    let conn = state.db.lock().map_err(err)?;
    build_reports(&conn, &from, &to, &prev_from, &prev_to)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    fn setup() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        db::init(&c).unwrap();
        c.execute_batch(
            "UPDATE plans SET price_toman = 1000000 WHERE key = 'public';
             UPDATE plans SET price_toman = 500000 WHERE key = 'vip';
             INSERT INTO classes (id, name, weekday, start_time, duration_minutes, default_plan_key)
                VALUES (1, 'Kids', 0, '16:00', 60, 'public');
             INSERT INTO members (id, first_name, last_name, active, is_guest, created_at, phone) VALUES
                (1, 'Ali', 'A', 1, 0, '2026-04-10 10:00:00', '0912'),
                (2, 'Sara', 'B', 1, 0, '2025-01-01 10:00:00', ''),
                (3, 'Old', 'C', 1, 0, '2025-01-01 10:00:00', ''),
                (4, 'Off', 'D', 0, 0, '2025-01-01 10:00:00', '');
             INSERT INTO member_classes (member_id, class_id) VALUES (1, 1), (2, 1);
             INSERT INTO subscriptions (member_id, start_date, months, end_date, plan_key, amount, paid_on) VALUES
                (2, '2025-01-01', 1, '2025-02-01', 'public', 1000000, '2025-01-01'),
                (2, '2026-04-05', 1, '2026-05-05', 'public', 1000000, '2026-04-05'),
                (1, '2026-04-06', 2, '2026-06-06', 'vip', 1000000, '2026-04-06');
             INSERT INTO expenses (spent_on, title, category, amount) VALUES
                ('2026-04-10', 'Rent', 'rent', 300000),
                ('2026-03-15', 'Power', 'utilities', 100000);
             INSERT INTO debts (id, member_id, title, amount, incurred_on) VALUES
                (1, 1, 'Old debt', 500000, '2026-01-01'),
                (2, 2, 'New debt', 200000, date('now', 'localtime', '-5 days'));
             INSERT INTO debt_payments (debt_id, member_id, paid_on, amount) VALUES
                (1, 1, date('now', 'localtime'), 100000);
             INSERT INTO income (income_on, title, amount) VALUES ('2026-04-20', 'Water', 50000);
             INSERT INTO products (id, name, category, unit, sale_price, stock_qty, stock_value)
                VALUES (1, 'Water', 'beverage', 'bottle', 10000, 10, 50000);
             INSERT INTO product_sales (id, sold_on, total) VALUES (1, '2026-04-21', 20000);
             INSERT INTO product_sale_items (sale_id, product_id, product_name, quantity, unit_price, line_total, unit_cost, cogs)
                VALUES (1, 1, 'Water', 2, 10000, 20000, 5000, 10000);",
        )
        .unwrap();
        c
    }

    #[test]
    fn business_reports_cover_all_sections() {
        let c = setup();
        let r = build_reports(&c, "2026-04-01", "2026-04-30", "2026-03-01", "2026-03-31").unwrap();

        assert_eq!(r.report.income_total, 2_050_000);
        assert_eq!(r.report.expense_total, 300_000);
        assert_eq!(r.comparison.previous.expense_total, 100_000);

        assert_eq!(r.income_by_class.len(), 1);
        assert_eq!(r.income_by_class[0].name, "Kids");
        assert_eq!(r.income_by_class[0].member_count, 2);
        assert_eq!(r.income_by_class[0].amount, 2_000_000);

        assert_eq!(r.receivables.total, 600_000);
        assert_eq!(r.receivables.count, 2);
        assert_eq!(r.receivables.debtors, 2);
        let aged = r.receivables.items.iter().find(|x| x.debt_id == 1).unwrap();
        assert!(aged.days_old > 60, "{}", aged.days_old);
        assert_eq!(r.receivables.aging[2].amount, 400_000);
        assert_eq!(r.receivables.aging[0].amount, 200_000);

        assert_eq!(r.products.revenue, 20_000);
        assert_eq!(r.products.gross_profit, 10_000);

        assert_eq!(r.expenses.total, 300_000);
        assert_eq!(r.expenses.by_category.len(), 1);
        assert_eq!(r.expenses.months.len(), 6);
        assert_eq!(r.expenses.months[3].amount, 100_000); // 15 March = 24 Esfand
        assert_eq!(r.expenses.months[4].amount, 300_000); // 10 April = 21 Farvardin
        assert_eq!(r.expenses.months[5].amount, 0); // Ordibehesht
        assert_eq!(r.expenses.top[0].title, "Rent");

        assert_eq!(r.cashflow.inflow, 2_070_000);
        assert_eq!(r.cashflow.outflow, 300_000);
        assert_eq!(r.cashflow.months.len(), 6);

        assert_eq!(r.members.new_count, 1);
        assert_eq!(r.members.new_members[0].name, "Ali A");
        assert_eq!(r.members.renewed_count, 1); // Sara
        assert_eq!(r.members.active_count, 3);
        assert_eq!(r.members.inactive_count, 1);
        assert_eq!(r.members.expired_count, 2); // Ali and Sara, both ended before today
    }

    #[test]
    fn bad_ranges_are_rejected() {
        let c = setup();
        assert_eq!(
            build_reports(&c, "2026-04-30", "2026-04-01", "2026-03-01", "2026-03-31")
                .map(|_| ())
                .unwrap_err(),
            "err_expense_date"
        );
        assert_eq!(
            build_reports(&c, "2026-04-01", "2026-04-30", "bad", "2026-03-31")
                .map(|_| ())
                .unwrap_err(),
            "err_expense_date"
        );
    }
}
