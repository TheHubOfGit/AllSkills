use crate::app;
use crate::core::{commands, config::Config, library, manifest, scan, Result};
use std::sync::Mutex;
use tauri::menu::{CheckMenuItemBuilder, Menu, MenuBuilder, MenuItemBuilder};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Wry};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
use tauri_plugin_notification::NotificationExt;

const ID: &str = "library";

#[derive(PartialEq)]
enum Item { Label(String), Profile(String, String, bool), Action(&'static str, String), Separator }

const PROFILE: &str = "profile:";

/// The items shown now, so the menu is rebuilt only when it would differ.
static SHOWN: Mutex<Vec<Item>> = Mutex::new(Vec::new());

fn counted(count: usize, name: &str) -> Option<String> {
    (count > 0).then(|| format!("{count} {name}{}", if count == 1 { "" } else { "s" }))
}

fn library_items(config: &Config) -> Result<Vec<Item>> {
    // load manifest once and just count broken links instead of doing a full orphan scan
    let manifest = manifest::load(&config.hub)?;
    let state = library::state_from_manifest(config, &manifest)?;
    let mut items = vec![Item::Label(if state.profiles.is_empty() { "No profiles yet" } else { "Profiles" }.into())];
    for profile in state.profiles {
        let active = state.active_profile.as_ref() == Some(&profile.id);
        let name = if active && state.modified { format!("{} (modified)", profile.name) } else { profile.name };
        items.push(Item::Profile(profile.id, name, active));
    }
    items.push(Item::Separator);
    if let Some(previous) = state.previous { items.push(Item::Action("back", previous.name.map_or("Switch back".into(), |name| format!("Switch back to {name}")))) }
    items.push(Item::Action("pause", "Pause all skills".into()));
    let (broken, missing) = scan::health_counts(config, &manifest)?;
    let problems: Vec<String> = [counted(broken, "broken link"), counted(missing, "missing source")].into_iter().flatten().collect();
    if !problems.is_empty() { items.extend([Item::Separator, Item::Action("open", format!("⚠ {}", problems.join(", ")))]) }
    Ok(items)
}

fn build(app: &AppHandle, items: &[Item]) -> tauri::Result<Menu<Wry>> {
    let mut menu = MenuBuilder::new(app);
    for item in items {
        menu = match item {
            Item::Label(text) => menu.item(&MenuItemBuilder::new(text).enabled(false).build(app)?),
            Item::Profile(id, text, active) => menu.item(&CheckMenuItemBuilder::with_id(format!("{PROFILE}{id}"), text).checked(*active).build(app)?),
            Item::Action(id, text) => menu.item(&MenuItemBuilder::with_id(*id, text).build(app)?),
            Item::Separator => menu.separator(),
        };
    }
    menu.build()
}

/// Runs a change chosen from the menu, away from the main thread, and reports what happened.
fn change(app: &AppHandle, title: &'static str, work: impl FnOnce(&Config) -> Result<(Option<String>, library::Plan)> + Send + 'static) {
    let app = app.clone();
    std::thread::spawn(move || {
        let result = {
            let _guard = commands::changing();
            Config::load().and_then(|config| work(&config))
        };
        match result {
            Ok((name, plan)) => {
                let blocked = if plan.blocked.is_empty() { String::new() } else { format!(". {} couldn't be turned on; open AllSkills for details", plan.blocked.len()) };
                let body = format!("{} on, {} paused{blocked}.", plan.activate.len(), plan.pause.len());
                if let Err(error) = app.notification().builder().title(name.unwrap_or(title.into())).body(body).show() { eprintln!("Unable to show a notification: {error}") }
            }
            Err(error) => app.dialog().message(error).title("Couldn't change your skills").kind(MessageDialogKind::Error).show(|_| {}),
        }
        let _ = app.emit("skills:changed", ());
        // Choosing a profile flips its check mark even when nothing changed, so always rebuild.
        SHOWN.lock().unwrap_or_else(|e| e.into_inner()).clear();
        refresh(&app);
    });
}

fn choose(app: &AppHandle, id: &str) {
    match id {
        "open" => app::show_window(app),
        "quit" => app.exit(0),
        "back" => change(app, "Previous setup", |config| Ok((None, library::switch_back(config)?))),
        "pause" => change(app, "All skills paused", |config| Ok((None, library::pause_everything(config)?))),
        _ => if let Some(profile) = id.strip_prefix(PROFILE).map(String::from) {
            change(app, "Profile", move |config| {
                let name = library::state(config)?.profiles.into_iter().find(|item| item.id == profile).map(|item| item.name);
                Ok((name, library::apply_profile(config, &profile)?))
            })
        }
    }
}

/// macOS recolours a plain black shape to suit the menu bar.
#[cfg(target_os = "macos")]
fn tray_icon() -> TrayIconBuilder<Wry> { TrayIconBuilder::with_id(ID).icon_templated(tauri::include_image!("icons/tray.png")) }
/// Other systems don't, and black disappears on a dark taskbar.
#[cfg(not(target_os = "macos"))]
fn tray_icon() -> TrayIconBuilder<Wry> { TrayIconBuilder::with_id(ID).icon(tauri::include_image!("../build/icon.iconset/icon_32x32.png")) }

/// Call this from the main thread only during startup. It holds a lock while waiting for the main thread.
pub fn refresh(app: &AppHandle) {
    let guard = commands::reading();
    let config = Config::load();
    if config.as_ref().is_ok_and(|config| !config.show_menu_bar()) {
        app.remove_tray_by_id(ID);
        SHOWN.lock().unwrap_or_else(|e| e.into_inner()).clear();
        return;
    }
    let mut items = config.and_then(|config| library_items(&config))
        .unwrap_or_else(|_| vec![Item::Action("open", "⚠ Your library couldn't be read".into())]);
    drop(guard);
    items.extend([Item::Separator, Item::Action("open", "Open AllSkills".into()), Item::Action("quit", "Quit AllSkills".into())]);
    let mut shown = SHOWN.lock().unwrap_or_else(|e| e.into_inner());
    let tray = app.tray_by_id(ID);
    if tray.is_some() && *shown == items { return }
    let result = build(app, &items).and_then(|menu| match tray {
        Some(tray) => tray.set_menu(Some(menu)),
        None => tray_icon()
            .tooltip("AllSkills")
            .menu(&menu)
            .on_menu_event(|app, event| choose(app, event.id().as_ref()))
            .build(app).map(|_| ()),
    });
    match result {
        Ok(()) => *shown = items,
        Err(error) => eprintln!("Unable to update the menu bar item: {error}"),
    }
}
