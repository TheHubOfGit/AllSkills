#![cfg(unix)]
mod common;
use allskills::core::config::{Config, RootKind};
use allskills::core::{operations as ops, settings, trash};
use common::*;
use serde_json::{json, Value};
use std::fs;

impl Fixture {
    fn set(&mut self, patch: Value) -> Result<Value, String> { settings::update(&mut self.config, &patch).map(|()| self.config.settings()) }
}

#[test]
fn antigravity_keeps_its_old_identifier_and_reads_three_folders() {
    let f = Fixture::new();
    let app = f.app("gemini").unwrap();
    assert_eq!(app.label, "Antigravity");
    assert_eq!(app.paths, [".gemini/config/skills", ".gemini/antigravity/skills", ".gemini/skills"].map(|path| f.root.join(path)));
    let kinds: Vec<RootKind> = app.discovery_roots.iter().map(|root| root.source).collect();
    assert!(kinds == [RootKind::Plugin, RootKind::BuiltIn, RootKind::Cli, RootKind::Plugin]);
    for root in &app.discovery_roots { assert!(f.folders().contains(&root.path) && !app.paths.contains(&root.path)) }
    assert_eq!(f.app("claude").unwrap().primary, f.root.join(".claude/skills"));
    assert_eq!(f.app("hermes").unwrap().primary, f.root.join(".hermes/skills"));
}

#[test]
fn defaults_apply_without_a_settings_file() {
    let settings = Fixture::new().settings();
    assert_eq!((&settings["theme"], &settings["appIconTheme"], &settings["trashRetentionDays"]), (&json!("dark"), &json!("dark"), &json!(0)));
    assert_eq!((&settings["hiddenAppIds"], &settings["customApps"], &settings["showMenuBar"]), (&json!([]), &json!([]), &json!(true)));
}

#[test]
fn only_valid_choices_are_saved() {
    let mut f = Fixture::new();
    assert_eq!(f.set(json!({ "appIconTheme": "light" })).unwrap()["appIconTheme"], "light");
    assert_eq!(f.set(json!({ "appIconTheme": "unknown" })).unwrap()["appIconTheme"], "light");
    assert_eq!(f.set(json!({ "hiddenAppIds": ["claude", "missing", "claude"] })).unwrap()["hiddenAppIds"], json!(["claude"]));
    for patch in [Value::Null, json!([]), json!({ "theme": "light", "hiddenAppIds": "claude" }), json!({ "theme": "light", "trashRetentionDays": 1 })] {
        assert!(f.set(patch).is_err());
        assert_eq!(f.settings()["theme"], "dark");
    }
}

#[test]
fn unknown_settings_survive_and_a_damaged_file_is_kept() {
    let mut f = Fixture::new();
    let file = f.root.join("settings.json");
    write(&file, r#"{"future":{"a":1},"theme":"light"}"#);
    f.set(json!({ "autoRefresh": false })).unwrap();
    let saved: Value = serde_json::from_str(&read(&file)).unwrap();
    assert_eq!(saved, json!({ "future": { "a": 1 }, "theme": "light", "autoRefresh": false }));
    write(&file, "{ damaged");
    fails(f.set(json!({ "theme": "dark" })), "nothing was saved");
    assert_eq!(read(&file), "{ damaged");
}

#[test]
fn custom_apps_are_checked() {
    let f = Fixture::new();
    let check = |id: &str, path: &str| f.check_custom(&json!([{ "id": id, "label": "App", "path": path }]));
    assert_eq!(check("windsurf", "~/.windsurf/skills").unwrap()[0].primary, f.root.join(".windsurf/skills"));
    fails(check("claude", "~/.other/skills").map(|_| ()), "already in use");
    fails(check("my_app", "~/.other/skills").map(|_| ()), "must start with a letter");
    fails(check("another", "~/.claude/skills").map(|_| ()), "already assigned");
}

#[test]
fn a_custom_app_moves_with_its_links_and_cannot_be_dropped_with_them() {
    let mut f = Fixture::with_planning();
    f.set(json!({ "customApps": [{ "id": "windsurf", "label": "Windsurf", "path": "~/old" }] })).unwrap();
    f.link("planning", "windsurf");
    fails(f.set(json!({ "theme": "light", "customApps": [] })), "Remove the 1 active or paused managed link ");
    assert_eq!(f.settings()["theme"], "dark", "nothing is saved in part");
    let next = json!([{ "id": "windsurf", "label": "Windsurf Next", "path": f.root.join("new") }]);
    assert_eq!(f.set(json!({ "customApps": next })).unwrap()["customApps"], next);
    assert!(f.linked("windsurf", "planning") && f.root.join("new/planning").is_symlink() && !f.root.join("old/planning").is_symlink());
    ops::unlink_skill(&f, "planning", "windsurf").unwrap();
    assert_eq!(f.set(json!({ "customApps": [] })).unwrap()["customApps"], json!([]));
}

#[test]
fn moving_the_hub_is_undone_if_it_cannot_be_saved() {
    let mut f = Fixture::with_planning();
    f.link("planning", "claude");
    let (old, next, file) = (f.hub.clone(), f.root.join("next"), f.root.join("settings.json"));
    write(&file, "{ damaged");
    assert!(f.set(json!({ "hubPath": next })).is_err());
    assert!(f.hub == old && f.linked("claude", "planning") && !next.exists());
    fs::remove_file(&file).unwrap();
    f.set(json!({ "hubPath": next })).unwrap();
    f.reload();
    assert!(f.hub == next && f.linked("claude", "planning") && !old.exists());
}

#[test]
fn the_environment_decides_the_hub_when_set() {
    let f = Fixture::new();
    let mut config = Config::read(f.root.clone(), f.root.join("settings.json"), Some("~/elsewhere"));
    assert_eq!((config.hub.clone(), config.hub_source), (f.root.join("elsewhere"), "env"));
    fails(settings::update(&mut config, &json!({ "hubPath": "~/x" })), "SKM_HUB");
}

#[test]
fn choosing_a_retention_period_clears_older_trash() {
    let mut f = Fixture::with_planning();
    let id = ops::remove_skill(&f, "planning").unwrap();
    let old = format!("1000000000000-{}", id.split_once('-').unwrap().1);
    fs::rename(f.hub.join(".trash").join(&id), f.hub.join(".trash").join(old)).unwrap();
    assert_eq!(settings::apply_retention(&f).unwrap(), 0);
    assert_eq!(f.set(json!({ "trashRetentionDays": 30 })).unwrap()["trashRetentionDays"], 30);
    assert_eq!(trash::count(&f), 0);
}

#[test]
fn setup_can_bring_in_the_older_shared_folder() {
    let mut f = Fixture::new();
    fs::remove_dir_all(&f.hub).unwrap();
    f.skill_in(f.root.join(".agents/skills"), "old", "x");
    assert_eq!(f.hub_setup()["shouldPrompt"], true);
    settings::run_setup(&mut f.config, true).unwrap();
    assert!(f.hub.join("old/SKILL.md").exists() && !f.legacy_hub().exists());
    assert_eq!(f.hub_setup()["shouldPrompt"], false);
}
