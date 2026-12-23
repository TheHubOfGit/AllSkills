use super::config::Config;
use super::manifest::{self, Entry};
use super::paths::{base_name, managed, occupied, points_to, text, validate_name, Cache};
use super::transaction::{copy_all, remove_all, Transaction};
use super::{at, iso, millis, new_id, Result};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

/// Skill: removed by the user. Duplicate: replaced by a link. Version: content before an edit or update.
#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind { #[default] Skill, Duplicate, Version }

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Record {
    #[serde(default)]
    pub kind: Kind,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub removed_at: Option<String>,
    pub name: String,
    pub entry: Entry,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub original_path: Option<PathBuf>,
    /// Set when only this file was kept, rather than the whole skill.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file: Option<String>,
}

impl Record {
    pub fn new(name: &str, entry: &Entry, kind: Kind) -> Self {
        Self { kind, removed_at: Some(iso(millis(SystemTime::now()))), name: name.into(), entry: entry.clone(), original_path: None, file: None }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Item {
    pub id: String,
    pub name: String,
    pub kind: Kind,
    removed_at: String,
    size: u64,
    apps: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    original_path: Option<PathBuf>,
    pub recoverable: bool,
    pub name_taken: bool,
    /// The current name of the skill an earlier version belongs to.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version_of: Option<String>,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct Restored { pub name: String, pub paused: Vec<String> }

fn root(config: &Config) -> PathBuf { config.hub.join(".trash") }

fn is_id(name: &str) -> bool {
    name.split_once('-').is_some_and(|(time, id)| (10..=16).contains(&time.len()) && time.bytes().all(|c| c.is_ascii_digit())
        && id.len() == 36 && id.bytes().all(|c| c.is_ascii_hexdigit() || c == b'-'))
}

fn removed_millis(id: &str) -> u64 { id.split('-').next().and_then(|time| time.parse().ok()).unwrap_or(0) }

fn ids(config: &Config) -> Vec<String> {
    std::fs::read_dir(root(config)).into_iter().flatten().flatten()
        .map(|item| item.file_name().to_string_lossy().into_owned()).filter(|name| is_id(name)).collect()
}

pub fn count(config: &Config) -> usize { ids(config).len() }

fn folder_of(config: &Config, id: &str) -> Result<PathBuf> {
    if !is_id(id) { return Err("Unknown trash item.".into()) }
    let folder = root(config).join(id);
    if !folder.join("entry.json").exists() { return Err("This item is no longer in the trash.".into()) }
    Ok(folder)
}

/// Moves content to the trash, or copies it there, with a record of where it belongs.
pub fn discard(config: &Config, transaction: &mut Transaction, record: Record, source: Option<&PathBuf>, copy: bool) -> Result<String> {
    let id = format!("{}-{}", millis(SystemTime::now()), new_id());
    let folder = root(config).join(&id);
    std::fs::create_dir_all(&folder).map_err(at(&folder))?;
    let created = folder.clone();
    transaction.on_rollback(move || {
        // Never delete content whose own rollback failed.
        let only_record = std::fs::read_dir(&created).map_err(at(&created))?.flatten().all(|item| item.file_name() == "entry.json");
        if only_record { remove_all(&created) } else { Ok(()) }
    });
    let mut data = serde_json::to_vec_pretty(&record).map_err(|error| error.to_string())?;
    data.push(b'\n');
    std::fs::write(folder.join("entry.json"), data).map_err(at(&folder))?;
    if let Some(source) = source {
        let destination = folder.join(source.file_name().unwrap_or_default());
        if copy {
            let copied = destination.clone();
            transaction.on_rollback(move || remove_all(&copied));
            copy_all(source, &destination).map_err(at(source))?;
        } else { transaction.move_item(source, &destination)? }
    }
    Ok(id)
}

/// Puts different content in a skill's place, keeping the current content recoverable. App links stay valid.
pub fn replace_content(config: &Config, transaction: &mut Transaction, name: &str, entry: &Entry, replacement: &Path) -> Result<()> {
    let target = managed(&config.hub, &entry.path)?;
    discard(config, transaction, Record::new(name, entry, Kind::Version), Some(&target), false)?;
    transaction.move_item(replacement, &target)
}

fn read_record(folder: &Path) -> Result<Record> {
    const DAMAGED: &str = "The recovery record is damaged.";
    let mut data: Value = std::fs::read(folder.join("entry.json")).ok().and_then(|data| serde_json::from_slice(&data).ok()).ok_or(DAMAGED)?;
    // Records from early versions can lack these.
    if let Some(entry) = data["entry"].as_object_mut() {
        entry.entry("links").or_insert_with(|| Value::Object(Default::default()));
        entry.entry("type").or_insert_with(|| "directory".into());
    }
    let record: Record = serde_json::from_value(data).map_err(|_| DAMAGED)?;
    validate_name(&record.name, "Skill name")?;
    if record.file.as_ref().is_some_and(|file| base_name(Path::new(file)) != *file) { return Err(DAMAGED.into()) }
    Ok(record)
}

fn content_of(folder: &Path) -> Option<PathBuf> {
    std::fs::read_dir(folder).ok()?.flatten().find(|item| item.file_name() != "entry.json" && item.file_name() != ".DS_Store").map(|item| item.path())
}

fn size_of(item: &Path) -> u64 {
    let Ok(stat) = item.symlink_metadata() else { return 0 };
    if !stat.is_dir() { return stat.len() }
    std::fs::read_dir(item).into_iter().flatten().flatten().map(|child| size_of(&child.path())).sum()
}

pub fn list(config: &Config) -> Result<Vec<Item>> {
    let manifest = manifest::load(&config.hub)?;
    let describe = |id: &str| -> Result<Item> {
        let folder = root(config).join(id);
        let record = read_record(&folder)?;
        let content = content_of(&folder);
        let is_version = record.kind == Kind::Version;
        let version_of = manifest.name_of(record.entry.id.as_deref()).filter(|_| is_version).cloned();
        let name_taken = !is_version && (manifest.skills.contains_key(&record.name) || occupied(&managed(&config.hub, &record.entry.path)?));
        Ok(Item {
            id: id.into(), kind: record.kind, size: content.as_deref().map_or(0, size_of), name_taken,
            removed_at: record.removed_at.unwrap_or_else(|| iso(removed_millis(id))),
            apps: record.entry.links.into_keys().collect(),
            recoverable: content.is_some() && (!is_version || version_of.is_some()),
            name: record.name, original_path: record.original_path, version_of,
        })
    };
    let mut items: Vec<Item> = ids(config).iter().map(|id| describe(id).unwrap_or_else(|_| Item {
        id: id.clone(), name: "Unreadable item".into(), kind: Kind::Skill, removed_at: iso(removed_millis(id)), size: 0, apps: vec![],
        original_path: None, recoverable: false, name_taken: false, version_of: None,
    })).collect();
    items.sort_by(|a, b| (&b.removed_at, &b.id).cmp(&(&a.removed_at, &a.id)));
    Ok(items)
}

fn restore_version(config: &Config, folder: &Path, record: Record, content: &Path) -> Result<Restored> {
    let mut manifest = manifest::load(&config.hub)?;
    let name = manifest.name_of(record.entry.id.as_deref()).cloned().ok_or_else(|| format!("'{}' is no longer in the hub. Restore the skill first.", record.name))?;
    let mut entry = manifest.skill(&name)?.clone();
    let target = managed(&config.hub, &entry.path)?;
    Transaction::run(|transaction| {
        let Some(relative) = record.file else {
            replace_content(config, transaction, &name, &entry, content)?;
            if record.entry.origin.is_some() { entry.origin = record.entry.origin }
            manifest.skills.insert(name.clone(), entry);
            return manifest::save(&config.hub, &mut manifest);
        };
        let file = if target.metadata().map_err(at(&target))?.is_dir() { target.join(&relative) } else { target };
        if occupied(&file) {
            let current = Record { file: Some(relative), ..Record::new(&name, &entry, Kind::Version) };
            discard(config, transaction, current, Some(&file), false)?;
        }
        transaction.move_item(content, &file)
    })?;
    remove_all(folder)?;
    Ok(Restored { name, paused: vec![] })
}

/// Brings a skill back with its links. Links whose place has been taken come back paused.
pub fn restore(config: &Config, id: &str, new_name: Option<&str>) -> Result<Restored> {
    let folder = folder_of(config, id)?;
    let record = read_record(&folder)?;
    let content = content_of(&folder).ok_or("This skill's files were already missing when it was removed, so only its record remains.")?;
    if record.kind == Kind::Version { return restore_version(config, &folder, record, &content) }

    let mut manifest = manifest::load(&config.hub)?;
    let name = new_name.map(str::trim).filter(|name| !name.is_empty()).unwrap_or(&record.name).to_string();
    validate_name(&name, "Skill name")?;
    let is_file = content.metadata().map_err(at(&content))?.is_file();
    let extension = content.extension().filter(|_| is_file).map(|extension| format!(".{}", extension.to_string_lossy())).unwrap_or_default();
    let file = if name == record.name { base_name(&content) } else if name.ends_with(&extension) { name.clone() } else { format!("{name}{extension}") };
    let target = managed(&config.hub, &file)?;
    if manifest.skills.contains_key(&name) || occupied(&target) { return Err(format!("A skill named '{name}' already exists. Choose another name to keep both.")) }

    let saved = record.entry;
    let shape = Entry::new(&file, is_file);
    let mut entry = Entry { kind: shape.kind, path: shape.path, links: Default::default(), source_links: vec![], ..saved.clone() };
    if manifest.name_of(entry.id.as_deref()).is_some() { entry.id = None }
    let (mut paused, mut cache) = (vec![], Cache::new());
    Transaction::run(|transaction| {
        transaction.move_item(&content, &target)?;
        for (app, link) in saved.links.iter().filter(|(app, _)| config.app(app).is_some()) {
            let links = config.link_paths(app, &base_name(Path::new(link)), &mut cache)?;
            if links.iter().all(|link| !occupied(link) || points_to(link, &target)) {
                for link in &links { transaction.link(&target, link, false)? }
                entry.links.insert(app.clone(), text(&links[0]));
            } else {
                entry.inactive.get_or_insert_default().insert(app.clone(), text(&links[0]));
                paused.push(app.clone());
            }
        }
        for link in saved.source_links.iter().filter(|link| !occupied(Path::new(link))) {
            transaction.link(&target, Path::new(link), false)?;
            entry.source_links.push(link.clone());
        }
        manifest.skills.insert(name.clone(), entry);
        manifest::save(&config.hub, &mut manifest)
    })?;
    remove_all(&folder)?;
    Ok(Restored { name, paused })
}

pub fn delete(config: &Config, ids: &[String]) -> Result<usize> {
    let folders = ids.iter().map(|id| folder_of(config, id)).collect::<Result<Vec<_>>>()?;
    folders.iter().try_for_each(|folder| remove_all(folder))?;
    Ok(folders.len())
}

/// Deletes items older than the retention period. Zero days keeps everything.
pub fn expire(config: &Config, days: u64, now: u64) -> Result<usize> {
    if days == 0 { return Ok(0) }
    let cutoff = now.saturating_sub(days * 86_400_000);
    let expired: Vec<String> = ids(config).into_iter().filter(|id| removed_millis(id) < cutoff).collect();
    expired.iter().try_for_each(|id| remove_all(&root(config).join(id)))?;
    Ok(expired.len())
}
