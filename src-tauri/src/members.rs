use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::access::{require_manager, require_user};
use crate::AppState;

#[derive(Serialize)]
pub struct Member {
    pub id: i64,
    pub first_name: String,
    pub last_name: String,
    pub phone: String,
    pub active: bool,
    pub checked_in_today: bool,
    pub is_guest: bool,
    /// The day the member was registered ("YYYY-MM-DD", local date).
    pub created_at: String,
    /// Money this member still owes (open debts).
    pub debt_total: i64,
    /// "guest" | "paid" | "ending" | "unpaid" (the same rule as the payment pill).
    pub payment_status: String,
    /// End date of the latest subscription, if any.
    pub end_date: Option<String>,
    /// The class the member is assigned to, if any.
    pub class_id: Option<i64>,
}

#[derive(Deserialize)]
pub struct MemberInput {
    pub first_name: String,
    #[serde(default)]
    pub last_name: String,
    #[serde(default)]
    pub is_guest: bool,
    #[serde(default)]
    pub phone: String,
}

#[derive(Serialize)]
pub struct ExpiringMember {
    pub member_id: i64,
    pub first_name: String,
    pub last_name: String,
    pub phone: String,
    pub end_date: String,
    pub days_left: i64,
}

#[derive(Serialize)]
pub struct DashboardSummary {
    pub total_members: i64,
    pub active_members: i64,
    pub checked_in_today: i64,
    pub expiring: Vec<ExpiringMember>,
    pub today_sales_count: i64,
    pub today_income: i64,
    pub today_other_income: i64,
    pub today_product_sales: i64,
    pub today_product_profit: i64,
    pub today_expenses: i64,
    pub today_net: i64,
}

#[derive(Serialize)]
pub struct CheckIn {
    pub member_id: i64,
    pub first_name: String,
    pub last_name: String,
    pub time: String,
}

#[derive(Serialize)]
pub struct AttendanceRow {
    pub id: i64,
    pub date: String,
    pub time: String,
}

/// One payment made by a member: a subscription, a debt payment, other income or a product sale.
#[derive(Serialize)]
pub struct MemberPaymentRow {
    pub id: i64,
    /// "subscription" | "debt" | "service" | "product".
    pub kind: String,
    pub date: String,
    pub title: String,
    pub plan_key: Option<String>,
    pub months: Option<i64>,
    pub start_date: Option<String>,
    pub end_date: Option<String>,
    pub amount: i64,
    pub voided: bool,
    pub created_by: Option<String>,
}

#[derive(Serialize)]
pub struct MemberHistory {
    pub attendance: Vec<AttendanceRow>,
    pub payments: Vec<MemberPaymentRow>,
    /// Sum of payments that are not voided.
    pub total_paid: i64,
    pub total_attendance: i64,
}

fn err<E: ToString>(e: E) -> String {
    e.to_string()
}

/// Converts Persian (۰-۹) and Arabic (٠-٩) digits to ASCII digits.
pub fn ascii_digits(s: &str) -> String {
    s.chars()
        .map(|c| match c {
            '۰'..='۹' => (b'0' + (c as u32 - '۰' as u32) as u8) as char,
            '٠'..='٩' => (b'0' + (c as u32 - '٠' as u32) as u8) as char,
            other => other,
        })
        .collect()
}

/// Normalizes Arabic/Persian letter variants and whitespace for search comparison.
fn normalize_search(s: &str) -> String {
    ascii_digits(s)
        .chars()
        .map(|c| match c {
            'ي' | 'ى' => 'ی',
            'ك' => 'ک',
            other => other,
        })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

/// Stores phone numbers as ASCII digits with an optional leading "+".
fn clean_phone(raw: &str) -> Result<String, String> {
    let ascii = ascii_digits(raw);
    let trimmed = ascii.trim();
    if trimmed.is_empty() {
        return Ok(String::new());
    }
    let plus = trimmed.starts_with('+');
    let digits: String = trimmed.chars().filter(|c| c.is_ascii_digit()).collect();
    // Reject letters or symbols (anything besides digits, spaces, +, -, parentheses).
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_digit() || matches!(c, '+' | ' ' | '-' | '(' | ')'))
    {
        return Err("err_phone".into());
    }
    if !(5..=15).contains(&digits.len()) {
        return Err("err_phone".into());
    }
    Ok(if plus { format!("+{digits}") } else { digits })
}

/// The first name is required. The last name is optional and stored as "" when empty.
fn clean_name(input: &MemberInput) -> Result<(String, String), String> {
    let first = input.first_name.trim().to_string();
    let last = input.last_name.trim().to_string();
    if first.is_empty() || first.chars().count() > 50 || last.chars().count() > 50 {
        return Err("err_member_name".into());
    }
    Ok((first, last))
}

#[tauri::command]
pub fn list_members(search: Option<String>, state: State<AppState>) -> Result<Vec<Member>, String> {
    require_user(&state)?;
    let conn = state.db.lock().map_err(err)?;
    list_members_inner(&conn, &search.unwrap_or_default())
}

/// Lists members matching the search text, together with what the Members screen needs to
/// show and sort them: payment status, latest end date, assigned class and open debt total.
fn list_members_inner(conn: &Connection, raw: &str) -> Result<Vec<Member>, String> {
    let norm = normalize_search(raw);
    let pattern = format!("%{norm}%");
    let digits_q: String = ascii_digits(raw).chars().filter(|c| c.is_ascii_digit()).collect();
    let phone_pattern = format!("%{digits_q}%");

    let mut stmt = conn
        .prepare(
            "SELECT m.id, m.first_name, m.last_name, m.phone, m.active, m.is_guest,
                    EXISTS (SELECT 1 FROM attendance a
                            WHERE a.member_id = m.id
                              AND date(a.checked_in_at) = date('now', 'localtime')),
                    substr(COALESCE(NULLIF(m.created_at, ''), date('now', 'localtime')), 1, 10),
                    COALESCE((SELECT SUM(d.amount - COALESCE(
                                (SELECT SUM(p.amount) FROM debt_payments p
                                 WHERE p.debt_id = d.id AND p.voided_at IS NULL), 0))
                              FROM debts d WHERE d.member_id = m.id AND d.voided_at IS NULL), 0),
                    x.end_date,
                    julianday(x.end_date) - julianday(date('now', 'localtime')),
                    mc.class_id
             FROM members m
             LEFT JOIN (SELECT member_id, MAX(end_date) AS end_date
                        FROM subscriptions WHERE voided_at IS NULL GROUP BY member_id) x
               ON x.member_id = m.id
             LEFT JOIN member_classes mc ON mc.member_id = m.id
             WHERE REPLACE(REPLACE(m.first_name, 'ي', 'ی'), 'ك', 'ک') LIKE ?1
                OR REPLACE(REPLACE(m.last_name, 'ي', 'ی'), 'ك', 'ک') LIKE ?1
                OR REPLACE(REPLACE(m.first_name || ' ' || m.last_name, 'ي', 'ی'), 'ك', 'ک') LIKE ?1
                OR (?2 != '' AND m.phone LIKE ?3)
             ORDER BY m.last_name, m.first_name",
        )
        .map_err(err)?;

    let rows = stmt
        .query_map(params![pattern, digits_q, phone_pattern], |r| {
            let is_guest = r.get::<_, i64>(5)? == 1;
            let end_date: Option<String> = r.get(9)?;
            let days_left: Option<f64> = r.get(10)?;
            let payment_status = if is_guest {
                "guest"
            } else {
                match days_left {
                    Some(d) if d > 7.0 => "paid",
                    Some(d) if d > 0.0 => "ending",
                    _ => "unpaid",
                }
            }
            .to_string();
            Ok(Member {
                id: r.get(0)?,
                first_name: r.get(1)?,
                last_name: r.get(2)?,
                phone: r.get(3)?,
                active: r.get::<_, i64>(4)? == 1,
                is_guest,
                checked_in_today: r.get::<_, i64>(6)? == 1,
                created_at: r.get(7)?,
                debt_total: r.get(8)?,
                payment_status,
                end_date,
                class_id: r.get(11)?,
            })
        })
        .map_err(err)?;

    let members: Result<Vec<Member>, _> = rows.collect();
    members.map_err(err)
}

#[tauri::command]
pub fn create_member(input: MemberInput, state: State<AppState>) -> Result<i64, String> {
    let user = require_user(&state)?;
    let (first, last) = clean_name(&input)?;
    let phone = clean_phone(&input.phone)?;
    let conn = state.db.lock().map_err(err)?;
    conn.execute(
        "INSERT INTO members (first_name, last_name, is_guest, phone, created_at)
         VALUES (?1, ?2, ?3, ?4, datetime('now', 'localtime'))",
        params![first, last, input.is_guest as i64, phone],
    )
    .map_err(err)?;
    let id = conn.last_insert_rowid();
    let name = format!("{} {}", first, last).trim().to_string();
    crate::audit::log(&conn, user.id, "member_created", &name);
    Ok(id)
}

#[tauri::command]
pub fn update_member(id: i64, input: MemberInput, state: State<AppState>) -> Result<(), String> {
    let user = require_user(&state)?;
    let (first, last) = clean_name(&input)?;
    let phone = clean_phone(&input.phone)?;
    let conn = state.db.lock().map_err(err)?;
    let changed = conn
        .execute(
            "UPDATE members SET first_name = ?1, last_name = ?2, is_guest = ?3, phone = ?4 WHERE id = ?5",
            params![first, last, input.is_guest as i64, phone, id],
        )
        .map_err(err)?;
    if changed == 0 {
        return Err("err_member_not_found".into());
    }
    let name = format!("{} {}", first, last).trim().to_string();
    crate::audit::log(&conn, user.id, "member_updated", &name);
    Ok(())
}

#[tauri::command]
pub fn set_member_active(id: i64, active: bool, state: State<AppState>) -> Result<(), String> {
    let user = require_user(&state)?;
    let conn = state.db.lock().map_err(err)?;
    let changed = conn
        .execute(
            "UPDATE members SET active = ?1 WHERE id = ?2",
            params![if active { 1 } else { 0 }, id],
        )
        .map_err(err)?;
    if changed == 0 {
        return Err("err_member_not_found".into());
    }
    let name: String = conn
        .query_row(
            "SELECT TRIM(COALESCE(first_name, '') || ' ' || COALESCE(last_name, '')) FROM members WHERE id = ?1",
            params![id],
            |r| r.get(0),
        )
        .unwrap_or_default();
    crate::audit::log(
        &conn,
        user.id,
        if active { "member_activated" } else { "member_deactivated" },
        &name,
    );
    Ok(())
}

#[tauri::command]
pub fn check_in(member_id: i64, state: State<AppState>) -> Result<(), String> {
    require_user(&state)?;
    let conn = state.db.lock().map_err(err)?;

    let active: Option<i64> = conn
        .query_row(
            "SELECT active FROM members WHERE id = ?1",
            params![member_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(err)?;
    match active {
        None => return Err("err_member_not_found".into()),
        Some(0) => return Err("err_member_inactive".into()),
        Some(_) => {}
    }

    let already: bool = conn
        .query_row(
            "SELECT EXISTS (SELECT 1 FROM attendance
                            WHERE member_id = ?1
                              AND date(checked_in_at) = date('now', 'localtime'))",
            params![member_id],
            |r| r.get(0),
        )
        .map_err(err)?;
    if already {
        return Err("err_already_checked_in".into());
    }

    conn.execute(
        "INSERT INTO attendance (member_id, checked_in_at)
         VALUES (?1, datetime('now', 'localtime'))",
        params![member_id],
    )
    .map_err(err)?;
    Ok(())
}

/// Checks in several members at once (class attendance). Members that are inactive, missing,
/// or already checked in today are skipped. Returns the number of new check-ins.
#[tauri::command]
pub fn check_in_many(member_ids: Vec<i64>, state: State<AppState>) -> Result<i64, String> {
    require_user(&state)?;
    let mut conn = state.db.lock().map_err(err)?;
    let tx = conn.transaction().map_err(err)?;
    let mut added = 0i64;
    for member_id in member_ids {
        let active: Option<i64> = tx
            .query_row(
                "SELECT active FROM members WHERE id = ?1",
                params![member_id],
                |r| r.get(0),
            )
            .optional()
            .map_err(err)?;
        if active != Some(1) {
            continue;
        }
        let already: bool = tx
            .query_row(
                "SELECT EXISTS (SELECT 1 FROM attendance
                                WHERE member_id = ?1
                                  AND date(checked_in_at) = date('now', 'localtime'))",
                params![member_id],
                |r| r.get(0),
            )
            .map_err(err)?;
        if already {
            continue;
        }
        tx.execute(
            "INSERT INTO attendance (member_id, checked_in_at)
             VALUES (?1, datetime('now', 'localtime'))",
            params![member_id],
        )
        .map_err(err)?;
        added += 1;
    }
    tx.commit().map_err(err)?;
    Ok(added)
}

#[tauri::command]
pub fn list_today_check_ins(state: State<AppState>) -> Result<Vec<CheckIn>, String> {
    require_user(&state)?;
    let conn = state.db.lock().map_err(err)?;
    let mut stmt = conn
        .prepare(
            "SELECT a.member_id, m.first_name, m.last_name, time(a.checked_in_at)
             FROM attendance a
             JOIN members m ON m.id = a.member_id
             WHERE date(a.checked_in_at) = date('now', 'localtime')
             ORDER BY a.checked_in_at DESC",
        )
        .map_err(err)?;
    let rows = stmt
        .query_map([], |r| {
            Ok(CheckIn {
                member_id: r.get(0)?,
                first_name: r.get(1)?,
                last_name: r.get(2)?,
                time: r.get(3)?,
            })
        })
        .map_err(err)?;
    let list: Result<Vec<CheckIn>, _> = rows.collect();
    list.map_err(err)
}

/// Full record of one member: every check-in and every payment (subscriptions, debt payments,
/// other income and product sales), newest first. Voided rows are kept for the record.
fn member_history_inner(conn: &Connection, member_id: i64) -> Result<MemberHistory, String> {
    let exists: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM members WHERE id = ?1",
            params![member_id],
            |r| r.get(0),
        )
        .map_err(err)?;
    if exists == 0 {
        return Err("err_member_not_found".into());
    }

    let attendance: Vec<AttendanceRow> = {
        let mut stmt = conn
            .prepare(
                "SELECT id, date(checked_in_at), time(checked_in_at)
                 FROM attendance WHERE member_id = ?1
                 ORDER BY checked_in_at DESC, id DESC",
            )
            .map_err(err)?;
        let rows = stmt
            .query_map(params![member_id], |r| {
                Ok(AttendanceRow {
                    id: r.get(0)?,
                    date: r.get(1)?,
                    time: r.get(2)?,
                })
            })
            .map_err(err)?;
        rows.collect::<rusqlite::Result<Vec<_>>>().map_err(err)?
    };

    let mut payments: Vec<MemberPaymentRow> = Vec::new();

    {
        let mut stmt = conn
            .prepare(
                "SELECT s.id,
                        COALESCE(NULLIF(s.paid_on, ''), substr(COALESCE(s.created_at, ''), 1, 10), s.start_date),
                        s.plan_key, s.months, s.start_date, s.end_date, s.amount, s.voided_at, u.username
                 FROM subscriptions s LEFT JOIN users u ON u.id = s.created_by
                 WHERE s.member_id = ?1",
            )
            .map_err(err)?;
        let rows = stmt
            .query_map(params![member_id], |r| {
                Ok(MemberPaymentRow {
                    id: r.get(0)?,
                    kind: "subscription".into(),
                    date: r.get(1)?,
                    title: String::new(),
                    plan_key: Some(r.get(2)?),
                    months: Some(r.get(3)?),
                    start_date: Some(r.get(4)?),
                    end_date: Some(r.get(5)?),
                    amount: r.get(6)?,
                    voided: r.get::<_, Option<String>>(7)?.is_some(),
                    created_by: r.get(8)?,
                })
            })
            .map_err(err)?;
        for row in rows {
            payments.push(row.map_err(err)?);
        }
    }

    {
        let mut stmt = conn
            .prepare(
                "SELECT p.id, p.paid_on, d.title, p.amount,
                        CASE WHEN p.voided_at IS NOT NULL OR d.voided_at IS NOT NULL THEN 1 ELSE 0 END,
                        u.username
                 FROM debt_payments p
                 JOIN debts d ON d.id = p.debt_id
                 LEFT JOIN users u ON u.id = p.created_by
                 WHERE p.member_id = ?1",
            )
            .map_err(err)?;
        let rows = stmt
            .query_map(params![member_id], |r| {
                Ok(MemberPaymentRow {
                    id: r.get(0)?,
                    kind: "debt".into(),
                    date: r.get(1)?,
                    title: r.get(2)?,
                    plan_key: None,
                    months: None,
                    start_date: None,
                    end_date: None,
                    amount: r.get(3)?,
                    voided: r.get::<_, i64>(4)? == 1,
                    created_by: r.get(5)?,
                })
            })
            .map_err(err)?;
        for row in rows {
            payments.push(row.map_err(err)?);
        }
    }

    {
        let mut stmt = conn
            .prepare(
                "SELECT i.id, i.income_on, i.title, i.amount, u.username
                 FROM income i LEFT JOIN users u ON u.id = i.created_by
                 WHERE i.member_id = ?1",
            )
            .map_err(err)?;
        let rows = stmt
            .query_map(params![member_id], |r| {
                Ok(MemberPaymentRow {
                    id: r.get(0)?,
                    kind: "service".into(),
                    date: r.get(1)?,
                    title: r.get(2)?,
                    plan_key: None,
                    months: None,
                    start_date: None,
                    end_date: None,
                    amount: r.get(3)?,
                    voided: false,
                    created_by: r.get(4)?,
                })
            })
            .map_err(err)?;
        for row in rows {
            payments.push(row.map_err(err)?);
        }
    }

    {
        let mut stmt = conn
            .prepare(
                "SELECT ps.id, ps.sold_on,
                        COALESCE((SELECT GROUP_CONCAT(psi.product_name || ' ×' || psi.quantity, '، ')
                                  FROM product_sale_items psi WHERE psi.sale_id = ps.id), ''),
                        ps.total, ps.voided_at, u.username
                 FROM product_sales ps LEFT JOIN users u ON u.id = ps.created_by
                 WHERE ps.member_id = ?1",
            )
            .map_err(err)?;
        let rows = stmt
            .query_map(params![member_id], |r| {
                Ok(MemberPaymentRow {
                    id: r.get(0)?,
                    kind: "product".into(),
                    date: r.get(1)?,
                    title: r.get(2)?,
                    plan_key: None,
                    months: None,
                    start_date: None,
                    end_date: None,
                    amount: r.get(3)?,
                    voided: r.get::<_, Option<String>>(4)?.is_some(),
                    created_by: r.get(5)?,
                })
            })
            .map_err(err)?;
        for row in rows {
            payments.push(row.map_err(err)?);
        }
    }

    payments.sort_by(|a, b| {
        b.date
            .cmp(&a.date)
            .then_with(|| a.kind.cmp(&b.kind))
            .then_with(|| b.id.cmp(&a.id))
    });
    let total_paid: i64 = payments.iter().filter(|p| !p.voided).map(|p| p.amount).sum();
    let total_attendance = attendance.len() as i64;

    Ok(MemberHistory {
        attendance,
        payments,
        total_paid,
        total_attendance,
    })
}

/// Full attendance and payment record of one member, for the member profile and printing.
#[tauri::command]
pub fn member_history(member_id: i64, state: State<AppState>) -> Result<MemberHistory, String> {
    require_user(&state)?;
    let conn = state.db.lock().map_err(err)?;
    member_history_inner(&conn, member_id)
}

#[derive(Serialize)]
pub struct DebtAlert {
    pub id: i64,
    pub member_id: i64,
    pub member_name: String,
    pub title: String,
    pub remaining: i64,
    pub incurred_on: String,
    pub days_old: i64,
}

#[derive(Serialize)]
pub struct UnrenewedAlert {
    pub member_id: i64,
    pub member_name: String,
    pub phone: String,
    pub end_date: Option<String>,
    pub days_overdue: i64,
}

#[derive(Serialize)]
pub struct LowStockAlert {
    pub id: i64,
    pub name: String,
    pub stock_qty: i64,
    pub min_stock: i64,
}

#[derive(Serialize)]
pub struct SmartAlerts {
    pub old_debts: Vec<DebtAlert>,
    pub unrenewed: Vec<UnrenewedAlert>,
    pub low_stock: Vec<LowStockAlert>,
}

/// Smart alerts for managers: old unpaid debts (30 days or more), active members with an expired
/// or missing subscription, and active products at or below their minimum stock.
fn smart_alerts_inner(conn: &Connection) -> Result<SmartAlerts, String> {
    let old_debts: Vec<DebtAlert> = {
        let mut stmt = conn
            .prepare(
                "SELECT d.id, d.member_id,
                        TRIM(COALESCE(m.first_name, '') || ' ' || COALESCE(m.last_name, '')),
                        d.title,
                        d.amount - COALESCE((SELECT SUM(p.amount) FROM debt_payments p
                                             WHERE p.debt_id = d.id AND p.voided_at IS NULL), 0),
                        d.incurred_on,
                        CAST(julianday(date('now', 'localtime')) - julianday(d.incurred_on) AS INTEGER) AS days_old
                 FROM debts d JOIN members m ON m.id = d.member_id
                 WHERE d.voided_at IS NULL
                   AND d.amount - COALESCE((SELECT SUM(p.amount) FROM debt_payments p
                                            WHERE p.debt_id = d.id AND p.voided_at IS NULL), 0) > 0
                   AND CAST(julianday(date('now', 'localtime')) - julianday(d.incurred_on) AS INTEGER) >= 30
                 ORDER BY days_old DESC, d.id",
            )
            .map_err(err)?;
        let rows = stmt
            .query_map([], |r| {
                Ok(DebtAlert {
                    id: r.get(0)?,
                    member_id: r.get(1)?,
                    member_name: r.get(2)?,
                    title: r.get(3)?,
                    remaining: r.get(4)?,
                    incurred_on: r.get(5)?,
                    days_old: r.get(6)?,
                })
            })
            .map_err(err)?;
        rows.collect::<rusqlite::Result<Vec<_>>>().map_err(err)?
    };

    let unrenewed: Vec<UnrenewedAlert> = {
        let mut stmt = conn
            .prepare(
                "SELECT m.id, TRIM(COALESCE(m.first_name, '') || ' ' || COALESCE(m.last_name, '')),
                        m.phone, x.end_date,
                        CASE WHEN x.end_date IS NULL THEN 0
                             ELSE CAST(julianday(date('now', 'localtime')) - julianday(x.end_date) AS INTEGER)
                        END
                 FROM members m
                 LEFT JOIN (SELECT member_id, MAX(end_date) AS end_date
                            FROM subscriptions WHERE voided_at IS NULL GROUP BY member_id) x
                   ON x.member_id = m.id
                 WHERE m.active = 1 AND m.is_guest = 0
                   AND (x.end_date IS NULL OR x.end_date < date('now', 'localtime'))
                 ORDER BY (x.end_date IS NULL), x.end_date, m.id
                 LIMIT 100",
            )
            .map_err(err)?;
        let rows = stmt
            .query_map([], |r| {
                Ok(UnrenewedAlert {
                    member_id: r.get(0)?,
                    member_name: r.get(1)?,
                    phone: r.get(2)?,
                    end_date: r.get(3)?,
                    days_overdue: r.get(4)?,
                })
            })
            .map_err(err)?;
        rows.collect::<rusqlite::Result<Vec<_>>>().map_err(err)?
    };

    let low_stock: Vec<LowStockAlert> = {
        let mut stmt = conn
            .prepare(
                "SELECT id, name, stock_qty, min_stock FROM products
                 WHERE active = 1 AND stock_qty <= min_stock
                 ORDER BY (min_stock - stock_qty) DESC, name LIMIT 100",
            )
            .map_err(err)?;
        let rows = stmt
            .query_map([], |r| {
                Ok(LowStockAlert {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    stock_qty: r.get(2)?,
                    min_stock: r.get(3)?,
                })
            })
            .map_err(err)?;
        rows.collect::<rusqlite::Result<Vec<_>>>().map_err(err)?
    };

    Ok(SmartAlerts {
        old_debts,
        unrenewed,
        low_stock,
    })
}

/// Dashboard alert list for managers. Manager only.
#[tauri::command]
pub fn smart_alerts(state: State<AppState>) -> Result<SmartAlerts, String> {
    require_manager(&state)?;
    let conn = state.db.lock().map_err(err)?;
    smart_alerts_inner(&conn)
}

/// Summary for the Dashboard: counts, expiring memberships (for follow-up calls), and today's totals.
#[tauri::command]
pub fn dashboard_summary(days: Option<i64>, state: State<AppState>) -> Result<DashboardSummary, String> {
    let user = require_user(&state)?;
    let days = days.unwrap_or(7).clamp(1, 90);
    let modifier = format!("+{days} days");
    let conn = state.db.lock().map_err(err)?;

    let total_members: i64 = conn
        .query_row("SELECT COUNT(*) FROM members", [], |r| r.get(0))
        .map_err(err)?;
    let active_members: i64 = conn
        .query_row("SELECT COUNT(*) FROM members WHERE active = 1", [], |r| r.get(0))
        .map_err(err)?;
    let checked_in_today: i64 = conn
        .query_row(
            "SELECT COUNT(DISTINCT member_id) FROM attendance
             WHERE date(checked_in_at) = date('now', 'localtime')",
            [],
            |r| r.get(0),
        )
        .map_err(err)?;
    let today: String = conn
        .query_row("SELECT date('now', 'localtime')", [], |r| r.get(0))
        .map_err(err)?;

    let mut stmt = conn
        .prepare(
            "SELECT m.id, m.first_name, m.last_name, m.phone, x.end_date,
                    CAST(julianday(x.end_date) - julianday(date('now', 'localtime')) AS INTEGER)
             FROM members m
             JOIN (SELECT member_id, MAX(end_date) AS end_date
                   FROM subscriptions WHERE voided_at IS NULL GROUP BY member_id) x
               ON x.member_id = m.id
             WHERE m.is_guest = 0 AND m.active = 1
               AND x.end_date > date('now', 'localtime')
               AND x.end_date <= date('now', 'localtime', ?1)
             ORDER BY x.end_date ASC, m.last_name, m.first_name",
        )
        .map_err(err)?;
    let rows = stmt
        .query_map(params![modifier], |r| {
            Ok(ExpiringMember {
                member_id: r.get(0)?,
                first_name: r.get(1)?,
                last_name: r.get(2)?,
                phone: r.get(3)?,
                end_date: r.get(4)?,
                days_left: r.get(5)?,
            })
        })
        .map_err(err)?;
    let expiring: Vec<ExpiringMember> = rows
        .collect::<Result<Vec<_>, _>>()
        .map_err(err)?;

    // Financial figures are only returned to managers (the same rule as the Finance screen).
    let (sales, income, other, product_sales, product_profit, expenses, net) =
        if user.role == "owner" || user.role == "manager" {
            let rep = crate::finance::build_report(&conn, &today, &today)?;
            (
                rep.sales_count,
                rep.income_total,
                rep.other_income_total,
                rep.product_sales_total,
                rep.product_profit_total,
                rep.expense_total,
                rep.net,
            )
        } else {
            (0, 0, 0, 0, 0, 0, 0)
        };

    Ok(DashboardSummary {
        total_members,
        active_members,
        checked_in_today,
        expiring,
        today_sales_count: sales,
        today_income: income,
        today_other_income: other,
        today_product_sales: product_sales,
        today_product_profit: product_profit,
        today_expenses: expenses,
        today_net: net,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn input(first: &str, last: &str) -> MemberInput {
        MemberInput {
            first_name: first.into(),
            last_name: last.into(),
            is_guest: false,
            phone: String::new(),
        }
    }

    #[test]
    fn first_name_only_is_enough() {
        assert_eq!(clean_name(&input("  Ali ", "")).unwrap(), ("Ali".to_string(), "".to_string()));
        assert_eq!(clean_name(&input("Ali", "   ")).unwrap().1, "");
    }

    #[test]
    fn first_name_is_required_and_lengths_are_limited() {
        assert!(clean_name(&input("", "Rezaei")).is_err());
        assert!(clean_name(&input("   ", "")).is_err());
        assert!(clean_name(&input(&"a".repeat(51), "")).is_err());
        assert!(clean_name(&input("Ali", &"b".repeat(51))).is_err());
        assert!(clean_name(&input(&"a".repeat(50), &"b".repeat(50))).is_ok());
    }

    #[test]
    fn missing_last_name_in_json_is_accepted() {
        let parsed: MemberInput = serde_json::from_str(r#"{"first_name":"Ali"}"#).unwrap();
        assert_eq!(parsed.last_name, "");
        assert!(!parsed.is_guest);
        assert_eq!(parsed.phone, "");
    }

    #[test]
    fn phone_accepts_persian_digits_and_rejects_invalid_numbers() {
        assert_eq!(clean_phone("۰۹۱۲ ۳۴۵ ۶۷۸۹").unwrap(), "09123456789");
        assert_eq!(clean_phone("+98-912-345-6789").unwrap(), "+989123456789");
        assert_eq!(clean_phone("  ").unwrap(), "");
        assert!(clean_phone("123").is_err());
        assert!(clean_phone("0912abc3456789").is_err());
        assert!(clean_phone("091234567890123456789").is_err());
    }

    #[test]
    fn search_normalization_matches_arabic_variants_and_cleans_spaces() {
        assert_eq!(normalize_search("  كاريم   يوسف "), "کاریم یوسف");
        assert_eq!(normalize_search("يحيي"), "یحیی");
        assert_eq!(ascii_digits("۰۹۱۲"), "0912");
    }

    #[test]
    fn list_members_includes_payment_status_class_and_debt() {
        let c = Connection::open_in_memory().unwrap();
        crate::db::init(&c).unwrap();
        c.execute_batch(
            "INSERT INTO members (id, first_name, last_name, is_guest) VALUES
                (1, 'Paid', 'P', 0), (2, 'Ending', 'E', 0), (3, 'Unpaid', 'U', 0), (4, 'Guest', 'G', 1);
             INSERT INTO classes (id, name, weekday, start_time, duration_minutes)
                VALUES (1, 'Karate', 1, '18:00', 60);
             INSERT INTO member_classes (member_id, class_id) VALUES (1, 1);
             INSERT INTO subscriptions (member_id, start_date, months, end_date, plan_key, amount, paid_on) VALUES
                (1, date('now','localtime','-40 days'), 2, date('now','localtime','+20 days'), 'public', 4000000, date('now','localtime','-40 days')),
                (2, date('now','localtime','-30 days'), 1, date('now','localtime','+3 days'),  'public', 2000000, date('now','localtime','-30 days')),
                (3, date('now','localtime','-40 days'), 1, date('now','localtime','-10 days'), 'public', 2000000, date('now','localtime','-40 days'));
             INSERT INTO debts (member_id, title, amount, incurred_on)
                VALUES (3, 'Unpaid', 500000, date('now','localtime'));",
        )
        .unwrap();

        let rows = list_members_inner(&c, "").unwrap();
        let find = |name: &str| rows.iter().find(|m| m.first_name == name).unwrap();

        let paid = find("Paid");
        assert_eq!(paid.payment_status, "paid");
        assert_eq!(paid.class_id, Some(1));
        assert!(paid.end_date.is_some());
        assert_eq!(paid.debt_total, 0);

        assert_eq!(find("Ending").payment_status, "ending");
        let unpaid = find("Unpaid");
        assert_eq!(unpaid.payment_status, "unpaid");
        assert_eq!(unpaid.debt_total, 500000);
        assert_eq!(unpaid.class_id, None);

        let guest = find("Guest");
        assert_eq!(guest.payment_status, "guest");
        assert_eq!(guest.class_id, None);
        assert_eq!(guest.end_date, None);

        // Searching still works and keeps the extra fields.
        let found = list_members_inner(&c, "unp").unwrap();
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].payment_status, "unpaid");
    }

    #[test]
    fn member_history_collects_attendance_and_every_payment() {
        let c = Connection::open_in_memory().unwrap();
        crate::db::init(&c).unwrap();
        c.execute_batch(
            "INSERT INTO members (id, first_name, last_name, is_guest) VALUES (1, 'Ali', 'R', 0);
             INSERT INTO users (id, username, password_hash, role) VALUES (1, 'boss', 'x', 'owner');
             INSERT INTO attendance (member_id, checked_in_at) VALUES
                (1, '2026-05-01 18:00:00'), (1, '2026-05-02 19:30:00');
             INSERT INTO subscriptions (member_id, start_date, months, end_date, plan_key, amount, created_at, created_by, paid_on, voided_at)
                VALUES (1, '2026-05-01', 1, '2026-06-01', 'public', 2000000, '2026-05-01', 1, '2026-05-01', NULL),
                       (1, '2026-06-01', 1, '2026-07-01', 'public', 2000000, '2026-06-01', 1, '2026-06-01', '2026-06-02');
             INSERT INTO debts (id, member_id, title, amount, incurred_on) VALUES (1, 1, 'Old debt', 500000, '2026-05-03');
             INSERT INTO debt_payments (id, debt_id, member_id, paid_on, amount, created_by, voided_at)
                VALUES (1, 1, 1, '2026-05-03', 200000, 1, NULL), (2, 1, 1, '2026-05-04', 100000, 1, '2026-05-05');
             INSERT INTO income (id, income_on, title, member_id, quantity, amount, created_by)
                VALUES (1, '2026-05-06', 'Towel', 1, 1, 150000, 1);
             INSERT INTO products (id, name, sale_price, stock_qty, stock_value) VALUES (1, 'Water', 50000, 10, 20000);
             INSERT INTO product_sales (id, sold_on, member_id, total, created_by) VALUES (1, '2026-05-07', 1, 100000, 1);
             INSERT INTO product_sale_items (sale_id, product_id, product_name, quantity, unit_price, line_total)
                VALUES (1, 1, 'Water', 2, 50000, 100000);",
        )
        .unwrap();

        let h = member_history_inner(&c, 1).unwrap();
        assert_eq!(h.total_attendance, 2);
        assert_eq!(h.attendance[0].date, "2026-05-02");
        assert_eq!(h.attendance[0].time, "19:30:00");
        assert_eq!(h.payments.len(), 6);
        let kinds: Vec<&str> = h.payments.iter().map(|p| p.kind.as_str()).collect();
        assert_eq!(kinds.iter().filter(|k| **k == "subscription").count(), 2);
        assert_eq!(kinds.iter().filter(|k| **k == "debt").count(), 2);
        assert!(kinds.contains(&"service"));
        assert!(kinds.contains(&"product"));
        // Voided subscription and voided debt payment are kept but not counted in the total.
        assert_eq!(h.total_paid, 2_000_000 + 200_000 + 150_000 + 100_000);
        let product = h.payments.iter().find(|p| p.kind == "product").unwrap();
        assert_eq!(product.title, "Water ×2");
        assert_eq!(h.payments[0].date, "2026-06-01");
        assert!(h.payments.windows(2).all(|w| w[0].date >= w[1].date));
        assert_eq!(member_history_inner(&c, 999).err().unwrap(), "err_member_not_found");
    }

    #[test]
    fn smart_alerts_find_old_debts_unrenewed_members_and_low_stock() {
        let c = Connection::open_in_memory().unwrap();
        crate::db::init(&c).unwrap();
        c.execute_batch(
            "INSERT INTO members (id, first_name, last_name, active, is_guest) VALUES
                (1, 'Old', 'Debt', 1, 0), (2, 'No', 'Renew', 1, 0), (3, 'Fresh', 'Paid', 1, 0), (4, 'Guest', 'G', 1, 1);
             INSERT INTO debts (id, member_id, title, amount, incurred_on)
                VALUES (1, 1, 'Unpaid', 500000, date('now','localtime','-40 days'));
             INSERT INTO debt_payments (debt_id, member_id, paid_on, amount) VALUES (1, 1, date('now','localtime','-10 days'), 200000);
             INSERT INTO subscriptions (member_id, start_date, months, end_date, plan_key, amount, paid_on)
                VALUES (3, date('now','localtime','-10 days'), 1, date('now','localtime','+20 days'), 'public', 2000000, date('now','localtime','-10 days'));
             INSERT INTO products (id, name, sale_price, active, stock_qty, min_stock) VALUES
                (1, 'Water', 10000, 1, 2, 3), (2, 'Towel', 100000, 1, 10, 2), (3, 'Old', 5000, 0, 0, 5);",
        )
        .unwrap();
        let a = smart_alerts_inner(&c).unwrap();
        assert_eq!(a.old_debts.len(), 1);
        assert_eq!(a.old_debts[0].remaining, 300000);
        assert!(a.old_debts[0].days_old >= 30);
        let unrenewed: Vec<i64> = a.unrenewed.iter().map(|m| m.member_id).collect();
        assert!(unrenewed.contains(&2) && !unrenewed.contains(&3) && !unrenewed.contains(&4));
        assert_eq!(a.low_stock.len(), 1);
        assert_eq!(a.low_stock[0].name, "Water");
    }
}
