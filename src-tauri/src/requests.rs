use crate::app;
use crate::core::{commands, config::Config, content, Result};
use regex::Regex;
use serde::Serialize;
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::{LazyLock, Mutex};
use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

/// Only plain documents open directly. Anything that could run is shown in its folder instead.
static OPENABLE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)\.(?:md|markdown|txt|json|ya?ml|toml|csv)$").unwrap());

fn value(data: impl Serialize) -> Result<Value> { serde_json::to_value(data).map_err(|error| error.to_string()) }

fn show_in_folder(path: PathBuf) -> Result<()> { tauri_plugin_opener::reveal_item_in_dir(path).map_err(|error| error.to_string()) }

fn open(path: PathBuf) -> Result<()> { tauri_plugin_opener::open_path(path, None::<&str>).map_err(|error| error.to_string()) }

fn open_file(args: &[Value]) -> Result<Value> {
    let argument = |index: usize| args.get(index).and_then(Value::as_str).ok_or("Choose a skill and file.");
    let file = content::file_path(&Config::load()?, argument(0)?, argument(1)?)?;
    let revealed = !OPENABLE.is_match(&file.to_string_lossy());
    if revealed { show_in_folder(file)? } else { open(file)? }
    Ok(json!({ "revealed": revealed }))
}

fn reveal(args: &[Value]) -> Result<()> {
    let path = args.first().and_then(Value::as_str).and_then(|path| Config::load().ok()?.expand(path)).ok_or("Path cannot be empty.")?;
    if path.exists() { return show_in_folder(path) }
    match path.parent().filter(|parent| parent.exists()) {
        Some(parent) => open(parent.to_path_buf()),
        None => Err(format!("Path does not exist: {}", path.display())),
    }
}

fn choose_folder<R: Runtime>(app: &AppHandle<R>) -> Result<Option<PathBuf>> {
    let folder = app.dialog().file().set_directory(Config::load()?.hub).set_can_create_directories(true).blocking_pick_folder();
    folder.map(|folder| folder.into_path().map_err(|error| error.to_string())).transpose()
}

#[cfg(target_os = "macos")]
fn choose_skill<R: Runtime>(app: &AppHandle<R>) -> Result<Option<PathBuf>> {
    let hub = Config::load()?.hub;
    let (send, receive) = std::sync::mpsc::channel();
    app.run_on_main_thread(move || { let _ = send.send(crate::macos::choose_file_or_folder(&hub)); }).map_err(|error| error.to_string())?;
    receive.recv().map_err(|error| error.to_string())
}
/// Other systems can't offer files and folders in one dialog, and nearly every skill is a folder.
#[cfg(not(target_os = "macos"))]
fn choose_skill<R: Runtime>(app: &AppHandle<R>) -> Result<Option<PathBuf>> { choose_folder(app) }

/// Attached to the window, which can't be used until the question is answered. One at a time: a second counts as "no".
fn confirm(app: &AppHandle, args: &[Value]) -> bool {
    static ASKING: Mutex<()> = Mutex::new(());
    let Ok(_asking) = ASKING.try_lock() else { return false };
    let question = args.first().and_then(Value::as_str).unwrap_or_default();
    let dialog = app.dialog().message(question).title("AllSkills").kind(MessageDialogKind::Warning).buttons(MessageDialogButtons::OkCancel);
    match app.get_webview_window("main") { Some(window) => dialog.parent(&window), None => dialog }.blocking_show()
}

/// A development build would register a file that moves.
const CAN_OPEN_AT_LOGIN: bool = !cfg!(debug_assertions);

fn opens_at_login(app: &AppHandle) -> bool { CAN_OPEN_AT_LOGIN && app.autolaunch().is_enabled().unwrap_or(false) }

fn set_open_at_login(app: &AppHandle, patch: Option<&Value>) -> Result<()> {
    let Some(wanted) = patch.and_then(|patch| patch["launchAtLogin"].as_bool()) else { return Ok(()) };
    if !CAN_OPEN_AT_LOGIN || wanted == opens_at_login(app) { return Ok(()) }
    let manager = app.autolaunch();
    if wanted { manager.enable() } else { manager.disable() }.map_err(|error| format!("Your other settings were saved, but Open at login couldn't be changed: {error}"))
}

/// Requests that need the window or the system, then everything else.
fn handle(app: &AppHandle, channel: &str, args: &[Value]) -> Result<Value> {
    if channel == "library:openFile" { return open_file(args) }
    let mut data = commands::run(channel, args)?;
    let changed = ["settings:update", "settings:runHubSetup"].contains(&channel);
    let login = if channel == "settings:update" { set_open_at_login(app, args.first()) } else { Ok(()) };
    if changed { app::settings_changed(app) }
    login?;
    let settings = if channel == "settings:runHubSetup" { data.get_mut("settings") } else { Some(&mut data) };
    if let Some(value) = settings.and_then(|settings| settings.get_mut("launchAtLogin")) { *value = opens_at_login(app).into() }
    Ok(data)
}

/// One entry point, using the same channel names and reply shapes as the Electron app. Runs off the main thread.
#[tauri::command(async)]
pub fn request(app: AppHandle, channel: String, args: Vec<Value>) -> Result<Value> {
    let beside_ok = |name: &str, result: Result<Value>| match result {
        Ok(data) => json!({ "ok": true, name: data }),
        Err(error) => json!({ "ok": false, "error": error }),
    };
    match channel.as_str() {
        // These two reply without an envelope.
        "app:getMasterPath" => value(Config::load()?.hub),
        "app:getApps" => value(Config::load()?.apps),
        "app:confirm" => Ok(confirm(&app, &args).into()),
        "settings:chooseHubDirectory" => Ok(beside_ok("path", choose_folder(&app).and_then(value))),
        "settings:chooseSkillPath" => Ok(beside_ok("path", choose_skill(&app).and_then(value))),
        "app:revealPath" => Ok(beside_ok("path", reveal(&args).map(|()| Value::Null))),
        _ => Ok(commands::reply(&channel, handle(&app, &channel, &args))),
    }
}
