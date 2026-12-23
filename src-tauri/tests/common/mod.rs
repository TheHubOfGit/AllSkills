//! A temporary home folder with an empty hub, so tests use the real app folders and settings.
#![allow(dead_code)]
use allskills::core::config::Config;
use allskills::core::manifest::{self, Entry, Manifest};
use allskills::core::{new_id, operations, paths, scan};
use std::fs;
use std::ops::Deref;
use std::path::{Path, PathBuf};

pub struct Fixture { pub config: Config, pub root: PathBuf }

impl Deref for Fixture {
    type Target = Config;
    fn deref(&self) -> &Config { &self.config }
}

impl Drop for Fixture {
    fn drop(&mut self) { let _ = fs::remove_dir_all(&self.root); }
}

pub fn markdown(name: &str, body: &str) -> String { format!("---\nname: {name}\ndescription: Use {name} for tests.\n---\n{body}\n") }

pub fn write(file: impl AsRef<Path>, text: &str) {
    fs::create_dir_all(file.as_ref().parent().unwrap()).unwrap();
    fs::write(file, text).unwrap();
}

pub fn read(file: impl AsRef<Path>) -> String { fs::read_to_string(file).unwrap() }

pub fn is_real(path: impl AsRef<Path>) -> bool { path.as_ref().exists() && !paths::is_link(path.as_ref()) }

#[cfg(unix)]
pub fn symlink(target: impl AsRef<Path>, link: impl AsRef<Path>) {
    fs::create_dir_all(link.as_ref().parent().unwrap()).unwrap();
    std::os::unix::fs::symlink(target, link).unwrap();
}

#[cfg(windows)]
pub fn symlink(target: impl AsRef<Path>, link: impl AsRef<Path>) {
    fs::create_dir_all(link.as_ref().parent().unwrap()).unwrap();
    if target.as_ref().is_file() { std::os::windows::fs::symlink_file(target, link).unwrap() } else { junction::create(target.as_ref(), link.as_ref()).unwrap() }
}

/// Removes a link itself, which Windows treats as a folder when it points to one.
pub fn remove_link(link: impl AsRef<Path>) {
    assert!(paths::is_link(link.as_ref()));
    fs::remove_file(&link).or_else(|_| fs::remove_dir(&link)).unwrap();
}

pub fn error<T>(result: Result<T, String>) -> String {
    match result { Ok(_) => panic!("this should have failed"), Err(error) => error }
}

#[track_caller]
pub fn fails<T>(result: Result<T, String>, expected: &str) {
    let error = error(result);
    assert!(error.contains(expected), "{error}");
}

impl Fixture {
    pub fn new() -> Self {
        let root = std::env::temp_dir().join(format!("allskills-test-{}", new_id()));
        fs::create_dir_all(&root).unwrap();
        let root = dunce::canonicalize(root).unwrap();
        let config = Config::read(root.clone(), root.join("settings.json"), None);
        manifest::save(&config.hub, &mut manifest::load(&config.hub).unwrap()).unwrap();
        Self { config, root }
    }

    /// A hub holding one linked-nowhere skill named planning.
    pub fn with_planning() -> Self {
        let f = Self::new();
        f.add("planning", |_| {});
        f
    }

    pub fn reload(&mut self) { self.config = Config::read(self.root.clone(), self.root.join("settings.json"), None) }

    pub fn manifest(&self) -> Manifest { manifest::load(&self.hub).unwrap() }

    pub fn manifest_file(&self) -> PathBuf { self.hub.join("manifest.json") }

    pub fn entry(&self, name: &str) -> Entry { self.manifest().skills[name].clone() }

    pub fn add(&self, name: &str, change: impl FnOnce(&mut Entry)) {
        write(self.hub.join(name).join("SKILL.md"), &markdown(name, "Do the thing."));
        let mut manifest = self.manifest();
        let mut entry = Entry::new(name, false);
        change(&mut entry);
        manifest.skills.insert(name.into(), entry);
        manifest::save(&self.hub, &mut manifest).unwrap();
    }

    pub fn tagged(&self, name: &str, tag: &str) { self.add(name, |entry| entry.tags = vec![tag.into()]) }

    /// A skill folder somewhere outside the hub.
    pub fn skill_in(&self, folder: impl AsRef<Path>, name: &str, body: &str) -> PathBuf {
        let path = folder.as_ref().join(name);
        write(path.join("SKILL.md"), &markdown(name, body));
        path
    }

    pub fn dirs(&self, app: &str) -> Vec<PathBuf> { self.app(app).unwrap().paths.clone() }

    pub fn at(&self, app: &str, name: &str) -> PathBuf { self.app(app).unwrap().primary.join(name) }

    pub fn link(&self, name: &str, app: &str) { operations::link_skill(self, name, app, None).unwrap() }

    /// Whether every folder the app reads has a working link to the skill.
    pub fn linked(&self, app: &str, name: &str) -> bool {
        self.dirs(app).iter().all(|folder| paths::points_to(&folder.join(name), &self.hub.join(name)))
    }

    pub fn unlinked(&self, app: &str, name: &str) -> bool { self.dirs(app).iter().all(|folder| !paths::occupied(&folder.join(name))) }

    pub fn outside(&self) -> Vec<scan::Outside> { scan::outside(self, &self.manifest()).unwrap() }

    /// Makes the next manifest save fail, as a full disk would.
    pub fn block_saving(&self) {
        let backup = self.hub.join("manifest.json.bak");
        let _ = fs::remove_file(&backup);
        fs::create_dir(backup).unwrap();
    }
}
