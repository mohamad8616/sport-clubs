//! Product sales and inventory: a small perpetual-inventory system for drinks, sportswear,
//! sports equipment and similar goods sold at the club.
//!
//! Accounting rules used here:
//! - Wholesale purchases increase stock and inventory value (an asset). They are not expenses.
//!   Freight and other directly attributable purchase costs are capitalised into inventory cost
//!   and allocated across the purchased lines in proportion to their value (or quantity when the
//!   goods are free).
//! - Each sale reduces stock and recognises Cost of Goods Sold (COGS) with the moving weighted
//!   average cost method. Inventory value is kept in exact integer tomans: the last units of a
//!   product always take the exact remaining value, so rounding never drifts.
//! - Sales revenue is recorded net of the invoice discount. When reporting profit by product,
//!   the discount is allocated across the lines in proportion to their value.
//! - Voiding a sale or a purchase reverses its stock movement. After every change the whole
//!   inventory ledger is replayed in date order (purchases before sales on the same day), so
//!   stock, valuation and COGS stay consistent even for backdated entries. A purchase cannot be
//!   voided when later sales would no longer have enough stock.
//! - Cost and profit figures are only returned to managers, like the rest of the accounting.

use std::collections::HashMap;

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::access::{require_manager, require_user};
use crate::finance::valid_date;
use crate::AppState;

const CATEGORIES: [&str; 5] = ["beverage", "sportswear", "equipment", "supplement", "other"];
const MAX_AMOUNT: i64 = 1_000_000_000_000;
const MAX_QTY: i64 = 1_000_000;
const MAX_LINES: usize = 200;

fn err<E: ToString>(e: E) -> String {
    e.to_string()
}

fn is_manager(role: &str) -> bool {
    role == "owner" || role == "manager"
}

/// Rounded division used for display of per-unit costs (never used to move money).
fn round_div(value: i64, qty: i64) -> i64 {
    if qty <= 0 {
        return 0;
    }
    (((value as i128) + (qty as i128) / 2) / (qty as i128)) as i64
}

/// Pro-rata integer allocation of `extra` across `bases`, exact to the last toman.
/// Uses cumulative rounding so the parts always add up to `extra`.
fn allocate_extra(extra: i64, bases: &[i64]) -> Vec<i64> {
    let total: i64 = bases.iter().sum();
    let mut out = Vec::with_capacity(bases.len());
    if extra <= 0 || total <= 0 {
        out.resize(bases.len(), 0);
        return out;
    }
    let mut cum: i64 = 0;
    let mut allocated: i64 = 0;
    for &b in bases {
        cum += b;
        let target = ((extra as i128 * cum as i128) / total as i128) as i64;
        out.push(target - allocated);
        allocated = target;
    }
    out
}

// ===================== Products (catalogue) =====================

#[derive(Serialize)]
pub struct Product {
    pub id: i64,
    pub name: String,
    pub category: String,
    pub unit: String,
    pub barcode: String,
    pub sale_price: i64,
    pub min_stock: i64,
    pub stock_qty: i64,
    /// Moving average cost per unit (rounded for display). Managers only.
    pub avg_cost: Option<i64>,
    /// Inventory value at cost. Managers only.
    pub stock_value: Option<i64>,
    pub active: bool,
    pub low_stock: bool,
}

#[derive(Deserialize)]
pub struct ProductInput {
    pub name: String,
    pub category: String,
    pub unit: String,
    #[serde(default)]
    pub barcode: String,
    pub sale_price: i64,
    #[serde(default)]
    pub min_stock: i64,
}

pub struct CleanProduct {
    pub name: String,
    pub category: String,
    pub unit: String,
    pub barcode: String,
    pub sale_price: i64,
    pub min_stock: i64,
}

pub fn clean_product(input: &ProductInput) -> Result<CleanProduct, String> {
    let name = input.name.trim().to_string();
    if name.is_empty() || name.chars().count() > 80 {
        return Err("err_product_name".into());
    }
    if !CATEGORIES.contains(&input.category.as_str()) {
        return Err("err_product_category".into());
    }
    let unit = input.unit.trim().to_string();
    if unit.chars().count() > 20 {
        return Err("err_product_unit".into());
    }
    let barcode = input.barcode.trim().to_string();
    if barcode.chars().count() > 40 {
        return Err("err_product_barcode".into());
    }
    if !(0..=MAX_AMOUNT).contains(&input.sale_price) {
        return Err("err_product_price".into());
    }
    if !(0..=MAX_QTY).contains(&input.min_stock) {
        return Err("err_product_min_stock".into());
    }
    Ok(CleanProduct {
        name,
        category: input.category.clone(),
        unit,
        barcode,
        sale_price: input.sale_price,
        min_stock: input.min_stock,
    })
}

fn product_row(r: &rusqlite::Row<'_>, manager: bool) -> rusqlite::Result<Product> {
    let stock_qty: i64 = r.get(7)?;
    let stock_value: i64 = r.get(8)?;
    let active: i64 = r.get(9)?;
    let min_stock: i64 = r.get(6)?;
    Ok(Product {
        id: r.get(0)?,
        name: r.get(1)?,
        category: r.get(2)?,
        unit: r.get(3)?,
        barcode: r.get(4)?,
        sale_price: r.get(5)?,
        min_stock,
        stock_qty,
        avg_cost: if manager { Some(round_div(stock_value, stock_qty)) } else { None },
        stock_value: if manager { Some(stock_value) } else { None },
        active: active == 1,
        low_stock: active == 1 && stock_qty <= min_stock,
    })
}

pub fn list_products_inner(conn: &Connection, manager: bool) -> Result<Vec<Product>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, name, category, unit, barcode, sale_price, min_stock,
                    stock_qty, stock_value, active
             FROM products ORDER BY active DESC, name COLLATE NOCASE, id",
        )
        .map_err(err)?;
    let rows = stmt
        .query_map([], |r| product_row(r, manager))
        .map_err(err)?;
    let out: rusqlite::Result<Vec<Product>> = rows.collect();
    out.map_err(err)
}

pub fn create_product_inner(conn: &Connection, input: &ProductInput) -> Result<i64, String> {
    let p = clean_product(input)?;
    conn.execute(
        "INSERT INTO products (name, category, unit, barcode, sale_price, min_stock, active)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1)",
        params![p.name, p.category, p.unit, p.barcode, p.sale_price, p.min_stock],
    )
    .map_err(err)?;
    Ok(conn.last_insert_rowid())
}

pub fn update_product_inner(conn: &Connection, id: i64, input: &ProductInput) -> Result<(), String> {
    let p = clean_product(input)?;
    let changed = conn
        .execute(
            "UPDATE products
             SET name = ?1, category = ?2, unit = ?3, barcode = ?4, sale_price = ?5, min_stock = ?6
             WHERE id = ?7",
            params![p.name, p.category, p.unit, p.barcode, p.sale_price, p.min_stock, id],
        )
        .map_err(err)?;
    if changed == 0 {
        return Err("err_product_not_found".into());
    }
    Ok(())
}

pub fn set_product_active_inner(conn: &Connection, id: i64, active: bool) -> Result<(), String> {
    let changed = conn
        .execute(
            "UPDATE products SET active = ?1 WHERE id = ?2",
            params![if active { 1 } else { 0 }, id],
        )
        .map_err(err)?;
    if changed == 0 {
        return Err("err_product_not_found".into());
    }
    Ok(())
}

/// A product that may be bought or sold must exist and not be hidden.
fn product_for_trade(conn: &Connection, product_id: i64) -> Result<String, String> {
    let row: Option<(String, i64)> = conn
        .query_row(
            "SELECT name, active FROM products WHERE id = ?1",
            params![product_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(err)?;
    match row {
        None => Err("err_product_not_found".into()),
        Some((_, 0)) => Err("err_product_inactive".into()),
        Some((name, _)) => Ok(name),
    }
}

// ===================== Wholesale purchases =====================

#[derive(Deserialize)]
pub struct PurchaseItemInput {
    pub product_id: i64,
    pub quantity: i64,
    pub unit_cost: i64,
}

#[derive(Deserialize)]
pub struct PurchaseInput {
    pub purchased_on: String,
    #[serde(default)]
    pub supplier: String,
    #[serde(default)]
    pub reference: String,
    #[serde(default)]
    pub extra_cost: i64,
    #[serde(default)]
    pub note: String,
    pub items: Vec<PurchaseItemInput>,
}

#[derive(Serialize)]
pub struct PurchaseItemView {
    pub id: i64,
    pub product_id: i64,
    pub product_name: String,
    pub quantity: i64,
    pub unit_cost: i64,
    pub extra_alloc: i64,
    pub line_total: i64,
}

#[derive(Serialize)]
pub struct PurchaseRow {
    pub id: i64,
    pub purchased_on: String,
    pub supplier: String,
    pub reference: String,
    pub extra_cost: i64,
    pub note: String,
    pub items_total: i64,
    pub total_cost: i64,
    pub created_by: Option<String>,
    pub voided: bool,
    pub items: Vec<PurchaseItemView>,
}

struct CleanPurchaseItem {
    product_id: i64,
    product_name: String,
    quantity: i64,
    unit_cost: i64,
    subtotal: i64,
    extra_alloc: i64,
    line_total: i64,
}

fn clean_purchase(conn: &Connection, input: &PurchaseInput) -> Result<(Vec<CleanPurchaseItem>, i64, i64), String> {
    if !valid_date(&input.purchased_on) {
        return Err("err_expense_date".into());
    }
    if input.supplier.trim().chars().count() > 100 {
        return Err("err_purchase_supplier".into());
    }
    if input.reference.trim().chars().count() > 60 {
        return Err("err_purchase_reference".into());
    }
    if input.note.trim().chars().count() > 200 {
        return Err("err_purchase_note".into());
    }
    if !(0..=MAX_AMOUNT).contains(&input.extra_cost) {
        return Err("err_purchase_extra".into());
    }
    if input.items.is_empty() || input.items.len() > MAX_LINES {
        return Err("err_purchase_items".into());
    }

    let mut items: Vec<CleanPurchaseItem> = Vec::with_capacity(input.items.len());
    for raw in &input.items {
        if !(1..=MAX_QTY).contains(&raw.quantity) {
            return Err("err_product_quantity".into());
        }
        if !(0..=MAX_AMOUNT).contains(&raw.unit_cost) {
            return Err("err_product_cost".into());
        }
        let name = product_for_trade(conn, raw.product_id)?;
        let subtotal = raw
            .quantity
            .checked_mul(raw.unit_cost)
            .filter(|v| *v <= MAX_AMOUNT)
            .ok_or_else(|| "err_product_cost".to_string())?;
        items.push(CleanPurchaseItem {
            product_id: raw.product_id,
            product_name: name,
            quantity: raw.quantity,
            unit_cost: raw.unit_cost,
            subtotal,
            extra_alloc: 0,
            line_total: subtotal,
        });
    }

    let items_total = items
        .iter()
        .try_fold(0i64, |acc, it| acc.checked_add(it.subtotal))
        .filter(|v| *v <= MAX_AMOUNT)
        .ok_or_else(|| "err_purchase_total".to_string())?;

    // Capitalise freight/other purchase costs into the cost of the goods.
    if input.extra_cost > 0 {
        let by_value: i64 = items_total;
        let bases: Vec<i64> = if by_value > 0 {
            items.iter().map(|it| it.subtotal).collect()
        } else {
            items.iter().map(|it| it.quantity).collect()
        };
        let allocs = allocate_extra(input.extra_cost, &bases);
        for (it, alloc) in items.iter_mut().zip(allocs) {
            it.extra_alloc = alloc;
            it.line_total = it
                .subtotal
                .checked_add(alloc)
                .filter(|v| *v <= MAX_AMOUNT)
                .ok_or_else(|| "err_purchase_total".to_string())?;
        }
    }

    let total_cost = items_total
        .checked_add(input.extra_cost)
        .filter(|v| *v <= MAX_AMOUNT)
        .ok_or_else(|| "err_purchase_total".to_string())?;
    Ok((items, items_total, total_cost))
}

pub fn add_purchase_inner(conn: &Connection, input: &PurchaseInput, user_id: i64) -> Result<i64, String> {
    let (items, items_total, total_cost) = clean_purchase(conn, input)?;
    let tx = conn.unchecked_transaction().map_err(err)?;
    tx.execute(
        "INSERT INTO product_purchases
            (purchased_on, supplier, reference, extra_cost, note, items_total, total_cost, created_by)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![
            input.purchased_on,
            input.supplier.trim(),
            input.reference.trim(),
            input.extra_cost,
            input.note.trim(),
            items_total,
            total_cost,
            user_id
        ],
    )
    .map_err(err)?;
    let purchase_id = tx.last_insert_rowid();
    {
        let mut stmt = tx
            .prepare(
                "INSERT INTO product_purchase_items
                    (purchase_id, product_id, product_name, quantity, unit_cost, extra_alloc, line_total)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            )
            .map_err(err)?;
        for it in &items {
            stmt.execute(params![
                purchase_id,
                it.product_id,
                it.product_name,
                it.quantity,
                it.unit_cost,
                it.extra_alloc,
                it.line_total
            ])
            .map_err(err)?;
        }
    }
    rebuild_inventory(&tx)?;
    tx.commit().map_err(err)?;
    Ok(purchase_id)
}

pub fn void_purchase_inner(conn: &Connection, id: i64, user_id: i64) -> Result<(), String> {
    let tx = conn.unchecked_transaction().map_err(err)?;
    let row: Option<Option<String>> = tx
        .query_row(
            "SELECT voided_at FROM product_purchases WHERE id = ?1",
            params![id],
            |r| r.get(0),
        )
        .optional()
        .map_err(err)?;
    match row {
        None => return Err("err_purchase_not_found".into()),
        Some(Some(_)) => return Err("err_purchase_voided".into()),
        Some(None) => {}
    }
    tx.execute(
        "UPDATE product_purchases SET voided_at = datetime('now', 'localtime'), voided_by = ?1 WHERE id = ?2",
        params![user_id, id],
    )
    .map_err(err)?;
    if let Err(e) = rebuild_inventory(&tx) {
        return Err(if e == "err_insufficient_stock" {
            "err_purchase_void_stock".into()
        } else {
            e
        });
    }
    tx.commit().map_err(err)?;
    Ok(())
}

pub fn list_purchases_inner(conn: &Connection, from: &str, to: &str) -> Result<Vec<PurchaseRow>, String> {
    if !valid_date(from) || !valid_date(to) || from > to {
        return Err("err_expense_date".into());
    }
    let mut base: Vec<PurchaseRow> = Vec::new();
    {
        let mut stmt = conn
            .prepare(
                "SELECT p.id, p.purchased_on, p.supplier, p.reference, p.extra_cost, p.note,
                        p.items_total, p.total_cost, u.username, p.voided_at
                 FROM product_purchases p
                 LEFT JOIN users u ON u.id = p.created_by
                 WHERE p.purchased_on BETWEEN ?1 AND ?2
                 ORDER BY p.purchased_on DESC, p.id DESC",
            )
            .map_err(err)?;
        let rows = stmt
            .query_map(params![from, to], |r| {
                Ok(PurchaseRow {
                    id: r.get(0)?,
                    purchased_on: r.get(1)?,
                    supplier: r.get(2)?,
                    reference: r.get(3)?,
                    extra_cost: r.get(4)?,
                    note: r.get(5)?,
                    items_total: r.get(6)?,
                    total_cost: r.get(7)?,
                    created_by: r.get(8)?,
                    voided: r.get::<_, Option<String>>(9)?.is_some(),
                    items: Vec::new(),
                })
            })
            .map_err(err)?;
        for row in rows {
            base.push(row.map_err(err)?);
        }
    }
    let mut items_stmt = conn
        .prepare(
            "SELECT id, product_id, product_name, quantity, unit_cost, extra_alloc, line_total
             FROM product_purchase_items WHERE purchase_id = ?1 ORDER BY id",
        )
        .map_err(err)?;
    for p in base.iter_mut() {
        let pid = p.id;
        let items = items_stmt
            .query_map(params![pid], |r| {
                Ok(PurchaseItemView {
                    id: r.get(0)?,
                    product_id: r.get(1)?,
                    product_name: r.get(2)?,
                    quantity: r.get(3)?,
                    unit_cost: r.get(4)?,
                    extra_alloc: r.get(5)?,
                    line_total: r.get(6)?,
                })
            })
            .map_err(err)?;
        for it in items {
            p.items.push(it.map_err(err)?);
        }
    }
    Ok(base)
}

// ===================== Product sales =====================

#[derive(Deserialize)]
pub struct SaleItemInput {
    pub product_id: i64,
    pub quantity: i64,
    pub unit_price: i64,
}

#[derive(Deserialize)]
pub struct SaleInput {
    pub sold_on: String,
    #[serde(default)]
    pub member_id: Option<i64>,
    #[serde(default)]
    pub customer_name: String,
    #[serde(default)]
    pub discount: i64,
    #[serde(default)]
    pub note: String,
    pub items: Vec<SaleItemInput>,
}

#[derive(Serialize)]
pub struct SaleItemView {
    pub id: i64,
    pub product_id: i64,
    pub product_name: String,
    pub quantity: i64,
    pub unit_price: i64,
    pub line_total: i64,
    /// Average unit cost recognised at the time of sale. Managers only.
    pub unit_cost: Option<i64>,
    /// Exact cost of goods sold for this line. Managers only.
    pub cogs: Option<i64>,
}

#[derive(Serialize)]
pub struct SaleRow {
    pub id: i64,
    pub sold_on: String,
    pub member: Option<String>,
    pub customer_name: String,
    pub subtotal: i64,
    pub discount: i64,
    pub total: i64,
    pub note: String,
    pub created_by: Option<String>,
    pub voided: bool,
    /// Total cost of goods sold for this sale. Managers only.
    pub cogs: Option<i64>,
    /// Gross profit (total - cogs). Managers only.
    pub profit: Option<i64>,
    pub items: Vec<SaleItemView>,
}

struct CleanSaleItem {
    product_id: i64,
    product_name: String,
    quantity: i64,
    unit_price: i64,
    line_total: i64,
}

fn clean_sale(conn: &Connection, input: &SaleInput) -> Result<(Vec<CleanSaleItem>, i64, i64), String> {
    if !valid_date(&input.sold_on) {
        return Err("err_expense_date".into());
    }
    if input.customer_name.trim().chars().count() > 100 {
        return Err("err_sale_customer".into());
    }
    if input.note.trim().chars().count() > 200 {
        return Err("err_sale_note".into());
    }
    if let Some(mid) = input.member_id {
        let found: i64 = conn
            .query_row("SELECT COUNT(*) FROM members WHERE id = ?1", params![mid], |r| r.get(0))
            .map_err(err)?;
        if found == 0 {
            return Err("err_member_not_found".into());
        }
    }
    if input.items.is_empty() || input.items.len() > MAX_LINES {
        return Err("err_sale_items".into());
    }

    let mut items: Vec<CleanSaleItem> = Vec::with_capacity(input.items.len());
    for raw in &input.items {
        if !(1..=MAX_QTY).contains(&raw.quantity) {
            return Err("err_product_quantity".into());
        }
        if !(0..=MAX_AMOUNT).contains(&raw.unit_price) {
            return Err("err_sale_price".into());
        }
        let name = product_for_trade(conn, raw.product_id)?;
        let line_total = raw
            .quantity
            .checked_mul(raw.unit_price)
            .filter(|v| *v <= MAX_AMOUNT)
            .ok_or_else(|| "err_sale_price".to_string())?;
        items.push(CleanSaleItem {
            product_id: raw.product_id,
            product_name: name,
            quantity: raw.quantity,
            unit_price: raw.unit_price,
            line_total,
        });
    }

    let subtotal = items
        .iter()
        .try_fold(0i64, |acc, it| acc.checked_add(it.line_total))
        .filter(|v| *v <= MAX_AMOUNT)
        .ok_or_else(|| "err_amount".to_string())?;
    if input.discount < 0 || input.discount > subtotal || input.discount > MAX_AMOUNT {
        return Err("err_sale_discount".into());
    }
    Ok((items, subtotal, subtotal - input.discount))
}

pub fn add_sale_inner(conn: &Connection, input: &SaleInput, user_id: i64) -> Result<i64, String> {
    let (items, subtotal, total) = clean_sale(conn, input)?;
    let tx = conn.unchecked_transaction().map_err(err)?;
    tx.execute(
        "INSERT INTO product_sales
            (sold_on, member_id, customer_name, subtotal, discount, total, note, created_by)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![
            input.sold_on,
            input.member_id,
            input.customer_name.trim(),
            subtotal,
            input.discount,
            total,
            input.note.trim(),
            user_id
        ],
    )
    .map_err(err)?;
    let sale_id = tx.last_insert_rowid();
    {
        let mut stmt = tx
            .prepare(
                "INSERT INTO product_sale_items
                    (sale_id, product_id, product_name, quantity, unit_price, line_total)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            )
            .map_err(err)?;
        for it in &items {
            stmt.execute(params![
                sale_id,
                it.product_id,
                it.product_name,
                it.quantity,
                it.unit_price,
                it.line_total
            ])
            .map_err(err)?;
        }
    }
    // Replaying the ledger fills in COGS and rejects a sale that lacks stock on that date.
    rebuild_inventory(&tx)?;
    tx.commit().map_err(err)?;
    Ok(sale_id)
}

pub fn void_sale_inner(conn: &Connection, id: i64, user_id: i64) -> Result<(), String> {
    let tx = conn.unchecked_transaction().map_err(err)?;
    let row: Option<Option<String>> = tx
        .query_row("SELECT voided_at FROM product_sales WHERE id = ?1", params![id], |r| r.get(0))
        .optional()
        .map_err(err)?;
    match row {
        None => return Err("err_sale_not_found".into()),
        Some(Some(_)) => return Err("err_sale_voided".into()),
        Some(None) => {}
    }
    tx.execute(
        "UPDATE product_sales SET voided_at = datetime('now', 'localtime'), voided_by = ?1 WHERE id = ?2",
        params![user_id, id],
    )
    .map_err(err)?;
    rebuild_inventory(&tx)?;
    tx.commit().map_err(err)?;
    Ok(())
}

struct SaleBase {
    row: SaleRow,
    raw_cogs: i64,
}

fn attach_sale_items(conn: &Connection, sales: &mut [SaleBase], manager: bool) -> Result<(), String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, product_id, product_name, quantity, unit_price, line_total, unit_cost, cogs
             FROM product_sale_items WHERE sale_id = ?1 ORDER BY id",
        )
        .map_err(err)?;
    for sb in sales.iter_mut() {
        let sale_id = sb.row.id;
        let rows = stmt
            .query_map(params![sale_id], |r| {
                let unit_cost: i64 = r.get(6)?;
                let cogs: i64 = r.get(7)?;
                Ok(SaleItemView {
                    id: r.get(0)?,
                    product_id: r.get(1)?,
                    product_name: r.get(2)?,
                    quantity: r.get(3)?,
                    unit_price: r.get(4)?,
                    line_total: r.get(5)?,
                    unit_cost: if manager { Some(unit_cost) } else { None },
                    cogs: if manager { Some(cogs) } else { None },
                })
            })
            .map_err(err)?;
        for it in rows {
            sb.row.items.push(it.map_err(err)?);
        }
        if manager && !sb.row.voided {
            sb.row.cogs = Some(sb.raw_cogs);
            sb.row.profit = Some(sb.row.total - sb.raw_cogs);
        }
    }
    Ok(())
}

pub fn list_sales_inner(conn: &Connection, from: &str, to: &str, manager: bool) -> Result<Vec<SaleRow>, String> {
    if !valid_date(from) || !valid_date(to) || from > to {
        return Err("err_expense_date".into());
    }
    let mut bases = {
        let sql = "SELECT s.id, s.sold_on,
                TRIM(COALESCE(m.first_name, '') || ' ' || COALESCE(m.last_name, '')),
                s.customer_name, s.subtotal, s.discount, s.total, s.note, u.username, s.voided_at,
                COALESCE((SELECT SUM(cogs) FROM product_sale_items WHERE sale_id = s.id), 0)
         FROM product_sales s
         LEFT JOIN members m ON m.id = s.member_id
         LEFT JOIN users u ON u.id = s.created_by
         WHERE s.sold_on BETWEEN ?1 AND ?2
         ORDER BY s.sold_on DESC, s.id DESC";
        let mut stmt = conn.prepare(sql).map_err(err)?;
        let rows = stmt
            .query_map(params![from, to], |r| {
                let member: String = r.get(2)?;
                Ok(SaleBase {
                    row: SaleRow {
                        id: r.get(0)?,
                        sold_on: r.get(1)?,
                        member: if member.is_empty() { None } else { Some(member) },
                        customer_name: r.get(3)?,
                        subtotal: r.get(4)?,
                        discount: r.get(5)?,
                        total: r.get(6)?,
                        note: r.get(7)?,
                        created_by: r.get(8)?,
                        voided: r.get::<_, Option<String>>(9)?.is_some(),
                        cogs: None,
                        profit: None,
                        items: Vec::new(),
                    },
                    raw_cogs: r.get(10)?,
                })
            })
            .map_err(err)?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(err)?);
        }
        out
    };
    attach_sale_items(conn, &mut bases, manager)?;
    Ok(bases.into_iter().map(|b| b.row).collect())
}

pub fn get_sale_inner(conn: &Connection, id: i64, manager: bool) -> Result<SaleRow, String> {
    let mut one = {
        let mut stmt = conn
            .prepare(
                "SELECT s.id, s.sold_on,
                        TRIM(COALESCE(m.first_name, '') || ' ' || COALESCE(m.last_name, '')),
                        s.customer_name, s.subtotal, s.discount, s.total, s.note, u.username,
                        s.voided_at,
                        COALESCE((SELECT SUM(cogs) FROM product_sale_items WHERE sale_id = s.id), 0)
                 FROM product_sales s
                 LEFT JOIN members m ON m.id = s.member_id
                 LEFT JOIN users u ON u.id = s.created_by
                 WHERE s.id = ?1",
            )
            .map_err(err)?;
        let rows = stmt
            .query_map(params![id], |r| {
                let member: String = r.get(2)?;
                Ok(SaleBase {
                    row: SaleRow {
                        id: r.get(0)?,
                        sold_on: r.get(1)?,
                        member: if member.is_empty() { None } else { Some(member) },
                        customer_name: r.get(3)?,
                        subtotal: r.get(4)?,
                        discount: r.get(5)?,
                        total: r.get(6)?,
                        note: r.get(7)?,
                        created_by: r.get(8)?,
                        voided: r.get::<_, Option<String>>(9)?.is_some(),
                        cogs: None,
                        profit: None,
                        items: Vec::new(),
                    },
                    raw_cogs: r.get(10)?,
                })
            })
            .map_err(err)?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(err)?);
        }
        out
    };
    if one.is_empty() {
        return Err("err_sale_not_found".into());
    }
    attach_sale_items(conn, &mut one, manager)?;
    Ok(one.pop().unwrap().row)
}

// ===================== Inventory ledger (replay) =====================

struct LedgerEvent {
    date: String,
    /// 0 = purchase, 1 = sale. Purchases come before sales on the same date.
    kind: u8,
    ref_id: i64,
    item_id: i64,
    product_id: i64,
    quantity: i64,
    /// Purchase line total (including capitalised extra costs); 0 for sales.
    value: i64,
}

/// Rebuilds stock quantities, inventory value, COGS and the stock-movement ledger from scratch
/// in chronological order. Must be called inside a transaction for atomicity.
fn rebuild_inventory(conn: &Connection) -> Result<(), String> {
    let product_ids: Vec<i64> = {
        let mut stmt = conn.prepare("SELECT id FROM products").map_err(err)?;
        let rows = stmt.query_map([], |r| r.get::<_, i64>(0)).map_err(err)?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(err)?);
        }
        out
    };
    let mut state: HashMap<i64, (i64, i64)> = product_ids.iter().map(|id| (*id, (0i64, 0i64))).collect();

    let mut events: Vec<LedgerEvent> = Vec::new();
    {
        let mut stmt = conn
            .prepare(
                "SELECT p.purchased_on, p.id, i.id, i.product_id, i.quantity, i.line_total
                 FROM product_purchase_items i
                 JOIN product_purchases p ON p.id = i.purchase_id
                 WHERE p.voided_at IS NULL",
            )
            .map_err(err)?;
        let rows = stmt
            .query_map([], |r| {
                Ok(LedgerEvent {
                    date: r.get(0)?,
                    kind: 0,
                    ref_id: r.get(1)?,
                    item_id: r.get(2)?,
                    product_id: r.get(3)?,
                    quantity: r.get(4)?,
                    value: r.get(5)?,
                })
            })
            .map_err(err)?;
        for row in rows {
            events.push(row.map_err(err)?);
        }
    }
    {
        let mut stmt = conn
            .prepare(
                "SELECT s.sold_on, s.id, i.id, i.product_id, i.quantity
                 FROM product_sale_items i
                 JOIN product_sales s ON s.id = i.sale_id
                 WHERE s.voided_at IS NULL",
            )
            .map_err(err)?;
        let rows = stmt
            .query_map([], |r| {
                Ok(LedgerEvent {
                    date: r.get(0)?,
                    kind: 1,
                    ref_id: r.get(1)?,
                    item_id: r.get(2)?,
                    product_id: r.get(3)?,
                    quantity: r.get(4)?,
                    value: 0,
                })
            })
            .map_err(err)?;
        for row in rows {
            events.push(row.map_err(err)?);
        }
    }
    events.sort_by(|a, b| {
        (a.date.as_str(), a.kind, a.ref_id, a.item_id).cmp(&(b.date.as_str(), b.kind, b.ref_id, b.item_id))
    });

    conn.execute("DELETE FROM stock_movements", []).map_err(err)?;
    {
        let mut insert_movement = conn
            .prepare(
                "INSERT INTO stock_movements
                    (product_id, moved_on, kind, ref_id, qty_delta, value_delta, unit_cost,
                     balance_qty, balance_value)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            )
            .map_err(err)?;
        let mut update_sale_item = conn
            .prepare("UPDATE product_sale_items SET cogs = ?1, unit_cost = ?2 WHERE id = ?3")
            .map_err(err)?;

        for ev in &events {
            let (mut qty, mut value) = *state
                .get(&ev.product_id)
                .ok_or_else(|| "err_product_not_found".to_string())?;
            if ev.kind == 0 {
                qty += ev.quantity;
                value += ev.value;
                let unit = round_div(ev.value, ev.quantity);
                insert_movement
                    .execute(params![
                        ev.product_id,
                        &ev.date,
                        "purchase",
                        ev.ref_id,
                        ev.quantity,
                        ev.value,
                        unit,
                        qty,
                        value
                    ])
                    .map_err(err)?;
            } else {
                if qty < ev.quantity {
                    return Err("err_insufficient_stock".into());
                }
                // Moving weighted average; the last units take the exact remaining value.
                let cogs = if ev.quantity == qty {
                    value
                } else {
                    (((value as i128) * (ev.quantity as i128) + (qty as i128) / 2) / (qty as i128)) as i64
                };
                qty -= ev.quantity;
                value -= cogs;
                let unit = round_div(cogs, ev.quantity);
                update_sale_item
                    .execute(params![cogs, unit, ev.item_id])
                    .map_err(err)?;
                insert_movement
                    .execute(params![
                        ev.product_id,
                        &ev.date,
                        "sale",
                        ev.ref_id,
                        -ev.quantity,
                        -cogs,
                        unit,
                        qty,
                        value
                    ])
                    .map_err(err)?;
            }
            state.insert(ev.product_id, (qty, value));
        }
    }
    {
        let mut update_product = conn
            .prepare("UPDATE products SET stock_qty = ?1, stock_value = ?2 WHERE id = ?3")
            .map_err(err)?;
        for id in &product_ids {
            let (q, v) = state.get(id).copied().unwrap_or((0, 0));
            update_product.execute(params![q, v, id]).map_err(err)?;
        }
    }
    Ok(())
}

// ===================== Reports =====================

#[derive(Serialize)]
pub struct ProductSalesTotal {
    pub product_id: i64,
    pub name: String,
    pub quantity: i64,
    pub revenue: i64,
    pub cogs: i64,
    pub profit: i64,
}

#[derive(Serialize)]
pub struct LowStockItem {
    pub product_id: i64,
    pub name: String,
    pub unit: String,
    pub stock_qty: i64,
    pub min_stock: i64,
}

#[derive(Serialize)]
pub struct ProductReport {
    pub revenue: i64,
    pub cogs: i64,
    pub gross_profit: i64,
    pub sales_count: i64,
    pub purchases_total: i64,
    pub purchases_count: i64,
    pub inventory_value: i64,
    pub inventory_retail_value: i64,
    pub inventory_units: i64,
    pub top_products: Vec<ProductSalesTotal>,
    pub low_stock: Vec<LowStockItem>,
}

pub fn report_inner(conn: &Connection, from: &str, to: &str) -> Result<ProductReport, String> {
    if !valid_date(from) || !valid_date(to) || from > to {
        return Err("err_expense_date".into());
    }
    let (sales_count, revenue): (i64, i64) = conn
        .query_row(
            "SELECT COUNT(*), COALESCE(SUM(total), 0) FROM product_sales
             WHERE voided_at IS NULL AND sold_on BETWEEN ?1 AND ?2",
            params![from, to],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(err)?;
    let cogs: i64 = conn
        .query_row(
            "SELECT COALESCE(SUM(i.cogs), 0)
             FROM product_sale_items i
             JOIN product_sales s ON s.id = i.sale_id
             WHERE s.voided_at IS NULL AND s.sold_on BETWEEN ?1 AND ?2",
            params![from, to],
            |r| r.get(0),
        )
        .map_err(err)?;
    let (purchases_count, purchases_total): (i64, i64) = conn
        .query_row(
            "SELECT COUNT(*), COALESCE(SUM(total_cost), 0) FROM product_purchases
             WHERE voided_at IS NULL AND purchased_on BETWEEN ?1 AND ?2",
            params![from, to],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(err)?;
    let (inventory_value, inventory_retail_value, inventory_units): (i64, i64, i64) = conn
        .query_row(
            "SELECT COALESCE(SUM(stock_value), 0),
                    COALESCE(SUM(stock_qty * sale_price), 0),
                    COALESCE(SUM(stock_qty), 0)
             FROM products",
            [],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .map_err(err)?;

    // Sales by product, with the invoice discount allocated pro rata across the lines so the
    // parts always reconcile with the report totals.
    let mut by_product: HashMap<i64, ProductSalesTotal> = HashMap::new();
    {
        let mut sales_stmt = conn
            .prepare(
                "SELECT id, discount FROM product_sales
                 WHERE voided_at IS NULL AND sold_on BETWEEN ?1 AND ?2 ORDER BY id",
            )
            .map_err(err)?;
        let mut items_stmt = conn
            .prepare(
                "SELECT i.product_id, COALESCE(p.name, i.product_name), i.quantity, i.line_total, i.cogs
                 FROM product_sale_items i
                 LEFT JOIN products p ON p.id = i.product_id
                 WHERE i.sale_id = ?1 ORDER BY i.id",
            )
            .map_err(err)?;
        let sales: Vec<(i64, i64)> = {
            let rows = sales_stmt
                .query_map(params![from, to], |r| Ok((r.get(0)?, r.get(1)?)))
                .map_err(err)?;
            let mut out = Vec::new();
            for row in rows {
                out.push(row.map_err(err)?);
            }
            out
        };
        for (sale_id, discount) in sales {
            let items: Vec<(i64, String, i64, i64, i64)> = {
                let rows = items_stmt
                    .query_map(params![sale_id], |r| {
                        Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
                    })
                    .map_err(err)?;
                let mut out = Vec::new();
                for row in rows {
                    out.push(row.map_err(err)?);
                }
                out
            };
            let bases: Vec<i64> = items.iter().map(|it| it.3).collect();
            let allocs = allocate_extra(discount, &bases);
            for ((product_id, name, qty, line_total, item_cogs), alloc) in items.into_iter().zip(allocs) {
                let net = line_total - alloc;
                let entry = by_product.entry(product_id).or_insert(ProductSalesTotal {
                    product_id,
                    name: name.clone(),
                    quantity: 0,
                    revenue: 0,
                    cogs: 0,
                    profit: 0,
                });
                entry.name = name;
                entry.quantity += qty;
                entry.revenue += net;
                entry.cogs += item_cogs;
                entry.profit = entry.revenue - entry.cogs;
            }
        }
    }
    let mut top_products: Vec<ProductSalesTotal> = by_product.into_values().collect();
    top_products.sort_by(|a, b| b.revenue.cmp(&a.revenue).then(a.name.cmp(&b.name)));

    let low_stock: Vec<LowStockItem> = {
        let mut stmt = conn
            .prepare(
                "SELECT id, name, unit, stock_qty, min_stock FROM products
                 WHERE active = 1 AND stock_qty <= min_stock
                 ORDER BY (stock_qty - min_stock) ASC, name COLLATE NOCASE",
            )
            .map_err(err)?;
        let rows = stmt
            .query_map([], |r| {
                Ok(LowStockItem {
                    product_id: r.get(0)?,
                    name: r.get(1)?,
                    unit: r.get(2)?,
                    stock_qty: r.get(3)?,
                    min_stock: r.get(4)?,
                })
            })
            .map_err(err)?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(err)?);
        }
        out
    };

    Ok(ProductReport {
        revenue,
        cogs,
        gross_profit: revenue - cogs,
        sales_count,
        purchases_total,
        purchases_count,
        inventory_value,
        inventory_retail_value,
        inventory_units,
        top_products,
        low_stock,
    })
}

// ===================== Stock movements =====================

#[derive(Debug, Serialize)]
pub struct StockMovement {
    pub id: i64,
    pub moved_on: String,
    pub kind: String,
    pub ref_id: i64,
    pub qty_delta: i64,
    pub value_delta: i64,
    pub unit_cost: i64,
    pub balance_qty: i64,
    pub balance_value: i64,
}

pub fn list_movements_inner(conn: &Connection, product_id: i64) -> Result<Vec<StockMovement>, String> {
    let exists: i64 = conn
        .query_row("SELECT COUNT(*) FROM products WHERE id = ?1", params![product_id], |r| r.get(0))
        .map_err(err)?;
    if exists == 0 {
        return Err("err_product_not_found".into());
    }
    let mut stmt = conn
        .prepare(
            "SELECT id, moved_on, kind, ref_id, qty_delta, value_delta, unit_cost, balance_qty, balance_value
             FROM stock_movements WHERE product_id = ?1 ORDER BY id ASC",
        )
        .map_err(err)?;
    let rows = stmt
        .query_map(params![product_id], |r| {
            Ok(StockMovement {
                id: r.get(0)?,
                moved_on: r.get(1)?,
                kind: r.get(2)?,
                ref_id: r.get(3)?,
                qty_delta: r.get(4)?,
                value_delta: r.get(5)?,
                unit_cost: r.get(6)?,
                balance_qty: r.get(7)?,
                balance_value: r.get(8)?,
            })
        })
        .map_err(err)?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row.map_err(err)?);
    }
    Ok(out)
}

// ===================== Tauri commands =====================

#[tauri::command]
pub fn list_products(state: State<AppState>) -> Result<Vec<Product>, String> {
    let user = require_user(&state)?;
    let conn = state.db.lock().map_err(err)?;
    list_products_inner(&conn, is_manager(&user.role))
}

#[tauri::command]
pub fn create_product(input: ProductInput, state: State<AppState>) -> Result<i64, String> {
    require_manager(&state)?;
    let conn = state.db.lock().map_err(err)?;
    create_product_inner(&conn, &input)
}

#[tauri::command]
pub fn update_product(id: i64, input: ProductInput, state: State<AppState>) -> Result<(), String> {
    require_manager(&state)?;
    let conn = state.db.lock().map_err(err)?;
    update_product_inner(&conn, id, &input)
}

#[tauri::command]
pub fn set_product_active(id: i64, active: bool, state: State<AppState>) -> Result<(), String> {
    require_manager(&state)?;
    let conn = state.db.lock().map_err(err)?;
    set_product_active_inner(&conn, id, active)
}

#[tauri::command]
pub fn add_product_purchase(input: PurchaseInput, state: State<AppState>) -> Result<i64, String> {
    let user = require_manager(&state)?;
    let conn = state.db.lock().map_err(err)?;
    add_purchase_inner(&conn, &input, user.id)
}

#[tauri::command]
pub fn void_product_purchase(id: i64, state: State<AppState>) -> Result<(), String> {
    let user = require_manager(&state)?;
    let conn = state.db.lock().map_err(err)?;
    void_purchase_inner(&conn, id, user.id)
}

#[tauri::command]
pub fn list_product_purchases(from: String, to: String, state: State<AppState>) -> Result<Vec<PurchaseRow>, String> {
    require_manager(&state)?;
    let conn = state.db.lock().map_err(err)?;
    list_purchases_inner(&conn, &from, &to)
}

#[tauri::command]
pub fn add_product_sale(input: SaleInput, state: State<AppState>) -> Result<i64, String> {
    let user = require_user(&state)?;
    let conn = state.db.lock().map_err(err)?;
    // Receptionists may only give a discount up to the manager's limit.
    if user.role == "receptionist" {
        let limit = crate::prefs::receptionist_discount_limit(&conn).map_err(err)?;
        if input.discount > limit {
            return Err("err_discount_limit".into());
        }
    }
    let id = add_sale_inner(&conn, &input, user.id)?;
    let who = sale_customer_label(&conn, &input);
    let total: i64 = conn
        .query_row("SELECT total FROM product_sales WHERE id = ?1", params![id], |r| r.get(0))
        .unwrap_or(0);
    crate::audit::log(&conn, user.id, "product_sale_added", &format!("{who} · {total}"));
    Ok(id)
}

fn sale_customer_label(conn: &Connection, input: &SaleInput) -> String {
    let name = input.customer_name.trim();
    if !name.is_empty() {
        return name.to_string();
    }
    if let Some(mid) = input.member_id {
        let full: Option<String> = conn
            .query_row(
                "SELECT TRIM(COALESCE(first_name, '') || ' ' || COALESCE(last_name, '')) FROM members WHERE id = ?1",
                params![mid],
                |r| r.get(0),
            )
            .optional()
            .ok()
            .flatten();
        if let Some(full) = full.filter(|s| !s.trim().is_empty()) {
            return full;
        }
    }
    "—".to_string()
}

#[tauri::command]
pub fn void_product_sale(id: i64, state: State<AppState>) -> Result<(), String> {
    let user = require_manager(&state)?;
    let conn = state.db.lock().map_err(err)?;
    let info: Option<(String, String, i64)> = conn
        .query_row(
            "SELECT COALESCE(NULLIF(TRIM(s.customer_name), ''),
                            TRIM(COALESCE(m.first_name, '') || ' ' || COALESCE(m.last_name, '')), '—'),
                    s.sold_on, s.total
             FROM product_sales s LEFT JOIN members m ON m.id = s.member_id
             WHERE s.id = ?1",
            params![id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()
        .map_err(err)?;
    void_sale_inner(&conn, id, user.id)?;
    let label = info
        .map(|(who, _date, total)| format!("{who} · {total}"))
        .unwrap_or_default();
    crate::audit::log(&conn, user.id, "product_sale_voided", &label);
    Ok(())
}

#[tauri::command]
pub fn list_product_sales(from: String, to: String, state: State<AppState>) -> Result<Vec<SaleRow>, String> {
    let user = require_user(&state)?;
    let conn = state.db.lock().map_err(err)?;
    list_sales_inner(&conn, &from, &to, is_manager(&user.role))
}

#[tauri::command]
pub fn get_product_sale(id: i64, state: State<AppState>) -> Result<SaleRow, String> {
    let user = require_user(&state)?;
    let conn = state.db.lock().map_err(err)?;
    get_sale_inner(&conn, id, is_manager(&user.role))
}

#[tauri::command]
pub fn product_report(from: String, to: String, state: State<AppState>) -> Result<ProductReport, String> {
    require_manager(&state)?;
    let conn = state.db.lock().map_err(err)?;
    report_inner(&conn, &from, &to)
}

#[tauri::command]
pub fn list_stock_movements(product_id: i64, state: State<AppState>) -> Result<Vec<StockMovement>, String> {
    require_manager(&state)?;
    let conn = state.db.lock().map_err(err)?;
    list_movements_inner(&conn, product_id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    fn setup() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        db::init(&c).unwrap();
        c.execute_batch("INSERT INTO members (id, first_name, last_name) VALUES (1, 'Ali', 'R');")
            .unwrap();
        c
    }

    fn product_input(name: &str, price: i64) -> ProductInput {
        ProductInput {
            name: name.into(),
            category: "beverage".into(),
            unit: "bottle".into(),
            barcode: String::new(),
            sale_price: price,
            min_stock: 2,
        }
    }

    fn purchase(date: &str, items: &[(i64, i64, i64)], extra: i64) -> PurchaseInput {
        PurchaseInput {
            purchased_on: date.into(),
            supplier: "Supplier".into(),
            reference: "INV-1".into(),
            extra_cost: extra,
            note: String::new(),
            items: items
                .iter()
                .map(|(product_id, quantity, unit_cost)| PurchaseItemInput {
                    product_id: *product_id,
                    quantity: *quantity,
                    unit_cost: *unit_cost,
                })
                .collect(),
        }
    }

    fn sale(date: &str, items: &[(i64, i64, i64)], discount: i64) -> SaleInput {
        SaleInput {
            sold_on: date.into(),
            member_id: Some(1),
            customer_name: String::new(),
            discount,
            note: String::new(),
            items: items
                .iter()
                .map(|(product_id, quantity, unit_price)| SaleItemInput {
                    product_id: *product_id,
                    quantity: *quantity,
                    unit_price: *unit_price,
                })
                .collect(),
        }
    }

    fn product(conn: &Connection, id: i64) -> Product {
        list_products_inner(conn, true)
            .unwrap()
            .into_iter()
            .find(|p| p.id == id)
            .unwrap()
    }

    #[test]
    fn product_validation_and_crud() {
        let c = setup();
        assert_eq!(clean_product(&product_input("  ", 100)).err(), Some("err_product_name".to_string()));
        let mut bad_cat = product_input("Water", 100);
        bad_cat.category = "food".into();
        assert_eq!(clean_product(&bad_cat).err(), Some("err_product_category".to_string()));
        let mut bad_price = product_input("Water", -1);
        bad_price.sale_price = -1;
        assert_eq!(clean_product(&bad_price).err(), Some("err_product_price".to_string()));
        let mut long_unit = product_input("Water", 100);
        long_unit.unit = "x".repeat(21);
        assert_eq!(clean_product(&long_unit).err(), Some("err_product_unit".to_string()));

        let id = create_product_inner(&c, &product_input("  Water 500ml ", 5000)).unwrap();
        let p = product(&c, id);
        assert_eq!(p.name, "Water 500ml");
        assert_eq!(p.stock_qty, 0);
        assert_eq!(p.sale_price, 5000);

        let mut edit = product_input("Water 1L", 9000);
        edit.category = "beverage".into();
        edit.min_stock = 5;
        update_product_inner(&c, id, &edit).unwrap();
        let p = product(&c, id);
        assert_eq!((p.name.as_str(), p.sale_price, p.min_stock), ("Water 1L", 9000, 5));

        set_product_active_inner(&c, id, false).unwrap();
        assert!(!product(&c, id).active);
        // Hidden products cannot be bought or sold.
        assert_eq!(
            add_purchase_inner(&c, &purchase("2026-03-01", &[(id, 1, 100)], 0), 1).unwrap_err(),
            "err_product_inactive"
        );
        assert_eq!(update_product_inner(&c, 999, &edit).unwrap_err(), "err_product_not_found");
        assert_eq!(set_product_active_inner(&c, 999, true).unwrap_err(), "err_product_not_found");
    }

    #[test]
    fn moving_average_valuation_never_drifts() {
        let c = setup();
        let id = create_product_inner(&c, &product_input("Water", 5000)).unwrap();

        // 3 bottles for 3,000 -> value 3,000, average 1,000.
        add_purchase_inner(&c, &purchase("2026-03-01", &[(id, 3, 1000)], 0), 1).unwrap();
        assert_eq!((product(&c, id).stock_qty, product(&c, id).stock_value), (3, Some(3000)));

        // Sell 1: COGS 1,000; stock 2 worth 2,000.
        let s1 = add_sale_inner(&c, &sale("2026-03-02", &[(id, 1, 5000)], 0), 1).unwrap();
        assert_eq!(get_sale_inner(&c, s1, true).unwrap().cogs, Some(1000));
        assert_eq!((product(&c, id).stock_qty, product(&c, id).stock_value), (2, Some(2000)));

        // Buy 3 more for 3,003 -> stock 5 worth 5,003.
        add_purchase_inner(&c, &purchase("2026-03-03", &[(id, 3, 1001)], 0), 1).unwrap();
        assert_eq!((product(&c, id).stock_qty, product(&c, id).stock_value), (5, Some(5003)));

        // Sell 2: COGS = round(5003 * 2 / 5) = 2,001; stock 3 worth 3,002.
        let s2 = add_sale_inner(&c, &sale("2026-03-04", &[(id, 2, 5000)], 0), 1).unwrap();
        assert_eq!(get_sale_inner(&c, s2, true).unwrap().cogs, Some(2001));
        assert_eq!((product(&c, id).stock_qty, product(&c, id).stock_value), (3, Some(3002)));

        // Sell the last 3: COGS takes the exact remaining 3,002; stock and value are zero.
        let s3 = add_sale_inner(&c, &sale("2026-03-05", &[(id, 3, 5000)], 0), 1).unwrap();
        assert_eq!(get_sale_inner(&c, s3, true).unwrap().cogs, Some(3002));
        assert_eq!((product(&c, id).stock_qty, product(&c, id).stock_value), (0, Some(0)));

        // Total COGS equals the total cost put in (3,000 + 3,003 = 6,003).
        let total_cogs: i64 = c.query_row("SELECT SUM(cogs) FROM product_sale_items", [], |r| r.get(0)).unwrap();
        assert_eq!(total_cogs, 6003);
    }

    #[test]
    fn purchase_extra_cost_is_capitalised_and_allocated_exactly() {
        let c = setup();
        let a = create_product_inner(&c, &product_input("A", 5000)).unwrap();
        let b = create_product_inner(&c, &product_input("B", 5000)).unwrap();
        // 10 x 1,000 = 10,000 and 20 x 1,000 = 20,000; extra 100 split 33 / 67.
        let pid = add_purchase_inner(&c, &purchase("2026-03-01", &[(a, 10, 1000), (b, 20, 1000)], 100), 1).unwrap();
        let purchases = list_purchases_inner(&c, "2026-03-01", "2026-03-31").unwrap();
        assert_eq!(purchases.len(), 1);
        let p = &purchases[0];
        assert_eq!(p.id, pid);
        assert_eq!((p.items_total, p.extra_cost, p.total_cost), (30000, 100, 30100));
        assert_eq!((p.items[0].extra_alloc, p.items[0].line_total), (33, 10033));
        assert_eq!((p.items[1].extra_alloc, p.items[1].line_total), (67, 20067));
        assert_eq!(product(&c, a).stock_value, Some(10033));
        assert_eq!(product(&c, b).stock_value, Some(20067));
        assert_eq!(product(&c, a).avg_cost, Some(1003)); // 10033 / 10 rounded
        // Purchases are inventory, not an expense in the monthly report.
        let rep = crate::finance::build_report(&c, "2026-03-01", "2026-03-31").unwrap();
        assert_eq!((rep.expense_total, rep.net), (0, 0));

        // Free goods with an extra cost: allocated by quantity (50 / 51).
        let f1 = create_product_inner(&c, &product_input("F1", 1000)).unwrap();
        let f2 = create_product_inner(&c, &product_input("F2", 1000)).unwrap();
        add_purchase_inner(&c, &purchase("2026-03-02", &[(f1, 2, 0), (f2, 2, 0)], 101), 1).unwrap();
        assert_eq!(product(&c, f1).stock_value, Some(50));
        assert_eq!(product(&c, f2).stock_value, Some(51));
    }

    #[test]
    fn sale_without_enough_stock_is_rejected_and_rolled_back() {
        let c = setup();
        let id = create_product_inner(&c, &product_input("Water", 5000)).unwrap();
        add_purchase_inner(&c, &purchase("2026-03-01", &[(id, 2, 1000)], 0), 1).unwrap();
        let bad = sale("2026-03-02", &[(id, 3, 5000)], 0);
        assert_eq!(add_sale_inner(&c, &bad, 1).unwrap_err(), "err_insufficient_stock");
        let count: i64 = c.query_row("SELECT COUNT(*) FROM product_sales", [], |r| r.get(0)).unwrap();
        assert_eq!(count, 0);
        let p = product(&c, id);
        assert_eq!((p.stock_qty, p.stock_value), (2, Some(2000)));

        // A sale dated before the purchase also lacks stock on that date.
        let early = sale("2026-02-20", &[(id, 1, 5000)], 0);
        assert_eq!(add_sale_inner(&c, &early, 1).unwrap_err(), "err_insufficient_stock");
        // Validation errors.
        assert_eq!(add_sale_inner(&c, &sale("2026-03-02", &[], 0), 1).unwrap_err(), "err_sale_items");
        assert_eq!(add_sale_inner(&c, &sale("2026-03-02", &[(id, 1, 5000)], 6000), 1).unwrap_err(), "err_sale_discount");
        assert_eq!(add_sale_inner(&c, &sale("2026-03-02", &[(id, 1, 5000)], -5), 1).unwrap_err(), "err_sale_discount");
        assert_eq!(add_sale_inner(&c, &sale("2026-03-02", &[(id, 0, 5000)], 0), 1).unwrap_err(), "err_product_quantity");
        assert_eq!(add_sale_inner(&c, &sale("bad-date", &[(id, 1, 5000)], 0), 1).unwrap_err(), "err_expense_date");
    }

    #[test]
    fn voiding_a_sale_restores_stock_and_value() {
        let c = setup();
        let id = create_product_inner(&c, &product_input("Water", 5000)).unwrap();
        add_purchase_inner(&c, &purchase("2026-03-01", &[(id, 5, 2000)], 0), 1).unwrap();
        let sid = add_sale_inner(&c, &sale("2026-03-02", &[(id, 2, 5000)], 0), 1).unwrap();
        assert_eq!((product(&c, id).stock_qty, product(&c, id).stock_value), (3, Some(6000)));
        void_sale_inner(&c, sid, 1).unwrap();
        assert_eq!((product(&c, id).stock_qty, product(&c, id).stock_value), (5, Some(10000)));
        assert!(get_sale_inner(&c, sid, true).unwrap().voided);
        assert_eq!(void_sale_inner(&c, sid, 1).unwrap_err(), "err_sale_voided");
        assert_eq!(void_sale_inner(&c, 999, 1).unwrap_err(), "err_sale_not_found");
        let rep = report_inner(&c, "2026-03-01", "2026-03-31").unwrap();
        assert_eq!((rep.revenue, rep.cogs, rep.sales_count), (0, 0, 0));
        assert_eq!(rep.inventory_value, 10000);
    }

    #[test]
    fn a_purchase_cannot_be_voided_after_its_goods_are_sold() {
        let c = setup();
        let id = create_product_inner(&c, &product_input("Water", 5000)).unwrap();
        let pid = add_purchase_inner(&c, &purchase("2026-03-01", &[(id, 5, 1000)], 0), 1).unwrap();
        let sid = add_sale_inner(&c, &sale("2026-03-02", &[(id, 1, 5000)], 0), 1).unwrap();
        assert_eq!(void_purchase_inner(&c, pid, 1).unwrap_err(), "err_purchase_void_stock");
        // The purchase is still active and stock unchanged.
        let ps = list_purchases_inner(&c, "2026-03-01", "2026-03-31").unwrap();
        assert!(!ps[0].voided);
        assert_eq!((product(&c, id).stock_qty, product(&c, id).stock_value), (4, Some(4000)));
        // After voiding the sale, the purchase can be voided too.
        void_sale_inner(&c, sid, 1).unwrap();
        void_purchase_inner(&c, pid, 1).unwrap();
        assert_eq!((product(&c, id).stock_qty, product(&c, id).stock_value), (0, Some(0)));
        assert_eq!(void_purchase_inner(&c, pid, 1).unwrap_err(), "err_purchase_voided");
        assert_eq!(void_purchase_inner(&c, 999, 1).unwrap_err(), "err_purchase_not_found");
    }

    #[test]
    fn a_backdated_purchase_recomputes_cost_of_goods_sold() {
        let c = setup();
        let id = create_product_inner(&c, &product_input("Water", 3000)).unwrap();
        add_purchase_inner(&c, &purchase("2026-03-10", &[(id, 10, 1000)], 0), 1).unwrap();
        let sid = add_sale_inner(&c, &sale("2026-03-15", &[(id, 5, 3000)], 0), 1).unwrap();
        assert_eq!(get_sale_inner(&c, sid, true).unwrap().cogs, Some(5000));

        // Enter a purchase dated before the sale: average becomes (20,000 + 10,000) / 20 = 1,500.
        add_purchase_inner(&c, &purchase("2026-03-01", &[(id, 10, 2000)], 0), 1).unwrap();
        let s = get_sale_inner(&c, sid, true).unwrap();
        assert_eq!(s.cogs, Some(7500));
        assert_eq!(s.profit, Some(7500)); // 15,000 revenue - 7,500 COGS
        assert_eq!(s.items[0].unit_cost, Some(1500));
        let p = product(&c, id);
        assert_eq!((p.stock_qty, p.stock_value), (15, Some(22500)));

        // Finance report uses the recalculated COGS: net = gross profit on products.
        let rep = crate::finance::build_report(&c, "2026-03-01", "2026-03-31").unwrap();
        assert_eq!(rep.product_sales_total, 15000);
        assert_eq!(rep.product_cogs_total, 7500);
        assert_eq!(rep.product_profit_total, 7500);
        assert_eq!(rep.net, 7500);
    }

    #[test]
    fn report_reconciles_discount_allocation_and_inventory() {
        let c = setup();
        let a = create_product_inner(&c, &product_input("Water", 1000)).unwrap();
        let b = create_product_inner(&c, &product_input("Towel", 2000)).unwrap();
        add_purchase_inner(&c, &purchase("2026-03-01", &[(a, 10, 400), (b, 10, 800)], 0), 1).unwrap();
        // 3 x 1,000 = 3,000 and 2 x 2,000 = 4,000; subtotal 7,000, discount 700 -> total 6,300.
        let sid = add_sale_inner(&c, &sale("2026-03-05", &[(a, 3, 1000), (b, 2, 2000)], 700), 1).unwrap();
        let s = get_sale_inner(&c, sid, true).unwrap();
        assert_eq!((s.subtotal, s.discount, s.total), (7000, 700, 6300));
        assert_eq!(s.cogs, Some(2800)); // 3*400 + 2*800
        assert_eq!(s.profit, Some(3500));

        let r = report_inner(&c, "2026-03-01", "2026-03-31").unwrap();
        assert_eq!((r.revenue, r.cogs, r.gross_profit, r.sales_count), (6300, 2800, 3500, 1));
        assert_eq!((r.purchases_total, r.purchases_count), (12000, 1));
        assert_eq!(r.inventory_value, 9200); // 7*400 + 8*800
        assert_eq!(r.inventory_retail_value, 23000); // 7*1000 + 8*2000
        assert_eq!(r.inventory_units, 15);
        // Discount 700 split 300 / 400: Water revenue 2,700 (profit 1,500), Towel 3,600 (profit 2,000).
        assert_eq!(r.top_products.len(), 2);
        assert_eq!(r.top_products[0].name, "Towel");
        assert_eq!((r.top_products[0].revenue, r.top_products[0].cogs, r.top_products[0].profit), (3600, 1600, 2000));
        assert_eq!((r.top_products[1].revenue, r.top_products[1].profit), (2700, 1500));
        assert_eq!(r.top_products.iter().map(|t| t.revenue).sum::<i64>(), r.revenue);
        assert_eq!(r.top_products.iter().map(|t| t.profit).sum::<i64>(), r.gross_profit);

        // The finance report includes product gross profit in net profit; expenses stay separate.
        c.execute("INSERT INTO expenses (spent_on, title, category, amount) VALUES ('2026-03-10', 'Rent', 'rent', 1000)", [])
            .unwrap();
        let fin = crate::finance::build_report(&c, "2026-03-01", "2026-03-31").unwrap();
        assert_eq!((fin.product_sales_total, fin.product_cogs_total, fin.product_profit_total), (6300, 2800, 3500));
        assert_eq!((fin.income_total, fin.expense_total, fin.net), (0, 1000, 2500));
    }

    #[test]
    fn receptionists_do_not_see_cost_or_profit_figures() {
        let c = setup();
        let id = create_product_inner(&c, &product_input("Water", 5000)).unwrap();
        add_purchase_inner(&c, &purchase("2026-03-01", &[(id, 5, 1000)], 0), 1).unwrap();
        let sid = add_sale_inner(&c, &sale("2026-03-02", &[(id, 1, 5000)], 0), 1).unwrap();

        let p = list_products_inner(&c, false).unwrap().remove(0);
        assert_eq!((p.avg_cost, p.stock_value), (None, None));
        assert_eq!(p.stock_qty, 4); // stock quantity is still visible for selling
        let rows = list_sales_inner(&c, "2026-03-01", "2026-03-31", false).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!((rows[0].cogs, rows[0].profit), (None, None));
        assert_eq!((rows[0].items[0].cogs, rows[0].items[0].unit_cost), (None, None));
        let one = get_sale_inner(&c, sid, false).unwrap();
        assert_eq!((one.cogs, one.profit), (None, None));
        // Managers see everything.
        let mgr = list_sales_inner(&c, "2026-03-01", "2026-03-31", true).unwrap();
        assert_eq!((mgr[0].cogs, mgr[0].profit), (Some(1000), Some(4000)));
    }

    #[test]
    fn low_stock_alerts_and_stock_movements_ledger() {
        let c = setup();
        let mut input = product_input("Gloves", 80000);
        input.min_stock = 2;
        let id = create_product_inner(&c, &input).unwrap();
        add_purchase_inner(&c, &purchase("2026-03-01", &[(id, 5, 40000)], 0), 1).unwrap();
        add_sale_inner(&c, &sale("2026-03-03", &[(id, 4, 80000)], 0), 1).unwrap();

        let p = product(&c, id);
        assert_eq!((p.stock_qty, p.low_stock), (1, true));
        let r = report_inner(&c, "2026-03-01", "2026-03-31").unwrap();
        assert_eq!(r.low_stock.len(), 1);
        assert_eq!((r.low_stock[0].product_id, r.low_stock[0].stock_qty, r.low_stock[0].min_stock), (id, 1, 2));

        let moves = list_movements_inner(&c, id).unwrap();
        assert_eq!(moves.len(), 2);
        assert_eq!((moves[0].kind.as_str(), moves[0].qty_delta, moves[0].balance_qty, moves[0].balance_value), ("purchase", 5, 5, 200000));
        assert_eq!((moves[1].kind.as_str(), moves[1].qty_delta, moves[1].value_delta, moves[1].balance_qty, moves[1].balance_value), ("sale", -4, -160000, 1, 40000));
        assert_eq!(moves[1].unit_cost, 40000);
        assert_eq!(list_movements_inner(&c, 999).unwrap_err(), "err_product_not_found");
    }
}
