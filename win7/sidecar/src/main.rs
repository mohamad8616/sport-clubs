//! Backend sidecar for the Windows 7 (Electron) build.
//!
//! It compiles the very same backend modules as the Tauri app (`src-tauri/src/*.rs`) and
//! exposes the Tauri commands over a simple JSON-lines protocol on stdin/stdout:
//!
//!   request : {"id": 1, "cmd": "list_members", "args": {"search": ""}}
//!   response: {"id": 1, "ok": true, "data": [...]}
//!             {"id": 1, "ok": false, "error": "err_not_logged_in"}
//!
//! The data directory is passed in the GYM_DATA_DIR environment variable by the Electron main
//! process (it uses the same `%APPDATA%\com.mohamad8616.gymmanager` folder as the Tauri app).

#![allow(dead_code)]

use std::io::{self, BufRead, Write};
use std::path::PathBuf;
use std::sync::Mutex;

use rusqlite::Connection;
use serde::de::DeserializeOwned;
use serde::Serialize;
use serde_json::{json, Value};
use tauri::State;

use auth::User;

// The shared backend, compiled straight from the Tauri project so there is a single source of truth.
#[path = "../../../src-tauri/src/access.rs"]
mod access;
#[path = "../../../src-tauri/src/audit.rs"]
mod audit;
#[path = "../../../src-tauri/src/accounts.rs"]
mod accounts;
#[path = "../../../src-tauri/src/auth.rs"]
mod auth;
#[path = "../../../src-tauri/src/backup.rs"]
mod backup;
#[path = "../../../src-tauri/src/billing.rs"]
mod billing;
#[path = "../../../src-tauri/src/classes.rs"]
mod classes;
#[path = "../../../src-tauri/src/club.rs"]
mod club;
#[path = "../../../src-tauri/src/datefix.rs"]
mod datefix;
#[path = "../../../src-tauri/src/db.rs"]
mod db;
#[path = "../../../src-tauri/src/debts.rs"]
mod debts;
#[path = "../../../src-tauri/src/finance.rs"]
mod finance;
#[path = "../../../src-tauri/src/income.rs"]
mod income;
#[path = "../../../src-tauri/src/jalali.rs"]
mod jalali;
#[path = "../../../src-tauri/src/legacy.rs"]
mod legacy;
#[path = "../../../src-tauri/src/members.rs"]
mod members;
#[path = "../../../src-tauri/src/prefs.rs"]
mod prefs;
#[path = "../../../src-tauri/src/products.rs"]
mod products;
#[path = "../../../src-tauri/src/profile.rs"]
mod profile;
#[path = "../../../src-tauri/src/reports.rs"]
mod reports;
#[path = "../../../src-tauri/src/throttle.rs"]
mod throttle;
#[path = "../../../src-tauri/src/users.rs"]
mod users;

/// Shared application state, managed by the sidecar. Mirrors `AppState` in src-tauri/src/main.rs.
pub struct AppState {
    pub db: Mutex<Connection>,
    pub current_user: Mutex<Option<User>>,
    pub data_dir: PathBuf,
}

fn st(state: &AppState) -> State<'_, AppState> {
    State::new(state)
}

/// Reads a required argument. Accepts any of the given spellings (Tauri passes JS camelCase
/// argument names and maps them to the snake_case Rust parameters).
fn arg<T: DeserializeOwned>(args: &Value, names: &[&str]) -> Result<T, String> {
    for name in names {
        if let Some(v) = args.get(*name) {
            if v.is_null() {
                break;
            }
            return serde_json::from_value(v.clone())
                .map_err(|e| format!("bad argument `{name}`: {e}"));
        }
    }
    Err(format!("missing argument `{}`", names[0]))
}

/// Reads an optional argument (`null` and missing both mean `None`).
fn arg_opt<T: DeserializeOwned>(args: &Value, names: &[&str]) -> Result<Option<T>, String> {
    for name in names {
        if let Some(v) = args.get(*name) {
            if v.is_null() {
                return Ok(None);
            }
            return serde_json::from_value(v.clone())
                .map(Some)
                .map_err(|e| format!("bad argument `{name}`: {e}"));
        }
    }
    Ok(None)
}

fn out<T: Serialize>(value: T) -> Result<Value, String> {
    serde_json::to_value(value).map_err(|e| e.to_string())
}

/// Runs one command by its Tauri name. This is the sidecar's equivalent of the
/// `tauri::generate_handler![...]` list in src-tauri/src/main.rs.
fn dispatch(cmd: &str, args: &Value, state: &AppState) -> Result<Value, String> {
    let s = st(state);
    match cmd {
        // ---- auth ----
        "get_app_state" => out(auth::get_app_state(s)?),
        "set_language" => out(auth::set_language(arg(args, &["language"])?, s)?),
        "complete_setup" => out(auth::complete_setup(arg(args, &["input"])?, s)?),
        "login" => out(auth::login(
            arg(args, &["username"])?,
            arg(args, &["password"])?,
            s,
        )?),
        "logout" => out(auth::logout(s)?),
        "get_current_user" => out(auth::get_current_user(s)?),
        "change_my_password" => out(auth::change_my_password(arg(args, &["input"])?, s)?),

        // ---- accounts (clubs) ----
        "list_accounts" => out(accounts::list_accounts(s)?),
        "create_account" => out(accounts::create_account(s)?),
        "switch_account" => out(accounts::switch_account(arg(args, &["id"])?, s)?),

        // ---- preferences / club / profile ----
        "get_theme" => out(prefs::get_theme(s)?),
        "set_theme" => out(prefs::set_theme(arg(args, &["theme"])?, s)?),
        "get_font_size" => out(prefs::get_font_size(s)?),
        "set_font_size" => out(prefs::set_font_size(arg(args, &["size"])?, s)?),
        "get_receptionist_discount_limit" => out(prefs::get_receptionist_discount_limit(s)?),
        "set_receptionist_discount_limit" => out(prefs::set_receptionist_discount_limit(
            arg(args, &["limit"])?,
            s,
        )?),
        "update_club_name" => out(club::update_club_name(arg(args, &["name"])?, s)?),
        "get_profile" => out(profile::get_profile(s)?),
        "save_profile" => out(profile::save_profile(arg(args, &["input"])?, s)?),

        // ---- backup ----
        "backup_database" => out(backup::backup_database(arg(args, &["dest"])?, s)?),
        "restore_database" => out(backup::restore_database(arg(args, &["src"])?, s)?),
        "export_text_file" => out(backup::export_text_file(
            arg(args, &["dest"])?,
            arg(args, &["content"])?,
            s,
        )?),
        "get_auto_backup" => out(backup::get_auto_backup(s)?),
        "set_auto_backup" => out(backup::set_auto_backup(
            arg(args, &["enabled"])?,
            arg(args, &["frequency"])?,
            arg(args, &["folder"])?,
            s,
        )?),
        "run_auto_backup" => out(backup::run_auto_backup(s)?),

        // ---- members ----
        "list_members" => out(members::list_members(arg_opt(args, &["search"])?, s)?),
        "create_member" => out(members::create_member(arg(args, &["input"])?, s)?),
        "update_member" => out(members::update_member(
            arg(args, &["id"])?,
            arg(args, &["input"])?,
            s,
        )?),
        "set_member_active" => out(members::set_member_active(
            arg(args, &["id"])?,
            arg(args, &["active"])?,
            s,
        )?),
        "check_in" => out(members::check_in(
            arg(args, &["memberId", "member_id"])?,
            s,
        )?),
        "check_in_many" => out(members::check_in_many(
            arg(args, &["memberIds", "member_ids"])?,
            s,
        )?),
        "list_today_check_ins" => out(members::list_today_check_ins(s)?),
        "member_history" => out(members::member_history(
            arg(args, &["memberId", "member_id"])?,
            s,
        )?),
        "smart_alerts" => out(members::smart_alerts(s)?),
        "list_audit_log" => out(audit::list_audit_log(arg_opt(args, &["limit"])?, s)?),
        "bad_dates_overview" => out(datefix::bad_dates_overview(s)?),
        "member_bad_dates" => out(datefix::member_bad_dates(
            arg(args, &["memberId", "member_id"])?,
            s,
        )?),
        "fix_member_dates" => out(datefix::fix_member_dates(arg(args, &["input"])?, s)?),

        // ---- staff ----
        "list_staff" => out(users::list_staff(s)?),
        "create_receptionist" => out(users::create_receptionist(arg(args, &["input"])?, s)?),
        "remove_receptionist" => out(users::remove_receptionist(arg(args, &["id"])?, s)?),
        "reset_receptionist_password" => {
            out(users::reset_receptionist_password(arg(args, &["input"])?, s)?)
        }
        "dashboard_summary" => out(members::dashboard_summary(arg_opt(args, &["days"])?, s)?),

        // ---- billing ----
        "get_member_billing" => out(billing::get_member_billing(
            arg(args, &["memberId", "member_id"])?,
            s,
        )?),
        "renew_class_members" => out(billing::renew_class_members(
            arg(args, &["classId", "class_id"])?,
            arg(args, &["planKey", "plan_key"])?,
            arg(args, &["months"])?,
            s,
        )?),
        "add_subscription" => out(billing::add_subscription(
            arg(args, &["memberId", "member_id"])?,
            arg(args, &["months"])?,
            arg(args, &["planKey", "plan_key"])?,
            arg_opt(args, &["paidOn", "paid_on"])?,
            arg_opt(args, &["endDate", "end_date"])?,
            arg_opt(args, &["amount"])?,
            s,
        )?),
        "list_member_subscriptions" => out(billing::list_member_subscriptions(
            arg(args, &["memberId", "member_id"])?,
            s,
        )?),
        "void_subscription" => out(billing::void_subscription(arg(args, &["id"])?, s)?),

        // ---- debts ----
        "list_member_debts" => out(debts::list_member_debts(
            arg(args, &["memberId", "member_id"])?,
            s,
        )?),
        "add_debt" => out(debts::add_debt(arg(args, &["input"])?, s)?),
        "record_debt_payment" => out(debts::record_debt_payment(arg(args, &["input"])?, s)?),
        "void_debt" => out(debts::void_debt(arg(args, &["id"])?, s)?),
        "void_debt_payment" => out(debts::void_debt_payment(arg(args, &["id"])?, s)?),
        "debts_overview" => out(debts::debts_overview(
            arg(args, &["from"])?,
            arg(args, &["to"])?,
            s,
        )?),

        // ---- classes ----
        "list_classes" => out(classes::list_classes(s)?),
        "create_class" => out(classes::create_class(arg(args, &["input"])?, s)?),
        "update_class" => out(classes::update_class(
            arg(args, &["id"])?,
            arg(args, &["input"])?,
            s,
        )?),
        "delete_class" => out(classes::delete_class(arg(args, &["id"])?, s)?),
        "class_roster" => out(classes::class_roster(
            arg(args, &["classId", "class_id"])?,
            s,
        )?),
        "set_member_class" => out(classes::set_member_class(
            arg(args, &["memberId", "member_id"])?,
            arg_opt(args, &["classId", "class_id"])?,
            s,
        )?),
        "current_class" => out(classes::current_class(s)?),

        // ---- finance (accounting) ----
        "list_plans" => out(finance::list_plans(s)?),
        "create_plan" => out(finance::create_plan(
            arg(args, &["name"])?,
            arg(args, &["price"])?,
            s,
        )?),
        "update_plan_price" => out(finance::update_plan_price(
            arg(args, &["key"])?,
            arg(args, &["price"])?,
            s,
        )?),
        "list_expenses" => out(finance::list_expenses(
            arg(args, &["from"])?,
            arg(args, &["to"])?,
            s,
        )?),
        "add_expense" => out(finance::add_expense(arg(args, &["input"])?, s)?),
        "delete_expense" => out(finance::delete_expense(arg(args, &["id"])?, s)?),
        "list_recurring_expenses" => out(finance::list_recurring_expenses(s)?),
        "add_recurring_expense" => out(finance::add_recurring_expense(
            arg(args, &["input"])?,
            s,
        )?),
        "set_recurring_expense_active" => out(finance::set_recurring_expense_active(
            arg(args, &["id"])?,
            arg(args, &["active"])?,
            s,
        )?),
        "delete_recurring_expense" => out(finance::delete_recurring_expense(
            arg(args, &["id"])?,
            s,
        )?),
        "apply_recurring_expenses" => out(finance::apply_recurring_expenses(s)?),
        "report" => out(finance::report(
            arg(args, &["from"])?,
            arg(args, &["to"])?,
            s,
        )?),
        "business_reports" => out(reports::business_reports(
            arg(args, &["from"])?,
            arg(args, &["to"])?,
            arg(args, &["prevFrom", "prev_from"])?,
            arg(args, &["prevTo", "prev_to"])?,
            s,
        )?),

        // ---- other income ----
        "list_services" => out(income::list_services(s)?),
        "add_service" => out(income::add_service(arg(args, &["input"])?, s)?),
        "update_service_price" => out(income::update_service_price(
            arg(args, &["id"])?,
            arg(args, &["price"])?,
            s,
        )?),
        "set_service_active" => out(income::set_service_active(
            arg(args, &["id"])?,
            arg(args, &["active"])?,
            s,
        )?),
        "list_income" => out(income::list_income(
            arg(args, &["from"])?,
            arg(args, &["to"])?,
            s,
        )?),
        "add_income" => out(income::add_income(arg(args, &["input"])?, s)?),
        "delete_income" => out(income::delete_income(arg(args, &["id"])?, s)?),

        // ---- product sales & inventory ----
        "list_products" => out(products::list_products(s)?),
        "create_product" => out(products::create_product(arg(args, &["input"])?, s)?),
        "update_product" => out(products::update_product(
            arg(args, &["id"])?,
            arg(args, &["input"])?,
            s,
        )?),
        "set_product_active" => out(products::set_product_active(
            arg(args, &["id"])?,
            arg(args, &["active"])?,
            s,
        )?),
        "add_product_purchase" => out(products::add_product_purchase(arg(args, &["input"])?, s)?),
        "void_product_purchase" => out(products::void_product_purchase(arg(args, &["id"])?, s)?),
        "list_product_purchases" => out(products::list_product_purchases(
            arg(args, &["from"])?,
            arg(args, &["to"])?,
            s,
        )?),
        "add_product_sale" => out(products::add_product_sale(arg(args, &["input"])?, s)?),
        "void_product_sale" => out(products::void_product_sale(arg(args, &["id"])?, s)?),
        "list_product_sales" => out(products::list_product_sales(
            arg(args, &["from"])?,
            arg(args, &["to"])?,
            s,
        )?),
        "get_product_sale" => out(products::get_product_sale(arg(args, &["id"])?, s)?),
        "product_report" => out(products::product_report(
            arg(args, &["from"])?,
            arg(args, &["to"])?,
            s,
        )?),
        "list_stock_movements" => out(products::list_stock_movements(
            arg(args, &["productId", "product_id"])?,
            s,
        )?),

        other => Err(format!("unknown command: {other}")),
    }
}

fn main() {
    let data_dir = match std::env::var("GYM_DATA_DIR") {
        Ok(dir) if !dir.trim().is_empty() => PathBuf::from(dir),
        _ => {
            eprintln!("GYM_DATA_DIR is not set");
            std::process::exit(2);
        }
    };

    if let Err(e) = std::fs::create_dir_all(&data_dir) {
        eprintln!("could not create the data folder: {e}");
        std::process::exit(2);
    }
    // Same one-time migration the Tauri app performs for early versions of the app.
    if let Err(e) = legacy::migrate_legacy_data(&data_dir) {
        eprintln!("could not copy the database from the old folder: {e}");
    }
    let conn = match accounts::open_last(&data_dir) {
        Ok(conn) => conn,
        Err(e) => {
            eprintln!("could not open the database: {e}");
            std::process::exit(2);
        }
    };

    let state = AppState {
        db: Mutex::new(conn),
        current_user: Mutex::new(None),
        data_dir,
    };

    // Tell the parent that startup finished (and that stdin/stdout speak the protocol).
    println!("{}", json!({"ready": true}));
    let _ = io::stdout().flush();

    let stdin = io::stdin();
    let mut stdout = io::stdout();
    for line in stdin.lock().lines() {
        let line = match line {
            Ok(line) => line,
            Err(_) => break,
        };
        if line.trim().is_empty() {
            continue;
        }

        let request: Value = match serde_json::from_str(&line) {
            Ok(v) => v,
            Err(e) => {
                let _ = writeln!(stdout, "{}", json!({"id": Value::Null, "ok": false, "error": format!("bad request: {e}")}));
                let _ = stdout.flush();
                continue;
            }
        };

        let id = request.get("id").cloned().unwrap_or(Value::Null);
        let cmd = request.get("cmd").and_then(Value::as_str).unwrap_or("");
        let args = request.get("args").cloned().unwrap_or_else(|| json!({}));

        // Isolate panics to one request: in Tauri a panicking command thread does not kill the
        // app, whereas here dispatch runs on the sidecar's single loop thread.
        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            dispatch(cmd, &args, &state)
        }));
        let response = match result {
            Ok(Ok(data)) => json!({"id": id, "ok": true, "data": data}),
            Ok(Err(error)) => json!({"id": id, "ok": false, "error": error}),
            Err(_) => {
                eprintln!("command `{cmd}` panicked; continuing");
                json!({"id": id, "ok": false, "error": "err_generic"})
            }
        };
        if writeln!(stdout, "{response}").is_err() {
            break;
        }
        let _ = stdout.flush();
    }
}
