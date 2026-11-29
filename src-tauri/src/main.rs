#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod access;
mod auth;
mod billing;
mod classes;
mod club;
mod db;
mod finance;
mod members;
mod prefs;
mod profile;
mod users;

use std::sync::Mutex;

use rusqlite::Connection;
use tauri::Manager;

use auth::User;

/// Shared application state, managed by Tauri.
pub struct AppState {
    pub db: Mutex<Connection>,
    pub current_user: Mutex<Option<User>>,
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            let conn = db::open(&data_dir.join("gym.db"))?;
            app.manage(AppState {
                db: Mutex::new(conn),
                current_user: Mutex::new(None),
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
            members::list_members,
            members::create_member,
            members::update_member,
            members::set_member_active,
            members::check_in,
            members::list_today_check_ins,
            users::list_staff,
            users::create_receptionist,
            users::remove_receptionist,
            billing::get_member_billing,
            billing::add_subscription,
            classes::list_classes,
            classes::create_class,
            classes::update_class,
            classes::delete_class,
            classes::class_roster,
            classes::set_member_class,
            classes::current_class,
            club::update_club_name,
            profile::get_profile,
            profile::save_profile,
            prefs::get_theme,
            prefs::set_theme,
            finance::list_plans,
            finance::update_plan_price,
            finance::list_expenses,
            finance::add_expense,
            finance::delete_expense,
            finance::report,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Gym Manager");
}
