use super::config::{App, Config, RootKind};
use super::manifest::{self, Manifest};
use super::metadata::{self, Issue};
use super::paths::{base_name, canonical, is_link, link_location, managed, occupied, points_to_with_real, Cache};
use super::transaction::Transaction;
use super::{Failure, Result};
use indexmap::IndexMap;
use serde::Serialize;
use serde_json::Value;
use std::borrow::Cow;
use std::cmp::Ordering;
use std::collections::{HashMap, HashSet};
use std::fs::DirEntry;
use std::path::{Path, PathBuf};
use unicode_normalization::{char::is_combining_mark, UnicodeNormalization};

#[derive(Serialize)]
pub struct Link {
    pub path: String,
    pub healthy: bool,
    /// The app can use the skill, but one of its other folders has no copy of the link.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub incomplete: bool,
}

/// `Absent` is a missing extra copy of a link that works where the app looks first.
#[derive(Clone, Copy, PartialEq)]
enum CopyState { Works, Absent, Broken }

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Skill {
    pub name: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub path: String,
    pub hub_path: PathBuf,
    pub source_missing: bool,
    pub description: String,
    pub links: IndexMap<String, Link>,
    pub inactive: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    pub tags: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub origin: Option<Value>,
    pub issues: Vec<Issue>,
    pub listed_chars: usize,
    pub full_chars: usize,
}

/// A skill in an app's folder that the hub does not manage.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Outside {
    pub name: String,
    pub app: String,
    pub path: PathBuf,
    pub is_symlink: bool,
    pub description: String,
    pub listed_chars: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub read_only: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source: Option<RootKind>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Library {
    pub skills: Vec<Skill>,
    pub total: usize,
    pub healthy: usize,
    pub broken: usize,
    pub orphans: usize,
    pub orphan_details: Vec<Outside>,
}

/// Punctuation, then digits, then letters ignoring case and accents, matching the order the Electron app shows.
pub fn compare_names(a: &str, b: &str, by_number: bool) -> Ordering {
    const PUNCTUATION: &str = "_-,;:!?.'\"()[]{}@*/\\&#%`^+<=>|~$";
    let rank = |c: char| match PUNCTUATION.find(c) {
        Some(index) => (0, index as u32),
        None if c.is_ascii_digit() => (1, c as u32),
        None => (2, c.to_lowercase().next().unwrap_or(c) as u32),
    };
    // skip unicode nfd allocation when strings are plain ascii
    fn letters(name: &str) -> Cow<'_, str> {
        if name.is_ascii() { Cow::Borrowed(name) }
        else { Cow::Owned(name.nfd().filter(|c| !is_combining_mark(*c)).collect()) }
    }
    let (plain_a, plain_b) = (letters(a), letters(b));
    let (mut left, mut right) = (plain_a.chars().peekable(), plain_b.chars().peekable());
    loop {
        let (Some(x), Some(y)) = (left.peek().copied(), right.peek().copied()) else {
            let ended = left.peek().is_some().cmp(&right.peek().is_some());
            // Plain before accented, then lowercase before uppercase.
            return ended.then_with(|| (a != plain_a.as_ref()).cmp(&(b != plain_b.as_ref()))).then_with(|| b.cmp(a));
        };
        let order = if by_number && x.is_ascii_digit() && y.is_ascii_digit() {
            let number = |chars: &mut std::iter::Peekable<std::str::Chars>| {
                let digits: String = std::iter::from_fn(|| chars.next_if(char::is_ascii_digit)).collect();
                digits.trim_start_matches('0').to_string()
            };
            let (x, y) = (number(&mut left), number(&mut right));
            x.len().cmp(&y.len()).then_with(|| x.cmp(&y))
        } else {
            left.next();
            right.next();
            rank(x).cmp(&rank(y))
        };
        if order.is_ne() { return order }
    }
}

pub fn entries(folder: &Path) -> Vec<DirEntry> {
    let mut items: Vec<DirEntry> = std::fs::read_dir(folder).into_iter().flatten().flatten().collect();
    items.sort_by_key(DirEntry::file_name);
    items
}

/// Finds skills installed by an app's own packages, which are never moved or managed.
fn discover(app: &App) -> Vec<(String, PathBuf, RootKind)> {
    fn visit(folder: &Path, known_real: Option<PathBuf>, source: RootKind, seen: &mut HashSet<PathBuf>, found: &mut Vec<(String, PathBuf, RootKind)>) {
        // reuse parent realpath for regular subdirs so we dont call canonicalize on everything
        let location = match known_real {
            Some(real) => real,
            None => {
                if !folder.is_dir() { return }
                let Ok(real) = dunce::canonicalize(folder) else { return };
                real
            }
        };
        if !seen.insert(location.clone()) { return }
        let mut items: Vec<DirEntry> = std::fs::read_dir(folder).into_iter().flatten().flatten().collect();
        let has = |names: &[&str]| items.iter().any(|item| names.iter().any(|name| item.file_name() == *name));
        if has(&["SKILL.md", "Skill.md", "skill.md"]) {
            found.push((base_name(folder), folder.to_path_buf(), source));
            // Some plugins contain a root skill and more skills in their bundle.
            if source == RootKind::Plugin && has(&["plugin.json"]) && has(&["skills"]) { visit(&folder.join("skills"), None, source, seen, found) }
            return;
        }
        items.sort_by_key(DirEntry::file_name);
        for item in &items {
            let name = item.file_name().to_string_lossy().into_owned();
            if name.starts_with('.') || ["node_modules", "__pycache__", "vendor"].contains(&name.as_str()) { continue }
            let Ok(kind) = item.file_type() else { continue };
            let path = item.path();
            if source == RootKind::Cli && name.to_lowercase().ends_with(".md") {
                if kind.is_file() || (kind.is_symlink() && path.is_file()) {
                    found.push((name[..name.len() - 3].to_string(), path, source));
                }
            } else if kind.is_dir() {
                visit(&path, Some(location.join(item.file_name())), source, seen, found);
            } else if kind.is_symlink() {
                visit(&path, None, source, seen, found);
            }
        }
    }
    let (mut seen, mut found) = (HashSet::new(), vec![]);
    for root in &app.discovery_roots { visit(&root.path, None, root.source, &mut seen, &mut found) }
    found
}

/// Folders installed by an app's own packages, which are never imported.
pub struct ReadOnly { roots: Vec<(PathBuf, String)>, real: Vec<(PathBuf, String)> }

impl ReadOnly {
    pub fn new(config: &Config, cache: &mut Cache) -> Result<Self> {
        let roots: Vec<(PathBuf, String)> = config.apps.iter()
            .flat_map(|app| app.discovery_roots.iter().map(|root| (root.path.clone(), app.label.clone()))).collect();
        // A linked plugin may live in a package cache outside its registration root.
        // A link in a built-in folder says nothing about who owns the skill it points to.
        let packages = config.apps.iter().flat_map(|app| discover(app).into_iter()
            .filter(|(_, _, source)| *source != RootKind::BuiltIn).map(|(_, path, _)| (path, app.label.clone())));
        let real = roots.iter().cloned().chain(packages).map(|(path, label)| Ok((canonical(&path, cache)?, label))).collect::<Result<_>>()?;
        Ok(Self { roots, real })
    }

    /// The name of the app whose package holds this path, if any.
    pub fn owner(&self, path: &Path, cache: &mut Cache) -> Result<Option<&str>> {
        let real = canonical(path, cache)?;
        Ok(self.roots.iter().find(|(root, _)| path.starts_with(root)).or_else(|| self.real.iter().find(|(root, _)| real.starts_with(root)))
            .map(|(_, label)| label.as_str()))
    }
}

struct Scanner<'a> {
    config: &'a Config,
    cache: Cache,
    folders: HashMap<String, Vec<(PathBuf, PathBuf)>>,
    tracked: HashSet<PathBuf>,
}

impl Scanner<'_> {
    /// Each of an app's folders with its real location.
    fn app_folders(&mut self, app: &App) -> Result<Vec<(PathBuf, PathBuf)>> {
        if let Some(found) = self.folders.get(&app.id) { return Ok(found.clone()) }
        let found = app.paths.iter().map(|folder| Ok((folder.clone(), canonical(folder, &mut self.cache)?))).collect::<Result<Vec<_>>>()?;
        self.folders.insert(app.id.clone(), found.clone());
        Ok(found)
    }

    /// The saved link and its copies in the app's other folders. A link saved outside those folders stands alone.
    fn links(&mut self, app: &str, saved: &Path) -> Result<Vec<(PathBuf, PathBuf)>> {
        let mut result = vec![(saved.to_path_buf(), link_location(saved, &mut self.cache)?)];
        let config = self.config;
        if let Some(app) = config.app(app) {
            let name = saved.file_name().unwrap_or_default();
            let folders = self.app_folders(app)?;
            if !folders.iter().any(|(_, real)| real.join(name) == result[0].1) { return Ok(result) }
            for (folder, real) in folders {
                let location = real.join(name);
                if !result.iter().any(|(_, known)| *known == location) { result.push((folder.join(name), location)) }
            }
        }
        Ok(result)
    }

    /// How each copy of a link is doing.
    fn copies(&mut self, app: &str, saved: &Path, target: &Path, target_real: Option<&Path>, source_missing: bool) -> Result<Vec<(PathBuf, PathBuf, CopyState)>> {
        let links = self.links(app, saved)?;
        // The app's main folder when it has several, otherwise the saved link itself.
        let main = match self.config.app(app) {
            Some(app) if links.len() > 1 => self.app_folders(app)?[0].1.join(saved.file_name().unwrap_or_default()),
            _ => links[0].1.clone(),
        };
        let works = |link: &Path| !source_missing && points_to_with_real(link, target, target_real);
        let usable = links.iter().any(|(link, location)| *location == main && works(link));
        Ok(links.into_iter().map(|(link, location)| {
            let state = if works(&link) { CopyState::Works } else if usable && !occupied(&link) { CopyState::Absent } else { CopyState::Broken };
            (link, location, state)
        }).collect())
    }

    fn skills(&mut self, manifest: Manifest) -> Result<Vec<Skill>> {
        let mut skills = vec![];
        for (name, entry) in manifest.skills {
            let target = managed(&self.config.hub, &entry.path)?;
            let source_missing = !target.exists();
            let target_real = (!source_missing).then(|| self.cache.get(&target).cloned()).flatten();
            let mut links = IndexMap::new();
            for (app, saved) in entry.links {
                let (mut healthy, mut incomplete) = (true, false);
                for (_, location, state) in self.copies(&app, Path::new(&saved), &target, target_real.as_deref(), source_missing)? {
                    self.tracked.insert(location);
                    healthy = healthy && state != CopyState::Broken;
                    incomplete = incomplete || state == CopyState::Absent;
                }
                links.insert(app, Link { path: saved, healthy, incomplete: healthy && incomplete });
            }
            let is_directory = entry.kind == "directory";
            let metadata = if !source_missing { metadata::read(&target, is_directory) } else { Default::default() };
            skills.push(Skill {
                issues: if source_missing { vec![] } else { metadata::issues(&target, is_directory, &metadata) },
                name,
                kind: entry.kind,
                path: entry.path,
                hub_path: target,
                source_missing,
                description: metadata.description,
                links,
                inactive: entry.inactive.map(|links| links.into_keys().collect()).unwrap_or_default(),
                id: entry.id,
                tags: entry.tags,
                origin: entry.origin,
                listed_chars: metadata.listed_chars,
                full_chars: metadata.full_chars,
            });
        }
        skills.sort_by(|a, b| compare_names(&a.name, &b.name, true));
        Ok(skills)
    }

    fn outside(&mut self) -> Result<Vec<Outside>> {
        let mut result = vec![];
        let config = self.config;
        for app in &config.apps {
            let mut seen = HashSet::new();
            let mut add = |name: String, path: PathBuf, is_symlink: bool, is_dir: bool, source: Option<RootKind>| {
                let metadata = metadata::read(&path, is_dir);
                result.push(Outside {
                    name, app: app.id.clone(), path, is_symlink, source,
                    description: metadata.description,
                    listed_chars: metadata.listed_chars,
                    read_only: source.map(|_| true),
                });
            };
            for (folder, real) in self.app_folders(app)? {
                for item in entries(&folder) {
                    let name = item.file_name().to_string_lossy().into_owned();
                    let location = real.join(item.file_name());
                    if name.starts_with('.') || self.tracked.contains(&location) || !seen.insert(location) { continue }
                    let kind = item.file_type().ok();
                    let is_symlink = kind.as_ref().is_some_and(|k| k.is_symlink());
                    let path = item.path();
                    // only stat when its a symlink since readdir already told us if its a dir
                    let is_dir = if is_symlink { path.is_dir() } else { kind.as_ref().is_some_and(|k| k.is_dir()) };
                    add(name, path, is_symlink, is_dir, None);
                }
            }
            for (name, path, source) in discover(app) {
                let location = link_location(&path, &mut self.cache)?;
                if self.tracked.contains(&location) || !seen.insert(location) { continue }
                let is_symlink = is_link(&path);
                let is_dir = path.is_dir();
                add(name, path, is_symlink, is_dir, Some(source));
            }
        }
        Ok(result)
    }
}

/// quick check for the tray menu so it doesnt have to scan orphans or read markdown
pub fn health_counts(config: &Config, manifest: &Manifest) -> Result<(usize, usize)> {
    let mut scanner = Scanner { config, cache: Cache::new(), folders: HashMap::new(), tracked: HashSet::new() };
    let (mut broken, mut missing) = (0usize, 0usize);
    for entry in manifest.skills.values() {
        let target = managed(&config.hub, &entry.path)?;
        let source_missing = !target.exists();
        if source_missing { missing += 1 }
        let target_real = (!source_missing).then(|| dunce::canonicalize(&target).ok()).flatten();
        for (app, saved) in &entry.links {
            let copies = scanner.copies(app, Path::new(saved), &target, target_real.as_deref(), source_missing)?;
            if copies.iter().any(|(_, _, state)| *state == CopyState::Broken) { broken += 1 }
        }
    }
    Ok((broken, missing))
}

/// Items in app folders that the manifest doesn't account for.
pub fn outside(config: &Config, manifest: &Manifest) -> Result<Vec<Outside>> {
    let mut scanner = Scanner { config, cache: Cache::new(), folders: HashMap::new(), tracked: HashSet::new() };
    for (app, saved) in manifest.skills.values().flat_map(|entry| &entry.links) {
        for (_, location) in scanner.links(app, Path::new(saved))? { scanner.tracked.insert(location); }
    }
    scanner.outside()
}

/// Totals for Check links. Counts every copy of a link, so an app with several folders counts once for each.
/// `incomplete` is how many extra copies are missing from links that otherwise work.
#[derive(Debug, PartialEq, Serialize)]
pub struct LinkCheck { pub healthy: usize, pub broken: usize, pub incomplete: usize, pub missing: usize, pub remaining: usize, pub orphans: usize, pub fixed: usize, pub failures: Vec<Failure> }

/// Repairing recreates missing links, including extra copies, and redirects wrong ones. It never replaces a real file or folder.
pub fn check_links(config: &Config, repair: bool) -> Result<LinkCheck> {
    let mut scanner = Scanner { config, cache: Cache::new(), folders: HashMap::new(), tracked: HashSet::new() };
    let mut result = LinkCheck { healthy: 0, broken: 0, incomplete: 0, missing: 0, remaining: 0, orphans: 0, fixed: 0, failures: vec![] };
    for (name, entry) in &manifest::load(&config.hub)?.skills {
        let target = managed(&config.hub, &entry.path)?;
        let exists = target.exists();
        if !exists { result.missing += 1 }
        for (app, saved) in &entry.links {
            for (link, location, state) in scanner.copies(app, Path::new(saved), &target, None, !exists)? {
                scanner.tracked.insert(location);
                match state {
                    CopyState::Works => { result.healthy += 1; continue }
                    CopyState::Absent => result.incomplete += 1,
                    CopyState::Broken => { result.broken += 1; result.remaining += 1 }
                }
                if !repair || !exists { continue }
                let fixed = config.saved_links(app, saved, &mut scanner.cache)
                    .and_then(|_| Transaction::run(|transaction| transaction.link(&target, &link, true)));
                match fixed {
                    Ok(()) => {
                        result.fixed += 1;
                        if state == CopyState::Absent { result.incomplete -= 1 } else { result.remaining -= 1 }
                    }
                    Err(error) => result.failures.push(Failure { name: format!("{name} → {app} ({})", link.display()), error }),
                }
            }
        }
    }
    result.orphans = scanner.outside()?.len();
    Ok(result)
}

pub fn library(config: &Config) -> Result<Library> {
    let mut scanner = Scanner { config, cache: Cache::new(), folders: HashMap::new(), tracked: HashSet::new() };
    let skills = scanner.skills(manifest::load(&config.hub)?)?;
    let orphan_details = scanner.outside()?;
    let healthy = skills.iter().flat_map(|skill| skill.links.values()).filter(|link| link.healthy).count();
    let links: usize = skills.iter().map(|skill| skill.links.len()).sum();
    Ok(Library { total: skills.len(), healthy, broken: links - healthy, orphans: orphan_details.len(), skills, orphan_details })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn orders_names_like_the_electron_app() {
        let mut names = vec!["skill-10", "Beta", "skill-2", "alpha", "a_b", "a-b", "ab", "skill", "2d", "élan", "Zed", "elm"];
        names.sort_by(|a, b| compare_names(a, b, true));
        assert_eq!(names, ["2d", "a_b", "a-b", "ab", "alpha", "Beta", "élan", "elm", "skill", "skill-2", "skill-10", "Zed"]);
        assert_eq!(compare_names("a10", "a2", false), Ordering::Less);
    }

    #[test]
    fn health_counts_matches_full_scan() {
        let root = std::env::temp_dir().join(format!("allskills-health-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let hub = root.join("hub");
        let app_dir = root.join("claude");
        std::fs::create_dir_all(hub.join("good")).unwrap();
        std::fs::create_dir_all(&app_dir).unwrap();
        std::fs::write(hub.join("good/SKILL.md"), "---\nname: good\ndescription: ok\n---\n").unwrap();
        crate::core::transaction::Transaction::run(|t| t.link(&hub.join("good"), &app_dir.join("good"), false)).unwrap();
        let good_link = app_dir.join("good").to_string_lossy().into_owned();
        let broken_link = app_dir.join("broken").to_string_lossy().into_owned();
        let raw = serde_json::json!({
            "version": 1,
            "skills": {
                "good": { "type": "directory", "path": "good/", "links": { "claude": good_link } },
                "missing": { "type": "directory", "path": "missing/", "links": { "claude": broken_link } }
            }
        });
        std::fs::write(hub.join("manifest.json"), serde_json::to_vec(&raw).unwrap()).unwrap();
        let manifest = manifest::load(&hub).unwrap();
        let config = Config::load().unwrap();
        // check against the real config shape by overriding hub via health_counts + manual check
        let mut custom = config;
        custom.hub = hub.clone();
        if let Some(app) = custom.apps.iter_mut().find(|a| a.id == "claude") {
            app.primary = app_dir.clone();
            app.paths = vec![app_dir.clone()];
        }
        let lib = library(&custom).unwrap();
        let (broken, missing) = health_counts(&custom, &manifest).unwrap();
        assert_eq!(broken, lib.broken);
        assert_eq!(missing, lib.skills.iter().filter(|s| s.source_missing).count());
        assert_eq!((broken, missing), (1, 1));
        let check = check_links(&custom, false).unwrap();
        assert_eq!((check.healthy, check.broken, check.missing, check.remaining), (1, 1, 1, 1));
        std::fs::remove_dir_all(root).unwrap();
    }
}
