use crate::core::{commands, config::Config, github, settings};
use crate::{requests, tray, watcher};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::Sender;
use std::sync::OnceLock;
use tauri::webview::{Color, NewWindowResponse, PageLoadEvent};
use tauri::{AppHandle, Emitter, Manager, RunEvent, WebviewUrl, WebviewWindowBuilder, WindowEvent};

const WINDOW: &str = "main";
static CREATING: AtomicBool = AtomicBool::new(false);
static WATCHER: OnceLock<Sender<()>> = OnceLock::new();
/// Passed when the system opens the app at login.
const AT_LOGIN: &str = "--at-login";

fn open_external(url: &tauri::Url) {
    if !matches!(url.scheme(), "http" | "https") { return }
    if let Err(error) = tauri_plugin_opener::open_url(url.as_str(), None::<&str>) { eprintln!("Unable to open an external link: {error}") }
}

/// Shows the icon chosen in Settings. The one in the app's file never changes.
pub fn apply_icon(app: &AppHandle) {
    let light = Config::load().is_ok_and(|config| config.light_icon());
    let png: &'static [u8] = if light { include_bytes!("../icons/app-light.png") } else { include_bytes!("../icons/app-dark.png") };
    #[cfg(target_os = "macos")]
    let _ = app.run_on_main_thread(move || crate::macos::set_dock_icon(png));
    #[cfg(not(target_os = "macos"))]
    if let (Some(window), Ok(icon)) = (app.get_webview_window(WINDOW), tauri::image::Image::from_bytes(png)) { let _ = window.set_icon(icon); }
}

/// The folders, icon or menu bar setting may be different now.
pub fn settings_changed(app: &AppHandle) {
    apply_icon(app);
    if let Some(check) = WATCHER.get() { let _ = check.send(()); }
    let _ = app.emit("skills:changed", ());
    tray::refresh(app);
}

/// Drops anything downloaded for a review that was never finished.
fn clear_downloads() {
    let _guard = commands::changing();
    if let Err(error) = Config::load().and_then(|config| github::clear_staging(&config)) { eprintln!("Unable to clear unfinished downloads: {error}") }
}

/// With the window closed, the app lives in the menu bar alone. Without a menu bar item the Dock stays, as the only way back.
#[cfg(target_os = "macos")]
fn set_dock_visible(app: &AppHandle, visible: bool) {
    use tauri::ActivationPolicy::{Accessory, Regular};
    let _ = app.set_activation_policy(if visible { Regular } else { Accessory });
}
#[cfg(not(target_os = "macos"))]
fn set_dock_visible(_app: &AppHandle, _visible: bool) {}

fn create_window(app: &AppHandle) -> tauri::Result<()> {
    let builder = WebviewWindowBuilder::new(app, WINDOW, WebviewUrl::default())
        .title("AllSkills")
        .inner_size(1360.0, 800.0)
        .min_inner_size(760.0, 600.0)
        .background_color(Color(15, 17, 23, 255))
        .visible(false)
        .on_page_load(|window, payload| {
            if payload.event() == PageLoadEvent::Finished { let _ = window.show().and_then(|()| window.set_focus()); }
        })
        // The window only ever shows the bundled interface. macOS also asks here about links that
        // open a new window, and never reaches the handler below once they are refused.
        .on_navigation(|url| {
            let inside = url.scheme() == "tauri" || url.host_str() == Some("tauri.localhost");
            if !inside { open_external(url) }
            inside
        })
        .on_new_window(|url, _| {
            open_external(&url);
            NewWindowResponse::Deny
        });
    #[cfg(target_os = "macos")]
    let builder = builder.title_bar_style(tauri::TitleBarStyle::Overlay).hidden_title(true)
        .traffic_light_position(tauri::LogicalPosition::new(18.0, 22.0));
    builder.build().map(|_| ())
}

pub fn show_window(app: &AppHandle) {
    set_dock_visible(app, true);
    if let Some(window) = app.get_webview_window(WINDOW) {
        let _ = window.unminimize().and_then(|()| window.show()).and_then(|()| window.set_focus());
        return;
    }
    // stop two clicks at once from trying to make two main windows
    if CREATING.swap(true, Ordering::AcqRel) { return }
    // Creating a window inside an event handler can deadlock on Windows.
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if app.get_webview_window(WINDOW).is_none() {
            if let Err(error) = create_window(&app) { eprintln!("Unable to open the window: {error}") }
            // macOS returns to the icon in the app's file whenever the Dock item comes back.
            apply_icon(&app);
        }
        CREATING.store(false, Ordering::Release);
    });
}

fn on_event(app: &AppHandle, event: RunEvent) {
    match event {
        RunEvent::WindowEvent { event: WindowEvent::Destroyed, .. } => {
            if Config::load().is_ok_and(|config| config.show_menu_bar()) { set_dock_visible(app, false) }
            std::thread::spawn(clear_downloads);
        }
        // No exit code means the last window closed, rather than the user quitting.
        RunEvent::ExitRequested { api, code: None, .. } if cfg!(target_os = "macos") => api.prevent_exit(),
        // Let a change in progress finish, and don't start another. The lock is held until the process ends.
        RunEvent::Exit => std::mem::forget(commands::changing()),
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { has_visible_windows: false, .. } => show_window(app),
        _ => {}
    }
}

pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show_window(app)))
        .plugin(tauri_plugin_autostart::Builder::new().arg(AT_LOGIN).app_name("AllSkills").build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .invoke_handler(tauri::generate_handler![requests::request])
        .setup(|app| {
            let handle = app.handle().clone();
            clear_downloads();
            let config = Config::load();
            if let Err(error) = config.as_ref().map_err(String::clone).and_then(settings::apply_retention) { eprintln!("Unable to clear expired trash: {error}") }
            // Opened at login, the menu bar item is enough until the window is wanted.
            let hidden = cfg!(target_os = "macos") && std::env::args().any(|argument| argument == AT_LOGIN) && config.is_ok_and(|config| config.show_menu_bar());
            if hidden { set_dock_visible(&handle, false) } else { show_window(&handle) }
            tray::refresh(&handle);
            let check = watcher::watch(|| Config::load().map(|config| config.folders()).unwrap_or_default(), move || {
                let _ = handle.emit("skills:changed", ());
                tray::refresh(&handle);
            });
            let _ = WATCHER.set(check);
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("AllSkills couldn't start");
    app.run(on_event);
}
