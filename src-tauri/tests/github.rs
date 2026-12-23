#![cfg(unix)]
mod common;
use allskills::core::github::{self, Source};
use allskills::core::trash::{self, Kind};
use allskills::core::{operations as ops, Result};
use common::*;
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;
use std::process::Command;

/// Answers like GitHub from files in memory, using Git itself for the hashes.
struct Remote { folder: PathBuf, commit: String, files: BTreeMap<String, String>, extra: Vec<Value>, corrupt: bool }

impl Remote {
    fn new(f: &Fixture, files: &[(&str, String)]) -> Self {
        let remote = Self {
            folder: f.root.join("remote"), commit: "c".repeat(40), extra: vec![], corrupt: false,
            files: files.iter().map(|(name, text)| (name.to_string(), text.clone())).collect(),
        };
        fs::create_dir(&remote.folder).unwrap();
        remote.git(&["init", "-q"]);
        remote
    }

    fn set(&mut self, name: &str, text: impl Into<String>) { self.files.insert(name.into(), text.into()); }

    fn git(&self, args: &[&str]) -> String {
        let output = Command::new("git").args(["-c", "core.autocrlf=false"]).args(args).current_dir(&self.folder).output().unwrap();
        assert!(output.status.success());
        String::from_utf8(output.stdout).unwrap().trim().into()
    }

    fn fetch(&self, url: &str) -> Result<Vec<u8>> {
        if let Some(path) = url.strip_prefix("https://raw.githubusercontent.com/o/r/") {
            let name = percent_encoding::percent_decode_str(path.split_once('/').unwrap().1).decode_utf8().unwrap().into_owned();
            return Ok(if self.corrupt { "tampered".into() } else { self.files[&name].clone().into_bytes() });
        }
        for item in fs::read_dir(&self.folder).unwrap().flatten().filter(|item| item.file_name() != ".git") {
            if item.path().is_dir() { fs::remove_dir_all(item.path()).unwrap() } else { fs::remove_file(item.path()).unwrap() }
        }
        for (name, text) in &self.files { write(self.folder.join(name), text) }
        self.git(&["add", "-A"]);
        let root = self.git(&["write-tree"]);
        let reply = if url.contains("/commits/") { json!({ "sha": self.commit, "commit": { "tree": { "sha": root } } }) } else {
            let mut tree: Vec<Value> = self.git(&["ls-tree", "-r", "-t", "-l", &root]).lines().map(|line| {
                let (meta, path) = line.split_once('\t').unwrap();
                let meta: Vec<&str> = meta.split_whitespace().collect();
                json!({ "mode": meta[0], "type": meta[1], "sha": meta[2], "size": meta[3].parse::<u64>().ok(), "path": path })
            }).collect();
            tree.extend(self.extra.iter().cloned());
            json!({ "tree": tree, "truncated": false })
        };
        Ok(serde_json::to_vec(&reply).unwrap())
    }

    fn states(&self, f: &Fixture) -> Vec<(&'static str, bool)> {
        github::check_updates(f, &|url| self.fetch(url)).unwrap().iter().map(|update| (update.state, update.edited)).collect()
    }

    fn update(&self, f: &Fixture) -> github::StagedUpdate { github::stage_update(f, &|url| self.fetch(url), "demo").unwrap() }

    fn install(&self, f: &Fixture, path: &str, apps: &[String]) -> github::Installed {
        let stage = github::stage_skills(f, &|url| self.fetch(url), "o/r", &self.commit, &[path.into()]).unwrap();
        github::install(f, &stage.token, apps).unwrap()
    }
}

fn staging(f: &Fixture) -> usize { fs::read_dir(f.hub.join(".staging")).map_or(0, |items| items.count()) }

#[test]
fn links_are_parsed_strictly() {
    let source = |repo: &str, reference: &str, path: &str| Source { repo: repo.into(), reference: reference.into(), path: path.into() };
    for (link, expected) in [
        ("owner/repo", source("owner/repo", "", "")),
        ("https://github.com/owner/repo.git", source("owner/repo", "", "")),
        ("https://github.com/o/r/tree/main/skills/demo/", source("o/r", "main", "skills/demo")),
        ("https://github.com/o/r/blob/main/skills/demo/SKILL.md", source("o/r", "main", "skills/demo")),
    ] { assert_eq!(github::parse_source(link).unwrap(), expected) }
    for bad in ["https://evil.example/github.com/o/r", "https://github.com.evil.example/o/r", "nope", "", "https://github.com/o"] { fails(github::parse_source(bad), "GitHub link") }
}

#[test]
fn skills_install_then_update_without_losing_local_edits() {
    let f = Fixture::new();
    let mut remote = Remote::new(&f, &[("README.md", "hi".into()), ("skills/demo/SKILL.md", markdown("demo", "One.")), ("skills/demo/scripts/run it.sh", "echo hi".into())]);
    let listing = github::list(&f, &|url| remote.fetch(url), "o/r").unwrap();
    let found = &listing.skills[0];
    assert_eq!((listing.skills.len(), found.name.as_str(), found.files, found.scripts, &found.problem), (1, "demo", 2, 1, &None));
    let stage = github::stage_skills(&f, &|url| remote.fetch(url), "o/r", &listing.commit, &["skills/demo".into()]).unwrap();
    assert!(!f.hub.join("demo").exists(), "nothing is installed before review");
    assert!(github::read_staged(&stage.token, "demo", "SKILL.md").unwrap().content.contains("One."));
    let result = github::install(&f, &stage.token, &["claude".into()]).unwrap();
    assert_eq!((result.installed, result.failures.len()), (vec!["demo".to_string()], 0));
    assert!(f.linked("claude", "demo") && staging(&f) == 0);
    fails(github::install(&f, &stage.token, &[]), "expired");

    remote.set("README.md", "unrelated");
    assert_eq!(remote.states(&f), [("current", false)]);
    remote.set("skills/demo/SKILL.md", markdown("demo", "Two."));
    write(f.hub.join("demo/notes.md"), "my notes");
    assert_eq!(remote.states(&f), [("available", true)]);
    let update = remote.update(&f);
    let mut changes: Vec<(&str, &str)> = update.changes.iter().map(|change| (change.path.as_str(), change.change)).collect();
    changes.sort();
    assert!(update.edited);
    assert_eq!(changes, [("SKILL.md", "changed"), ("notes.md", "removed")]);
    github::finish_update(&f, &update.token, "skip").unwrap();
    assert_eq!(remote.states(&f)[0].0, "current");
    assert_eq!(github::finish_update(&f, &remote.update(&f).token, "both").unwrap().as_deref(), Some("demo-local"));
    assert!(read(f.hub.join("demo/SKILL.md")).contains("Two."));
    assert_eq!(read(f.hub.join("demo-local/notes.md")), "my notes");
    assert_eq!(remote.states(&f), [("current", false)]);

    remote.set("skills/demo/SKILL.md", markdown("demo", "Three."));
    github::finish_update(&f, &remote.update(&f).token, "replace").unwrap();
    assert!(f.linked("claude", "demo") && staging(&f) == 0);
    let version = trash::list(&f).unwrap().into_iter().find(|item| item.kind == Kind::Version).unwrap();
    trash::restore(&f, &version.id, None).unwrap();
    assert!(read(f.hub.join("demo/SKILL.md")).contains("Two."));
    assert_eq!(remote.states(&f)[0].0, "available", "an older version can be updated again");
}

#[test]
fn tampered_linked_and_unsafe_downloads_are_refused() {
    let f = Fixture::new();
    let mut remote = Remote::new(&f, &[("demo/SKILL.md", markdown("demo", "x"))]);
    let stage = |remote: &Remote| github::stage_skills(&f, &|url| remote.fetch(url), "o/r", &remote.commit, &["demo".into()]).map(|_| ());
    remote.corrupt = true;
    fails(stage(&remote), "didn't download correctly");
    assert_eq!(staging(&f), 0);
    remote.corrupt = false;
    for (path, mode) in [("demo/link", "120000"), ("demo/../../escape", "100644"), ("demo/skill.MD", "100644"), ("demo/.git/hooks", "100644"), ("demo/a\\b", "100644")] {
        remote.extra = vec![json!({ "path": path, "mode": mode, "type": "blob", "sha": "x" })];
        assert!(github::list(&f, &|url| remote.fetch(url), "o/r").unwrap().skills[0].problem.is_some(), "{path}");
        fails(stage(&remote), "can't be installed");
        assert_eq!(staging(&f), 0);
    }
}

#[test]
fn problems_are_reported_without_blocking_the_rest() {
    let f = Fixture::with_planning();
    let mut remote = Remote::new(&f, &[("a/SKILL.md", markdown("a", "x")), ("planning/SKILL.md", markdown("planning", "x"))]);
    write(f.at("claude", "a").join("SKILL.md"), "mine");
    let result = remote.install(&f, "a", &["claude".into(), "codex".into()]);
    assert_eq!((result.installed.len(), result.failures.len()), (1, 1));
    assert!(f.linked("codex", "a") && read(f.at("claude", "a").join("SKILL.md")) == "mine");
    let result = remote.install(&f, "planning", &[]);
    assert!(result.installed.is_empty() && result.failures[0].error.contains("already has a skill"));
    remote.files.remove("a/SKILL.md");
    assert_eq!(remote.states(&f)[0].0, "missing");
    let offline = github::check_updates(&f, &|_| Err("GitHub couldn't be reached.".into())).unwrap();
    assert_eq!(offline[0].state, "failed");
}

#[test]
fn an_update_can_be_abandoned_or_its_skill_removed() {
    let f = Fixture::new();
    let mut remote = Remote::new(&f, &[("demo/SKILL.md", markdown("demo", "One."))]);
    remote.install(&f, "demo", &[]);
    remote.set("demo/SKILL.md", markdown("demo", "Two."));
    github::discard(&remote.update(&f).token).unwrap();
    assert!(staging(&f) == 0 && read(f.hub.join("demo/SKILL.md")).contains("One."));
    let update = remote.update(&f);
    ops::remove_skill(&f, "demo").unwrap();
    fails(github::finish_update(&f, &update.token, "replace"), "no longer in the hub");
    github::clear_staging(&f).unwrap();
    assert_eq!(staging(&f), 0);
}
