//! Minimal stand-in for the pieces of the `tauri` crate that the backend modules use:
//! `tauri::State` and `#[tauri::command]`.
//!
//! In the sidecar the shared `AppState` is created in `main.rs` and handed to the command
//! functions as `State::new(&state)`, so `State` only needs to deref to the inner value.

pub use tauri_shim_macros::command;

use std::ops::Deref;

pub struct State<'r, T: Send + Sync + 'static>(&'r T);

impl<'r, T: Send + Sync + 'static> State<'r, T> {
    pub fn new(inner: &'r T) -> Self {
        State(inner)
    }
}

impl<'r, T: Send + Sync + 'static> Deref for State<'r, T> {
    type Target = T;

    fn deref(&self) -> &T {
        self.0
    }
}
