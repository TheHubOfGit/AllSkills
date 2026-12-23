pub mod app;
pub mod core;
#[cfg(target_os = "macos")]
mod macos;
mod requests;
mod tray;
mod watcher;
