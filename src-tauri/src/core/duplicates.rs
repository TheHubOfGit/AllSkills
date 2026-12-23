use super::config::Config;
use super::manifest::{self, Entry};
use super::paths::{base_name, canonical, is_link, managed, occupied, points_to, text, validate_name, Cache};
use super::transaction::Transaction;
use super::trash::{self, Kind, Record};
use super::{at, content, installer_lock, iso, metadata, millis, scan, Batch, Failure, Result};
use indexmap::IndexMap;
use serde::Serialize;
use std::collections::HashSet;
use std::path::{Path, PathBuf};

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Location { Hub, App, Shared }

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Copy {
    pub path: PathBuf,
    /// None for the hub and the shared agents folder.
    pub app: Option<String>,
    pub location: Location,
    pub read_only: bool,
    /// Copies with the same number are identical.
    pub version: usize,
    pub modified: String,
}

#[derive(Debug, Serialize)]
pub struct Group {
    pub name: String,
    pub identical: bool,
    pub copies: Vec<Copy>,
    /// Copies that would be replaced with links.
    pub redundant: usize,
    installer: Option<&'static str>,
}

fn collect(config: &Config) -> Result<IndexMap<String, Vec<Copy>>> {
    let manifest = manifest::load(&config.hub)?;
    let mut groups: IndexMap<String, Vec<Copy>> = IndexMap::new();
    let mut seen = HashSet::new();
    let mut add = |path: PathBuf, app: Option<&str>, location: Location, read_only: bool| {
        if !dunce::canonicalize(&path).is_ok_and(|real| seen.insert(real)) { return }
        groups.entry(base_name(&path)).or_default().push(Copy { path, app: app.map(String::from), location, read_only, version: 0, modified: String::new() });
    };
    for entry in manifest.skills.values() { add(managed(&config.hub, &entry.path)?, None, Location::Hub, false) }
    // A real folder can sit where a managed link belongs, for example after another installer replaced it.
    let mut cache = Cache::new();
    for entry in manifest.skills.values() {
        let source = base_name(&managed(&config.hub, &entry.path)?);
        for (app, saved) in entry.links.iter().filter(|(_, saved)| base_name(Path::new(saved)) == source) {
            // The app may have been reconfigured, which repair reports.
            for link in config.saved_links(app, saved, &mut cache).unwrap_or_default() {
                if occupied(&link) && !is_link(&link) { add(link, Some(app), Location::App, false) }
            }
        }
    }
    for item in scan::outside(config, &manifest)? {
        // Folders without instructions are app data, not skills.
        if item.is_symlink || metadata::find_markdown(&item.path, item.path.is_dir()).is_none() { continue }
        add(item.path, Some(&item.app), Location::App, item.read_only.is_some());
    }
    // Several apps read this folder directly, and other installers own it. Report it, but leave it alone.
    let shared = config.legacy_hub();
    if shared.exists() && canonical(&shared, &mut cache)? != canonical(&config.hub, &mut cache)? {
        for item in scan::entries(&shared) {
            let is_folder = item.file_type().is_ok_and(|kind| kind.is_dir());
            if is_folder && !item.file_name().to_string_lossy().starts_with('.') && metadata::find_markdown(&item.path(), true).is_some() {
                add(item.path(), None, Location::Shared, true);
            }
        }
    }
    Ok(groups)
}

fn describe(name: &str, mut copies: Vec<Copy>) -> Result<Group> {
    let mut hashes: Vec<String> = vec![];
    for copy in &mut copies {
        let hash = content::content_hash(&copy.path)?;
        copy.version = hashes.iter().position(|known| *known == hash).unwrap_or_else(|| { hashes.push(hash); hashes.len() - 1 }) + 1;
        let shown = metadata::find_markdown(&copy.path, copy.path.is_dir()).unwrap_or_else(|| copy.path.clone());
        copy.modified = iso(millis(shown.metadata().and_then(|stat| stat.modified()).map_err(at(&shown))?));
    }
    let writable: Vec<usize> = copies.iter().filter(|copy| !copy.read_only).map(|copy| copy.version).collect();
    let identical = writable.iter().collect::<HashSet<_>>().len() == 1;
    Ok(Group { name: name.into(), identical, redundant: writable.len().saturating_sub(1), copies, installer: None })
}

/// Only groups with something the app is allowed to consolidate are returned.
pub fn find(config: &Config) -> Result<Vec<Group>> {
    let installers = installer_lock::read(config);
    let mut groups: Vec<Group> = collect(config)?.into_iter()
        .filter(|(_, copies)| copies.iter().filter(|copy| !copy.read_only).count() > 1)
        // A copy can change during the scan. It shows up next time.
        .filter_map(|(name, copies)| describe(&name, copies).ok())
        .map(|group| Group { installer: installers.contains_key(&group.name).then_some("skills"), ..group }).collect();
    groups.sort_by(|a, b| a.identical.cmp(&b.identical).then_with(|| scan::compare_names(&a.name, &b.name, false)));
    Ok(groups)
}

fn current(config: &Config, name: &str) -> Result<Group> {
    let copies = collect(config)?.shift_remove(name).filter(|copies| copies.len() > 1).ok_or_else(|| format!("'{name}' no longer has more than one copy."))?;
    describe(name, copies)
}

pub fn compare_copies(config: &Config, name: &str, before: &str, after: &str) -> Result<Vec<content::Change>> {
    let group = current(config, name)?;
    let (before, after) = (Path::new(before), Path::new(after));
    if [before, after].iter().any(|path| !group.copies.iter().any(|copy| copy.path == *path)) { return Err("This copy has moved. Scan again.".into()) }
    content::compare(before, after)
}

/// Keeps one copy in the hub and links every app that had its own. Replaced copies go to the trash.
pub fn merge(config: &Config, name: &str, keep: &Path, replace_different: bool) -> Result<usize> {
    validate_name(name, "Skill name")?;
    let group = current(config, name)?;
    let kept = group.copies.iter().find(|copy| copy.path == keep && !copy.read_only).ok_or("Choose a copy you can keep in the hub.")?;
    let others: Vec<&Copy> = group.copies.iter().filter(|copy| copy.path != kept.path && !copy.read_only).collect();
    if !replace_different && others.iter().any(|copy| copy.version != kept.version) {
        return Err(format!("The copies of '{name}' are different. Compare them, then choose which one to keep."));
    }
    let mut manifest = manifest::load(&config.hub)?;
    manifest.ensure_ids();
    let is_file = kept.path.is_file();
    let skill = if is_file { Path::new(name).file_stem().unwrap_or_default().to_string_lossy().to_lowercase() } else { name.to_string() };
    let target = config.hub.join(name);
    let hub_copy = group.copies.iter().find(|copy| copy.location == Location::Hub);
    let owner = hub_copy.and_then(|copy| manifest.skills.iter().find(|(_, entry)| managed(&config.hub, &entry.path).is_ok_and(|path| path == copy.path)))
        .map(|(name, entry)| (name.clone(), entry.clone()));
    if owner.is_none() && (manifest.skills.contains_key(&skill) || occupied(&target)) { return Err(format!("The hub already has a different item named '{skill}'.")) }
    let (label, mut entry) = owner.unwrap_or_else(|| (skill, Entry::new(name, is_file)));
    let mut cache = Cache::new();
    Transaction::run(|transaction| {
        if kept.location != Location::Hub {
            // The hub's own copy becomes an earlier version, so its links and tags carry over.
            if let Some(copy) = hub_copy {
                trash::discard(config, transaction, Record::new(&label, &entry, Kind::Version), Some(&copy.path), false)?;
                entry.origin = None;
            }
            transaction.move_item(&kept.path, &target)?;
        }
        for copy in others.iter().filter(|copy| copy.location != Location::Hub) {
            let record = Record { original_path: Some(copy.path.clone()), ..Record::new(&label, &Entry::new(name, is_file), Kind::Duplicate) };
            trash::discard(config, transaction, record, Some(&copy.path), false)?;
        }
        for app in group.copies.iter().filter(|copy| !copy.read_only).filter_map(|copy| copy.app.as_ref()) {
            if let Some(existing) = entry.links.get(app).map(|link| base_name(Path::new(link))).filter(|existing| existing != name) {
                return Err(format!("'{label}' is already linked to {app} under another name ({existing}). Disconnect that link first."));
            }
            let links = config.link_paths(app, name, &mut cache)?;
            for link in &links {
                if is_link(link) && !points_to(link, &target) { return Err(format!("{} links somewhere else. Move it aside before merging.", link.display())) }
                transaction.link(&target, link, false)?;
            }
            entry.turn_on(app, text(&links[0]));
        }
        let linked = entry.links.len();
        manifest.skills.insert(label.clone(), entry);
        manifest::save(&config.hub, &mut manifest)?;
        Ok(linked)
    })
}

pub fn merge_identical(config: &Config, names: &[String]) -> Batch {
    let mut result = Batch { count: 0, failures: vec![] };
    for name in names {
        let merged = current(config, name).and_then(|group| {
            let writable = || group.copies.iter().filter(|copy| !copy.read_only);
            let keep = writable().find(|copy| copy.location == Location::Hub).or_else(|| writable().next()).ok_or("Choose a copy you can keep in the hub.")?;
            merge(config, name, &keep.path, false)
        });
        match merged {
            Ok(_) => result.count += 1,
            Err(error) => result.failures.push(Failure { name: name.clone(), error }),
        }
    }
    result
}
