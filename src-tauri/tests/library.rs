#![cfg(unix)]
mod common;
use allskills::core::library::{self, Change, Plan, ProfileInput};
use allskills::core::trash::{self, Kind, Restored};
use allskills::core::{content, duplicates, installer_lock, manifest, millis, operations as ops, paths, scan};
use common::*;
use std::fs;
use std::process::Command;
use std::time::SystemTime;

/* Trash */

#[test]
fn a_removed_skill_returns_with_its_links_tags_and_id() {
    let f = Fixture::new();
    f.tagged("demo", "writing");
    f.link("demo", "gemini");
    f.link("demo", "claude");
    ops::pause_skill(&f, "demo", "claude").unwrap();
    let before = f.entry("demo");
    let id = ops::remove_skill(&f, "demo").unwrap();
    assert!(f.unlinked("gemini", "demo") && !f.hub.join("demo").exists());
    let items = trash::list(&f).unwrap();
    assert!(items.len() == 1 && items[0].id == id && items[0].kind == Kind::Skill && items[0].recoverable && !items[0].name_taken);
    assert_eq!(trash::restore(&f, &id, None).unwrap(), Restored { name: "demo".into(), paused: vec![] });
    let after = f.entry("demo");
    assert!(f.linked("gemini", "demo") && after.paused("claude").is_some());
    assert_eq!((after.id, after.tags), (before.id, before.tags));
    assert_eq!(trash::count(&f), 0);
}

#[test]
fn restoring_pauses_taken_links_and_asks_for_a_new_name() {
    let f = Fixture::new();
    f.add("demo", |_| {});
    f.link("demo", "claude");
    let id = ops::remove_skill(&f, "demo").unwrap();
    write(f.at("claude", "demo").join("SKILL.md"), "someone else");
    f.add("demo", |_| {});
    assert!(trash::list(&f).unwrap()[0].name_taken);
    fails(trash::restore(&f, &id, None), "already exists");
    assert_eq!(trash::restore(&f, &id, Some("demo-old")).unwrap(), Restored { name: "demo-old".into(), paused: vec!["claude".into()] });
    assert!(f.entry("demo-old").paused("claude").is_some());
    assert_eq!(read(f.at("claude", "demo").join("SKILL.md")), "someone else");
}

#[test]
fn removing_a_skill_with_a_missing_source_keeps_a_record() {
    let f = Fixture::new();
    f.add("gone", |_| {});
    fs::remove_dir_all(f.hub.join("gone")).unwrap();
    let id = ops::remove_skill(&f, "gone").unwrap();
    assert!(!trash::list(&f).unwrap()[0].recoverable);
    fails(trash::restore(&f, &id, None), "already missing");
}

#[test]
fn trash_deletion_checks_ids_and_expiry_is_opt_in() {
    let f = Fixture::new();
    f.add("demo", |_| {});
    let id = ops::remove_skill(&f, "demo").unwrap();
    for bad in ["..", "../..", "", "."] { fails(trash::delete(&f, &[id.clone(), bad.into()]), "Unknown trash item") }
    assert_eq!(trash::count(&f), 1, "one bad ID deletes nothing");
    let later = millis(SystemTime::now()) + 31 * 86_400_000;
    assert_eq!([0, 90, 30].map(|days| trash::expire(&f, days, later).unwrap()), [0, 0, 1]);
}

/* Files */

#[test]
fn editing_keeps_the_previous_version_and_refuses_stale_saves() {
    let f = Fixture::new();
    f.add("demo", |_| {});
    let file = f.hub.join("demo/SKILL.md");
    let before = read(&file);
    let opened = content::skill_file(&f, "demo", "SKILL.md").unwrap().hash;
    library::save_markdown(&f, "demo", "new text", &opened).unwrap();
    fails(library::save_markdown(&f, "demo", "stale", &opened), "changed on disk");
    assert_eq!(read(&file), "new text");
    ops::rename_skill(&f, "demo", "renamed").unwrap();
    let items = trash::list(&f).unwrap();
    assert!(items.len() == 1 && items[0].kind == Kind::Version && items[0].version_of.as_deref() == Some("renamed"));
    trash::restore(&f, &items[0].id, None).unwrap();
    assert_eq!(read(f.hub.join("renamed/SKILL.md")), before);
    let items = trash::list(&f).unwrap();
    assert!(items.len() == 1 && items[0].kind == Kind::Version, "the edited text is recoverable too");
    assert_eq!(fs::read_dir(f.hub.join("renamed")).unwrap().count(), 1, "no temporary files are left");
}

#[test]
fn file_reads_stay_inside_the_skill() {
    let f = Fixture::new();
    f.add("demo", |_| {});
    write(f.root.join("secret"), "secret");
    symlink(f.root.join("secret"), f.hub.join("demo/link.md"));
    for file in ["../manifest.json", "/etc/hosts", "link.md", ""] { fails(content::skill_file(&f, "demo", file), "this skill") }
    fails(content::skill_file(&f, "../demo", "SKILL.md"), "not found");
}

#[test]
fn folder_hashes_match_git() {
    let f = Fixture::new();
    let folder = f.root.join("repo");
    for (name, text) in [("a.txt", "a"), ("a/b.txt", "b"), ("a-b/c.txt", "c"), ("run.sh", "#!/bin/sh"), ("é.md", "é")] { write(folder.join(name), text) }
    fs::set_permissions(folder.join("run.sh"), std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();
    let git = |args: &[&str]| {
        let output = Command::new("git").args(["-c", "core.autocrlf=false"]).args(args).current_dir(&folder).output().unwrap();
        String::from_utf8(output.stdout).unwrap().trim().to_string()
    };
    git(&["init", "-q"]);
    git(&["add", "-A"]);
    assert_eq!(content::content_hash(&folder).unwrap(), git(&["write-tree"]));
}

/* Tags and profiles */

fn profile(f: &Fixture, name: &str, apps: &[&str], tag: Option<&str>) -> String {
    library::save_profile(f, ProfileInput { name: name.into(), apps: apps.iter().map(|app| app.to_string()).collect(), tag: tag.map(String::from), ..Default::default() }).unwrap()
}

fn changes(items: &[(&str, &str)]) -> Vec<Change> { items.iter().map(|(skill, app)| Change { skill: skill.to_string(), app: app.to_string() }).collect() }

/// The menu bar decides whether a profile is modified without planning a switch. Both must agree.
#[track_caller]
fn assert_modified(f: &Fixture, id: &str, expected: bool) {
    let state = library::state(f).unwrap();
    let plan = library::plan_profile(f, id).unwrap();
    let differs = !plan.activate.is_empty() || !plan.pause.is_empty() || !plan.blocked.is_empty();
    assert_eq!((state.active_profile.as_deref(), state.modified, differs), (Some(id), expected, expected));
}

#[test]
fn profiles_switch_notice_changes_survive_renames_and_switch_back() {
    let f = Fixture::new();
    for name in ["one", "two", "three"] { f.add(name, |_| {}) }
    for (skill, app) in [("one", "claude"), ("one", "gemini"), ("two", "claude"), ("two", "codex")] { f.link(skill, app) }
    let first = profile(&f, "First", &["claude", "gemini"], None);
    assert_modified(&f, &first, false);
    library::update_tags(&f, &["three".into()], &["Write Up".into()], &[]).unwrap();
    let second = profile(&f, "Second", &["claude"], Some("write-up"));
    let expected = Plan { activate: changes(&[("three", "claude")]), pause: changes(&[("one", "claude"), ("two", "claude")]), blocked: vec![] };
    assert_eq!(library::plan_profile(&f, &second).unwrap(), expected);
    assert_eq!(library::apply_profile(&f, &second).unwrap(), expected);
    assert!(f.linked("claude", "three") && f.unlinked("claude", "one"));
    assert!(f.linked("gemini", "one") && f.linked("codex", "two"), "other apps are untouched");
    ops::rename_skill(&f, "one", "uno").unwrap();
    library::apply_profile(&f, &first).unwrap();
    // Renaming keeps the name each app already uses for the link.
    assert!(paths::points_to(&f.at("claude", "one"), &f.hub.join("uno")));
    assert_modified(&f, &first, false);
    ops::pause_skill(&f, "two", "claude").unwrap();
    assert_modified(&f, &first, true);
    library::apply_profile(&f, &second).unwrap();
    library::switch_back(&f).unwrap();
    assert_modified(&f, &first, true);
    assert!(f.entry("two").paused("claude").is_some(), "switching back restores the exact earlier setup");
}

#[test]
fn always_on_skills_stay_and_pausing_everything_can_be_undone() {
    let f = Fixture::new();
    f.tagged("keep", "always-on");
    f.add("other", |_| {});
    f.link("keep", "claude");
    f.link("other", "claude");
    let id = profile(&f, "Empty", &["claude"], Some("unused"));
    library::apply_profile(&f, &id).unwrap();
    assert!(f.linked("claude", "keep") && f.unlinked("claude", "other"));
    assert_modified(&f, &id, false);
    library::pause_everything(&f).unwrap();
    assert!(f.unlinked("claude", "keep"));
    library::switch_back(&f).unwrap();
    assert!(f.linked("claude", "keep") && f.unlinked("claude", "other"));
}

#[test]
fn a_profile_leaves_taken_places_alone() {
    let f = Fixture::new();
    f.tagged("one", "x");
    f.tagged("two", "x");
    write(f.at("claude", "one").join("SKILL.md"), "mine");
    let id = profile(&f, "X", &["claude"], Some("x"));
    let plan = library::apply_profile(&f, &id).unwrap();
    assert_eq!((plan.activate.len(), plan.blocked.len()), (1, 1));
    assert_eq!(read(f.at("claude", "one").join("SKILL.md")), "mine");
}

#[test]
fn a_failed_switch_puts_every_link_back() {
    let f = Fixture::new();
    f.add("one", |_| {});
    f.tagged("two", "x");
    f.link("one", "claude");
    let id = profile(&f, "X", &["claude"], Some("x"));
    let before = read(f.manifest_file());
    f.block_saving();
    assert!(library::apply_profile(&f, &id).is_err());
    assert!(f.linked("claude", "one") && f.unlinked("claude", "two"));
    assert_eq!(read(f.manifest_file()), before);
}

/* Duplicates */

#[test]
fn identical_copies_combine_and_stay_in_every_app() {
    let f = Fixture::new();
    for app in ["claude", "codex", "gemini"] { for folder in f.dirs(app) { f.skill_in(folder, "dup", "x"); } }
    let plugin = f.skill_in(f.root.join(".gemini/config/plugins/pack/skills"), "dup", "x");
    f.skill_in(&f.dirs("claude")[0], "single", "x");
    let groups = duplicates::find(&f).unwrap();
    assert_eq!(groups.len(), 1);
    assert_eq!((groups[0].identical, groups[0].redundant, groups[0].copies.len()), (true, 4, 6));
    let result = duplicates::merge_identical(&f, &["dup".into()]);
    assert_eq!((result.count, result.failures.len()), (1, 0));
    for app in ["claude", "codex", "gemini"] { assert!(f.linked(app, "dup"), "{app}") }
    assert!(is_real(plugin), "plugin copies are untouched");
    assert_eq!(trash::list(&f).unwrap().iter().filter(|item| item.kind == Kind::Duplicate).count(), 4);
    assert_eq!(scan::check_links(&f, false).unwrap().remaining, 0);
    assert!(duplicates::find(&f).unwrap().is_empty());
}

#[test]
fn different_copies_need_a_choice_and_the_replaced_one_is_recoverable() {
    let f = Fixture::new();
    f.tagged("dup", "kept");
    f.link("dup", "codex");
    let other = f.skill_in(&f.dirs("claude")[0], "dup", "Newer.");
    let (hub, theirs) = (f.hub.join("dup"), other.to_str().unwrap());
    assert!(!duplicates::find(&f).unwrap()[0].identical);
    fails(duplicates::merge(&f, "dup", &other, false), "different");
    assert!(is_real(&other));
    assert_eq!(duplicates::compare_copies(&f, "dup", hub.to_str().unwrap(), theirs).unwrap()[0].path, "SKILL.md");
    fails(duplicates::compare_copies(&f, "dup", "/etc", theirs), "Scan again");
    duplicates::merge(&f, "dup", &other, true).unwrap();
    assert!(read(hub.join("SKILL.md")).contains("Newer"));
    assert!(f.linked("claude", "dup") && f.linked("codex", "dup"));
    assert_eq!(f.entry("dup").tags, ["kept"]);
    trash::restore(&f, &trash::list(&f).unwrap()[0].id, None).unwrap();
    assert!(read(hub.join("SKILL.md")).contains("Do the thing"));
}

#[test]
fn a_real_folder_in_place_of_a_link_can_be_combined() {
    let f = Fixture::new();
    f.add("dup", |_| {});
    f.link("dup", "claude");
    fs::remove_file(f.at("claude", "dup")).unwrap();
    f.skill_in(&f.dirs("claude")[0], "dup", "Reinstalled.");
    let groups = duplicates::find(&f).unwrap();
    assert_eq!((groups[0].identical, groups[0].redundant), (false, 1));
    duplicates::merge(&f, "dup", &f.hub.join("dup"), true).unwrap();
    assert!(f.linked("claude", "dup"));
}

#[test]
fn a_blocked_merge_changes_nothing() {
    let f = Fixture::new();
    let dirs = f.dirs("gemini");
    let copies = [f.skill_in(&f.dirs("claude")[0], "dup", "x"), f.skill_in(&dirs[0], "dup", "x")];
    symlink(f.skill_in(f.root.join("elsewhere"), "dup", "x"), dirs[1].join("dup"));
    let result = duplicates::merge_identical(&f, &["dup".into()]);
    assert_eq!(result.count, 0);
    assert!(result.failures[0].error.contains("links somewhere else"));
    assert!(copies.iter().all(is_real) && !f.hub.join("dup").exists());
    assert_eq!(trash::count(&f), 0);
}

#[test]
fn installer_records_are_optional() {
    let f = Fixture::new();
    assert!(installer_lock::read(&f).is_empty());
    write(f.root.join(".agents/.skill-lock.json"), "{ damaged");
    assert!(installer_lock::read(&f).is_empty());
    assert!(manifest::load(&f.hub).unwrap().skills.is_empty());
}
