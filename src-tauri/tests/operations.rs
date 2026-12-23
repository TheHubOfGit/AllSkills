mod common;
use allskills::core::manifest;
use allskills::core::{operations as ops, paths::points_to, scan, trash};
use common::*;
use std::fs;

const UNSAFE: [&str; 8] = ["../escape", "/tmp/escape", ".", "..", "__proto__", "constructor", "manifest.json", "a\\b"];

fn healthy(f: &Fixture) -> bool { scan::check_links(f, false).unwrap().remaining == 0 }

#[test]
fn shared_sources_and_destinations_are_invalid() {
    let check = |skills: serde_json::Value| manifest::parse(&serde_json::to_vec(&serde_json::json!({ "version": 1, "skills": skills })).unwrap());
    let entry = |path: &str, links: serde_json::Value| serde_json::json!({ "type": "directory", "path": path, "links": links });
    let shared = if cfg!(windows) { "C:\\shared" } else { "/shared" };
    let taken = serde_json::json!({ "gemini": shared });
    fails(check(serde_json::json!({ "a": entry("same/", serde_json::json!({})), "b": entry("same", serde_json::json!({})) })), "same source");
    fails(check(serde_json::json!({ "a": entry("a/", taken.clone()), "b": entry("b/", taken.clone()) })), "Multiple active connections");
    let mut own = entry("a/", taken);
    own["sourceLinks"] = serde_json::json!([shared]);
    fails(check(serde_json::json!({ "a": own })), "Multiple active connections");
}

#[test]
fn links_reach_every_folder_an_app_reads() {
    let f = Fixture::with_planning();
    f.link("planning", "gemini");
    assert!(f.linked("gemini", "planning"));
    assert_eq!(f.dirs("gemini").len(), 3);
    assert_eq!(f.entry("planning").links["gemini"], f.at("gemini", "planning").to_string_lossy());
    ops::unlink_skill(&f, "planning", "gemini").unwrap();
    assert!(f.unlinked("gemini", "planning"));
    assert!(f.entry("planning").links.is_empty());
}

#[test]
fn folders_that_are_aliases_count_once() {
    let f = Fixture::with_planning();
    let dirs = f.dirs("gemini");
    fs::create_dir_all(&dirs[0]).unwrap();
    for alias in &dirs[1..] { symlink(&dirs[0], alias) }
    f.skill_in(&dirs[0], "outside", "x");
    assert_eq!(f.outside().iter().filter(|skill| skill.name == "outside").count(), 1);
    f.link("planning", "gemini");
    ops::rename_skill(&f, "planning", "renamed").unwrap();
    assert!(points_to(&dirs[0].join("planning"), &f.hub.join("renamed")));
    ops::pause_skill(&f, "renamed", "gemini").unwrap();
    assert!(f.unlinked("gemini", "planning"));
    ops::resume_skill(&f, "renamed", "gemini").unwrap();
    ops::remove_skill(&f, "renamed").unwrap();
    assert!(f.unlinked("gemini", "planning"));
    assert!(dirs[1].is_symlink());
    // The name collides with a hub skill, and the shared folder is only read once.
    f.add("planning", |_| {});
    write(dirs[0].join("planning.md"), "x");
    let (imported, failures) = ops::import_all(&f, Some("gemini")).unwrap();
    assert_eq!((imported, failures.len()), (vec!["outside".to_string()], 1));
}

#[test]
fn separate_copies_with_one_name_stay_visible() {
    let f = Fixture::new();
    for folder in &f.dirs("gemini")[..2] { f.skill_in(folder, "outside", "x"); }
    let found = f.outside();
    assert_eq!(found.len(), 2);
    assert_ne!(found[0].path, found[1].path);
}

#[test]
fn installed_packages_are_found_but_never_changed() {
    let f = Fixture::with_planning();
    let gemini = f.root.join(".gemini");
    let (plugins, cli) = (gemini.join("config/plugins"), gemini.join("antigravity-cli/skills"));
    f.skill_in(plugins.join("bundle/skills"), "review", "x");
    f.skill_in(plugins.join("bundle/skills/review/examples"), "not-another-skill", "x");
    f.skill_in(&plugins, "root-skill", "x");
    write(plugins.join("root-skill/plugin.json"), "{}");
    f.skill_in(plugins.join("root-skill/skills"), "bundled-skill", "x");
    f.skill_in(gemini.join("antigravity/builtin/skills"), "generative-ui", "x");
    let cached = f.skill_in(f.root.join("plugin-cache/skills"), "linked-skill", "x");
    symlink(f.root.join("plugin-cache"), plugins.join("linked-package"));
    symlink(&plugins, plugins.join("cycle"));
    write(cli.join("format.md"), "# Format");
    let before = read(f.manifest_file());
    let found = f.outside();
    let mut names: Vec<&str> = found.iter().map(|skill| skill.name.as_str()).collect();
    names.sort();
    assert_eq!(names, ["bundled-skill", "format", "generative-ui", "linked-skill", "review", "root-skill"]);
    assert!(found.iter().all(|skill| skill.read_only.is_some()));
    assert_eq!(ops::import_all(&f, Some("gemini")).unwrap().0.len(), 0);
    for path in [plugins.join("bundle/skills/review"), cli.join("format.md"), plugins.join("linked-package/skills/linked-skill"), cached] {
        fails(ops::import_skill(&f, path.to_str().unwrap()), "managed by Antigravity");
        assert!(is_real(path));
    }
    assert_eq!(read(f.manifest_file()), before);
}

#[test]
fn a_missing_mirror_is_reported_and_repaired() {
    let f = Fixture::with_planning();
    f.link("planning", "gemini");
    remove_link(f.dirs("gemini")[1].join("planning"));
    let library = scan::library(&f).unwrap();
    let link = &library.skills[0].links["gemini"];
    assert!(link.healthy && link.incomplete);
    assert_eq!((library.broken, scan::health_counts(&f, &f.manifest()).unwrap()), (0, (0, 0)));
    let check = scan::check_links(&f, false).unwrap();
    assert_eq!((check.healthy, check.broken, check.incomplete, check.remaining), (2, 0, 1, 0));
    let repair = scan::check_links(&f, true).unwrap();
    assert_eq!((repair.fixed, repair.incomplete, repair.remaining), (1, 0, 0));
    assert!(f.linked("gemini", "planning") && !scan::library(&f).unwrap().skills[0].links["gemini"].incomplete);
}

#[test]
fn a_link_is_broken_without_the_main_copy_or_when_a_copy_is_taken() {
    let f = Fixture::with_planning();
    f.link("planning", "gemini");
    let broken = || {
        let library = scan::library(&f).unwrap();
        assert_eq!(library.broken, scan::health_counts(&f, &f.manifest()).unwrap().0);
        assert_eq!(library.broken == 0, healthy(&f));
        library.broken
    };
    let dirs = f.dirs("gemini");
    remove_link(dirs[0].join("planning"));
    assert_eq!(broken(), 1);
    assert_eq!(scan::check_links(&f, true).unwrap().fixed, 1);
    assert_eq!(broken(), 0);
    remove_link(dirs[2].join("planning"));
    f.skill_in(&dirs[2], "planning", "different");
    assert_eq!(broken(), 1);
}

#[test]
fn links_in_cursors_built_in_folder_stay_managed() {
    let f = Fixture::new();
    let link = f.root.join(".cursor/skills-cursor/planning");
    f.add("planning", |entry| { entry.links.insert("cursor".into(), link.to_string_lossy().into_owned()); });
    symlink(f.hub.join("planning"), &link);
    let library = scan::library(&f).unwrap();
    assert!(library.skills[0].links["cursor"].healthy && !library.skills[0].links["cursor"].incomplete);
    assert_eq!(scan::check_links(&f, true).unwrap().fixed, 0);
    assert!(f.unlinked("cursor", "planning"));
    remove_link(&link);
    assert_eq!(scan::check_links(&f, true).unwrap().fixed, 1);
    ops::pause_skill(&f, "planning", "cursor").unwrap();
    assert!(!link.is_symlink());
    ops::resume_skill(&f, "planning", "cursor").unwrap();
    assert!(f.linked("cursor", "planning") && !link.is_symlink());
}

#[test]
fn linking_again_moves_a_link_out_of_cursors_built_in_folder() {
    let f = Fixture::new();
    let link = f.root.join(".cursor/skills-cursor/planning");
    f.add("planning", |entry| { entry.links.insert("cursor".into(), link.to_string_lossy().into_owned()); });
    symlink(f.hub.join("planning"), &link);
    f.link("planning", "cursor");
    assert!(f.linked("cursor", "planning") && !link.is_symlink());
}

#[test]
fn cursors_own_skills_are_listed_but_never_changed() {
    let f = Fixture::with_planning();
    let built_in = f.root.join(".cursor/skills-cursor");
    let own = f.skill_in(&built_in, "create-rule", "x");
    let mine = f.skill_in(f.root.join(".cursor/skills"), "mine", "x");
    // A link here doesn't make the skill it points to Cursor's.
    let elsewhere = f.skill_in(f.root.join("elsewhere"), "shared", "x");
    symlink(&elsewhere, built_in.join("shared"));
    let mut found: Vec<(String, bool)> = f.outside().into_iter().map(|skill| (skill.name, skill.read_only.is_some())).collect();
    found.sort();
    assert_eq!(found, [("create-rule".into(), true), ("mine".into(), false), ("shared".into(), true)]);
    fails(ops::import_skill(&f, own.to_str().unwrap()), "managed by Cursor");
    assert_eq!(ops::import_all(&f, Some("cursor")).unwrap().0, ["mine"]);
    assert!(is_real(&own) && f.linked("cursor", "mine") && mine.is_symlink());
    ops::import_skill(&f, elsewhere.to_str().unwrap()).unwrap();
}

#[test]
fn a_custom_app_keeps_cursors_folder() {
    let mut f = Fixture::with_planning();
    let folder = f.root.join(".cursor/skills");
    let saved = serde_json::json!([{ "id": "mine", "label": "Mine", "path": folder }, { "id": "other", "label": "Other", "path": f.root.join("other") }]);
    fails(f.check_custom(&saved).map(|_| ()), "already assigned");
    write(f.root.join("settings.json"), &serde_json::json!({ "customApps": saved }).to_string());
    f.reload();
    assert_eq!(f.custom().len(), 2);
    assert_eq!(f.dirs("cursor"), [f.root.join(".cursor/skills-cursor")]);
    assert!(f.check_custom(&saved).is_ok());
    f.link("planning", "mine");
    f.link("planning", "cursor");
    assert!(f.linked("mine", "planning") && f.linked("cursor", "planning"));
}

#[test]
fn dangling_links_are_repaired_everywhere() {
    let f = Fixture::with_planning();
    f.link("planning", "gemini");
    for folder in f.dirs("gemini") {
        remove_link(folder.join("planning"));
        symlink(f.hub.join("missing"), folder.join("planning"));
    }
    let library = scan::library(&f).unwrap();
    assert!(!library.skills[0].links["gemini"].healthy);
    assert_eq!(f.outside().len(), 0);
    assert_eq!(scan::check_links(&f, true).unwrap().fixed, 3);
    assert!(f.linked("gemini", "planning"));
}

#[test]
fn repair_never_replaces_a_real_folder() {
    let f = Fixture::with_planning();
    f.link("planning", "claude");
    remove_link(f.at("claude", "planning"));
    write(f.at("claude", "planning").join("mine.txt"), "keep");
    let result = scan::check_links(&f, true).unwrap();
    assert_eq!((result.fixed, result.failures.len()), (0, 1));
    assert_eq!(read(f.at("claude", "planning").join("mine.txt")), "keep");
}

#[test]
fn listing_reports_a_missing_source_without_dropping_it() {
    let f = Fixture::with_planning();
    fs::remove_dir_all(f.hub.join("planning")).unwrap();
    let before = read(f.manifest_file());
    let library = scan::library(&f).unwrap();
    assert!(library.skills.len() == 1 && library.skills[0].source_missing);
    assert_eq!(read(f.manifest_file()), before);
}

#[test]
fn links_to_a_missing_source_are_still_ours_to_remove() {
    let f = Fixture::new();
    for name in ["paused", "removed"] {
        f.add(name, |_| {});
        f.link(name, "claude");
        fs::remove_dir_all(f.hub.join(name)).unwrap();
    }
    ops::pause_skill(&f, "paused", "claude").unwrap();
    ops::remove_skill(&f, "removed").unwrap();
    assert!(f.unlinked("claude", "paused") && f.unlinked("claude", "removed"));
}

#[test]
fn a_damaged_manifest_is_never_overwritten() {
    let f = Fixture::with_planning();
    let backup = f.hub.join("manifest.json.bak");
    fs::write(f.manifest_file(), "{ invalid").unwrap();
    fs::write(&backup, "last good copy").unwrap();
    fails(ops::init_hub(&f, false), "manifest has been preserved");
    fails(manifest::save(&f.hub, &mut manifest::parse(br#"{"version":1,"skills":{}}"#).unwrap()), "manifest has been preserved");
    assert_eq!((read(f.manifest_file()).as_str(), read(backup).as_str()), ("{ invalid", "last good copy"));
}

#[test]
fn unknown_manifest_fields_survive_a_save() {
    let f = Fixture::new();
    write(f.manifest_file(), r#"{"version":1,"future":{"a":1},"skills":{"a":{"type":"directory","path":"a/","links":{},"note":"kept"}}}"#);
    manifest::save(&f.hub, &mut f.manifest()).unwrap();
    let saved: serde_json::Value = serde_json::from_str(&read(f.manifest_file())).unwrap();
    assert_eq!((&saved["future"]["a"], &saved["skills"]["a"]["note"]), (&1.into(), &"kept".into()));
}

#[test]
fn unsafe_names_and_paths_are_refused() {
    let f = Fixture::with_planning();
    for name in UNSAFE {
        fails(ops::rename_skill(&f, "planning", name), "plain file name");
        fails(ops::link_skill(&f, "planning", "gemini", Some(name)), "plain file name");
    }
    write(f.manifest_file(), &read(f.manifest_file()).replace("planning/", "../unrelated/"));
    fails(ops::remove_skill(&f, "planning"), "Manifest path");
    assert!(f.hub.join("planning").exists());
}

#[test]
fn imports_keep_both_copies_on_a_collision() {
    let f = Fixture::with_planning();
    let incoming = f.skill_in(f.root.join("incoming"), "planning", "Different.");
    fails(ops::import_skill(&f, incoming.to_str().unwrap()), "Both copies have been preserved");
    assert!(read(incoming.join("SKILL.md")).contains("Different"));
    assert!(read(f.hub.join("planning/SKILL.md")).contains("Do the thing"));
    // Importing everything reports it and carries on.
    f.skill_in(&f.dirs("gemini")[0], "planning", "Incoming.");
    write(f.at("gemini", "fresh.md"), "fresh");
    let (imported, failures) = ops::import_all(&f, Some("gemini")).unwrap();
    assert_eq!(imported, ["fresh"]);
    assert!(failures.len() == 1 && failures[0].error.contains("Both copies"));
    assert!(is_real(f.at("gemini", "planning")));
}

#[test]
fn the_hub_itself_cannot_be_imported() {
    let f = Fixture::with_planning();
    let alias = f.root.join("alias");
    symlink(&f.hub, &alias);
    for source in [f.hub.clone(), f.root.clone(), f.hub.join("planning"), alias.join("planning")] {
        fails(ops::import_skill(&f, source.to_str().unwrap()), "outside the shared hub");
    }
    fails(ops::relocate_hub(&f, &f.hub, &alias.join("nested")), "cannot be moved into itself");
    assert!(f.hub.join("planning").exists());
}

#[test]
fn a_blocked_mirror_undoes_the_links_made_before_it() {
    let f = Fixture::with_planning();
    let dirs = f.dirs("gemini");
    write(dirs[2].join("planning"), "unrelated");
    fails(ops::link_skill(&f, "planning", "gemini", None), "already exists");
    assert!(!dirs[0].join("planning").exists() && !dirs[1].join("planning").exists());
    assert_eq!(read(dirs[2].join("planning")), "unrelated");
    assert!(f.entry("planning").links.is_empty());
}

#[test]
fn a_failed_save_undoes_the_change() {
    let f = Fixture::with_planning();
    let (single, batch) = (f.root.join("original.md"), f.at("codex", "batch.md"));
    write(&single, "keep me");
    write(&batch, "me too");
    f.link("planning", "claude");
    f.block_saving();
    assert!(ops::link_skill(&f, "planning", "gemini", None).is_err());
    assert!(ops::import_skill(&f, single.to_str().unwrap()).is_err());
    assert!(ops::import_all(&f, None).is_err());
    assert!(ops::set_app_paused(&f, "claude", true).is_err());
    assert!(ops::rename_skill(&f, "planning", "other").is_err());
    assert!(ops::remove_skill(&f, "planning").is_err());
    assert!(f.unlinked("gemini", "planning") && f.linked("claude", "planning"));
    assert!(is_real(&single) && is_real(&batch));
    assert_eq!((read(single).as_str(), read(batch).as_str()), ("keep me", "me too"));
    assert!(!f.hub.join("original.md").exists() && !f.hub.join("batch.md").exists() && !f.hub.join("other").exists());
    assert_eq!(trash::count(&f), 0);
}

#[test]
fn renaming_keeps_extensions_and_link_names() {
    let f = Fixture::new();
    write(f.root.join("notes.md"), "# Notes");
    ops::import_skill(&f, f.root.join("notes.md").to_str().unwrap()).unwrap();
    ops::link_skill(&f, "notes", "gemini", Some("my-notes.md")).unwrap();
    ops::rename_skill(&f, "notes", "guide").unwrap();
    assert_eq!(f.entry("guide").path, "guide.md");
    assert!(points_to(&f.at("gemini", "my-notes.md"), &f.hub.join("guide.md")));
    assert!(points_to(&f.root.join("notes.md"), &f.hub.join("guide.md")));
    ops::pause_skill(&f, "guide", "gemini").unwrap();
    ops::rename_skill(&f, "guide", "handbook").unwrap();
    ops::resume_skill(&f, "handbook", "gemini").unwrap();
    assert!(points_to(&f.at("gemini", "my-notes.md"), &f.hub.join("handbook.md")));
}

#[test]
fn a_blocked_rename_puts_links_back() {
    let f = Fixture::with_planning();
    f.link("planning", "gemini");
    fs::create_dir(f.hub.join("occupied")).unwrap();
    fails(ops::rename_skill(&f, "planning", "occupied"), "already exists");
    assert!(f.linked("gemini", "planning"));
}

#[test]
fn a_paused_place_taken_by_something_else_is_left_alone() {
    let f = Fixture::with_planning();
    let place = f.at("gemini", "planning");
    f.link("planning", "gemini");
    ops::pause_skill(&f, "planning", "gemini").unwrap();
    write(&place, "new owner");
    let result = ops::set_app_paused(&f, "gemini", false).unwrap();
    assert_eq!((result.count, result.failures.len()), (0, 1));
    assert!(f.entry("planning").paused("gemini").is_some());
    ops::unlink_skill(&f, "planning", "gemini").unwrap();
    assert!(f.entry("planning").paused("gemini").is_none());
    let id = ops::remove_skill(&f, "planning").unwrap();
    assert_eq!(read(place), "new owner");
    assert!(f.hub.join(".trash").join(id).join("planning/SKILL.md").exists());
}

#[test]
fn moving_the_hub_takes_every_link_along() {
    let f = Fixture::with_planning();
    write(f.root.join("notes.md"), "notes");
    ops::import_skill(&f, f.root.join("notes.md").to_str().unwrap()).unwrap();
    f.link("planning", "gemini");
    let (next, occupied) = (f.root.join("next"), f.root.join("occupied"));
    write(occupied.join("precious.txt"), "keep");
    fails(ops::relocate_hub(&f, &f.hub, &occupied), "not empty");
    assert!(f.linked("gemini", "planning"));
    ops::relocate_hub(&f, &f.hub, &next).unwrap();
    for folder in f.dirs("gemini") { assert!(points_to(&folder.join("planning"), &next.join("planning"))) }
    assert!(points_to(&f.root.join("notes.md"), &next.join("notes.md")));
    assert!(!f.hub.exists());
    assert_eq!(read(occupied.join("precious.txt")), "keep");
}

#[test]
fn an_app_folder_change_moves_its_links() {
    let f = Fixture::with_planning();
    let (old, next, blocked) = (f.dirs("claude")[0].clone(), f.root.join("next"), f.root.join("blocked"));
    f.link("planning", "claude");
    assert_eq!(ops::managed_link_count(&f, "claude").unwrap(), 1);
    write(blocked.join("planning"), "unrelated");
    fails(ops::migrate_app_folder(&f, "claude", &old, &blocked), "already exists");
    assert!(f.linked("claude", "planning"));
    ops::migrate_app_folder(&f, "claude", &old, &next).unwrap();
    assert!(f.unlinked("claude", "planning") && points_to(&next.join("planning"), &f.hub.join("planning")));
    ops::migrate_app_folder(&f, "claude", &next, &old).unwrap();
    ops::pause_skill(&f, "planning", "claude").unwrap();
    assert_eq!(ops::managed_link_count(&f, "claude").unwrap(), 1);
    ops::migrate_app_folder(&f, "claude", &old, &next).unwrap();
    assert_eq!(f.entry("planning").paused("claude").unwrap(), next.join("planning").to_str().unwrap());
    assert!(!next.join("planning").is_symlink());
}

#[test]
fn an_entry_without_an_id_gets_one_before_it_is_needed() {
    let f = Fixture::with_planning();
    let strip = || {
        let mut value: serde_json::Value = serde_json::from_str(&read(f.manifest_file())).unwrap();
        value["skills"]["planning"].as_object_mut().unwrap().remove("id");
        write(f.manifest_file(), &value.to_string());
    };
    strip();
    let opened = allskills::core::content::skill_file(&f, "planning", "SKILL.md").unwrap();
    allskills::core::library::save_markdown(&f, "planning", "edited", &opened.hash).unwrap();
    let items = trash::list(&f).unwrap();
    assert!(items[0].recoverable, "the version before the edit can be restored");
    trash::restore(&f, &items[0].id, None).unwrap();
    assert!(read(f.hub.join("planning/SKILL.md")).contains("Do the thing"));
}

#[test]
fn sharing_puts_a_skill_in_the_hub_and_links_every_visible_app() {
    let mut f = Fixture::new();
    write(f.root.join("settings.json"), r#"{"hiddenAppIds":["openclaw"]}"#);
    f.reload();
    let everywhere = |f: &Fixture, name: &str| f.apps.iter().filter(|app| app.id != "openclaw").all(|app| f.linked(&app.id, name)) && f.unlinked("openclaw", name);
    // Written straight into the hub, then shared by name.
    f.skill_in(&f.hub, "drafted", "x");
    let (name, shared) = ops::share(&f, "drafted").unwrap();
    assert_eq!((name.as_str(), shared.count, shared.failures.len()), ("drafted", f.apps.len() - 1, 0));
    assert!(everywhere(&f, "drafted") && is_real(f.hub.join("drafted")));
    // Created in one app's folder.
    let made = f.skill_in(&f.dirs("claude")[0], "made", "x");
    ops::share(&f, made.to_str().unwrap()).unwrap();
    assert!(everywhere(&f, "made") && is_real(f.hub.join("made")));
    // Doing it again, by link or name, changes nothing. A paused link stays paused.
    ops::pause_skill(&f, "made", "codex").unwrap();
    assert_eq!(ops::share(&f, made.to_str().unwrap()).unwrap().1.count, f.apps.len() - 2);
    assert!(f.unlinked("codex", "made") && healthy(&f));
}

#[test]
fn sharing_reports_what_is_in_the_way_and_never_replaces_it() {
    let f = Fixture::new();
    let own = f.skill_in(&f.dirs("codex")[0], "drafted", "different");
    f.skill_in(&f.hub, "drafted", "x");
    let (_, shared) = ops::share(&f, "drafted").unwrap();
    assert_eq!((shared.count, shared.failures.len(), shared.failures[0].name.as_str()), (f.apps.len() - 1, 1, "Codex"));
    assert!(is_real(&own) && read(own.join("SKILL.md")).contains("different"));
    let before = read(f.manifest_file());
    fails(ops::share(&f, "missing"), "does not exist");
    fs::create_dir_all(f.hub.join("empty")).unwrap();
    fails(ops::share(&f, "empty"), "no SKILL.md");
    write(f.hub.join("vague/SKILL.md"), "---\nname: vague\n---\n");
    fails(ops::share(&f, "vague"), "needs a description");
    assert_eq!(read(f.manifest_file()), before);
}
