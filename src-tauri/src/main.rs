#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod accounts;
mod access;
mod audit;
mod auth;
mod backup;
mod billing;
mod classes;
mod club;
mod datefix;
mod db;
mod debts;
mod finance;
mod income;
mod jalali;
mod legacy;
mod members;
mod prefs;
mod products;
mod profile;
mod reports;
mod throttle;
mod users;

use std::sync::Mutex;

use rusqlite::Connection;
use tauri::Manager;

use auth::User;

/// Shared application state, managed by Tauri.
pub struct AppState {
    pub db: Mutex<Connection>,
    pub current_user: Mutex<Option<User>>,
    pub data_dir: std::path::PathBuf,
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            // Early versions used a placeholder app identifier; keep their data.
            if let Err(e) = legacy::migrate_legacy_data(&data_dir) {
                eprintln!("Could not copy the database from the old folder: {e}");
            }
            let conn = accounts::open_last(&data_dir)?;
            app.manage(AppState {
                db: Mutex::new(conn),
                current_user: Mutex::new(None),
                data_dir: data_dir.clone(),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            auth::get_app_state,
            auth::set_language,
            auth::complete_setup,
            auth::login,
            auth::logout,
            auth::get_current_user,
            auth::change_my_password,
            members::list_members,
            members::create_member,
            members::update_member,
            members::set_member_active,
            members::check_in,
            members::check_in_many,
            members::list_today_check_ins,
            members::member_history,
            members::smart_alerts,
            audit::list_audit_log,
            users::list_staff,
            users::create_receptionist,
            users::remove_receptionist,
            users::reset_receptionist_password,
            billing::get_member_billing,
            billing::add_subscription,
            billing::renew_class_members,
            billing::list_member_subscriptions,
            billing::void_subscription,
            debts::list_member_debts,
            debts::add_debt,
            debts::record_debt_payment,
            debts::void_debt,
            debts::void_debt_payment,
            debts::debts_overview,
            classes::list_classes,
            classes::create_class,
            classes::update_class,
            classes::delete_class,
            classes::class_roster,
            classes::set_member_class,
            classes::current_class,
            members::dashboard_summary,
            club::update_club_name,
            prefs::get_theme,
            prefs::set_theme,
            prefs::get_font_size,
            prefs::set_font_size,
            prefs::get_receptionist_discount_limit,
            prefs::set_receptionist_discount_limit,
            profile::get_profile,
            profile::save_profile,
            datefix::bad_dates_overview,
            datefix::member_bad_dates,
            datefix::fix_member_dates,
            finance::list_plans,
            finance::create_plan,
            finance::update_plan_price,
            finance::list_expenses,
            finance::add_expense,
            finance::delete_expense,
            finance::list_recurring_expenses,
            finance::add_recurring_expense,
            finance::set_recurring_expense_active,
            finance::delete_recurring_expense,
            finance::apply_recurring_expenses,
            finance::report,
            reports::business_reports,
            backup::backup_database,
            backup::restore_database,
            backup::export_text_file,
            backup::get_auto_backup,
            backup::set_auto_backup,
            backup::run_auto_backup,
            income::list_services,
            income::add_service,
            income::update_service_price,
            income::set_service_active,
            income::list_income,
            income::add_income,
            income::delete_income,
            products::list_products,
            products::create_product,
            products::update_product,
            products::set_product_active,
            products::add_product_purchase,
            products::void_product_purchase,
            products::list_product_purchases,
            products::add_product_sale,
            products::void_product_sale,
            products::list_product_sales,
            products::get_product_sale,
            products::product_report,
            products::list_stock_movements,
            accounts::list_accounts,
            accounts::create_account,
            accounts::switch_account,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Gym Manager");
}
