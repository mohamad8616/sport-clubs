//! Minimal stand-in for the `#[tauri::command]` attribute.
//!
//! The Electron sidecar compiles the existing backend modules (src-tauri/src/*.rs) without
//! depending on Tauri. In Tauri the attribute only generates the glue that deserialises
//! arguments and registers the command; the function bodies themselves are untouched. The
//! sidecar dispatcher does that glue by hand, so the attribute expands to the item as-is.

use proc_macro::TokenStream;

#[proc_macro_attribute]
pub fn command(_attr: TokenStream, item: TokenStream) -> TokenStream {
    item
}
