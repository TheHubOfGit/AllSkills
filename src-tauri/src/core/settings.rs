use super::config::{App, Config};
use super::{millis, operations, trash, Result};
use serde_json::{json, Map, Value};
use std::path::PathBuf;
use std::time::SystemTime;

const FIXED_HUB: &str = "SKM_HUB is set in the environment, so the app cannot change the hub path here.";

pub fn apply_retention(config: &Config) -> Result<usize> { trash::expire(config, config.trash_retention(), millis(SystemTime::now())) }

pub fn dismiss_setup(config: &mut Config) -> Result<Value> {
    config.store(Map::from_iter([("hubSetupPromptHandled".into(), true.into())]))?;
    Ok(config.hub_setup())
}

pub fn run_setup(config: &mut Config, migrate_legacy: bool) -> Result<Value> {
    if config.hub_source == "env" { return Err("SKM_HUB is set in the environment, so the app cannot manage hub creation here.".into()) }
    operations::init_hub(config, migrate_legacy)?;
    let status = dismiss_setup(config)?;
    Ok(json!({ "settings": config.settings(), "status": status }))
}

type Move = (String, PathBuf, PathBuf);

/// Folder changes for apps that stay. Apps that still have links can't be removed.
fn planned_moves(config: &Config, next: &[App]) -> Result<Vec<Move>> {
    let mut moves = vec![];
    for app in config.custom() {
        match next.iter().find(|item| item.id == app.id) {
            Some(item) if item.primary != app.primary => moves.push((app.id.clone(), app.primary.clone(), item.primary.clone())),
            Some(_) => {}
            None => match operations::managed_link_count(config, &app.id)? {
                0 => {}
                count => return Err(format!("Remove the {count} active or paused managed link{} for {} before deleting the app.", if count == 1 { "" } else { "s" }, app.label)),
            },
        }
    }
    Ok(moves)
}

fn change_apps(config: &mut Config, next: &[App]) -> Result<()> {
    let moves = planned_moves(config, next)?;
    let mut done: Vec<&Move> = vec![];
    let result = moves.iter().try_for_each(|item| {
        operations::migrate_app_folder(config, &item.0, &item.1, &item.2)?;
        done.push(item);
        Ok(())
    });
    let saved: Value = next.iter().map(|app| json!({ "id": app.id, "label": app.label, "path": app.primary })).collect();
    let Err(error) = result.and_then(|()| config.store(Map::from_iter([("customApps".into(), saved)]))) else { return Ok(()) };
    let failures: Vec<String> = done.into_iter().rev().filter_map(|(id, from, to)| operations::migrate_app_folder(config, id, to, from).err()).collect();
    Err(if failures.is_empty() { error } else { format!("{error} Some paths could not be restored: {}", failures.join("; ")) })
}

fn move_hub(config: &mut Config, next: PathBuf) -> Result<()> {
    let previous = config.hub.clone();
    operations::relocate_hub(config, &previous, &next)?;
    let changes = Map::from_iter([("hubPath".into(), json!(next)), ("hubSetupPromptHandled".into(), true.into())]);
    // A moved hub that isn't in the settings would look like an empty library.
    config.store(changes).map_err(|error| match operations::relocate_hub(config, &next, &previous) {
        Ok(()) => error,
        Err(failure) => format!("{error} Your hub is now at {}. {failure}", next.display()),
    })
}

/// Checks everything first, so an invalid value changes nothing.
pub fn update(config: &mut Config, patch: &Value) -> Result<()> {
    let patch = patch.as_object().ok_or("Settings must be an object.")?;
    let hidden = patch.get("hiddenAppIds").map(|ids| ids.as_array().and_then(|ids| ids.iter().map(Value::as_str).collect::<Option<Vec<_>>>())
        .ok_or("Hidden apps must be an array of app identifiers.")).transpose()?;
    let hub = patch.get("hubPath").map(|path| path.as_str().and_then(|path| config.expand(path)).ok_or("Hub path cannot be empty.")).transpose()?;
    if hub.is_some() && config.hub_source == "env" { return Err(FIXED_HUB.into()) }
    let retention = patch.get("trashRetentionDays");
    if retention.is_some_and(|days| ![Some(0), Some(30), Some(90)].contains(&days.as_u64())) { return Err("Choose a supported trash retention period.".into()) }
    let apps = patch.get("customApps").map(|apps| config.check_custom(apps)).transpose()?;
    let hub = hub.filter(|path| *path != config.hub);
    let changed = apps.as_ref().is_some_and(|apps| {
        let details = |app: &App| (app.id.clone(), app.label.clone(), app.primary.clone());
        apps.iter().map(details).ne(config.custom().into_iter().map(details))
    });
    if hub.is_some() && changed { return Err("Save custom app changes before moving the hub, so each migration can be recovered independently.".into()) }

    if let Some(apps) = apps.filter(|_| changed) { change_apps(config, &apps)? }
    if let Some(hub) = hub { move_hub(config, hub)? }

    let mut changes = Map::new();
    for (name, options) in [("theme", ["dark", "light"]), ("appIconTheme", ["dark", "light"]), ("defaultViewMode", ["grid", "kanban"])] {
        if let Some(value) = patch.get(name).filter(|value| options.iter().any(|option| *value == option)) { changes.insert(name.into(), value.clone()); }
    }
    for name in ["autoRefresh", "confirmDestructiveActions", "showMenuBar"] {
        if let Some(value) = patch.get(name).filter(|value| value.is_boolean()) { changes.insert(name.into(), value.clone()); }
    }
    if let Some(days) = retention { changes.insert("trashRetentionDays".into(), days.clone()); }
    if let Some(hidden) = hidden {
        let mut ids: Vec<String> = vec![];
        for id in hidden.iter().map(|id| id.trim().to_lowercase()) { if config.app(&id).is_some() && !ids.contains(&id) { ids.push(id) } }
        changes.insert("hiddenAppIds".into(), json!(ids));
    }
    if !changes.is_empty() { config.store(changes)? }
    if retention.is_some() { if let Err(error) = apply_retention(config) { eprintln!("Unable to clear expired trash: {error}") } }
    Ok(())
}
