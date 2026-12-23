use super::paths::{managed, normalize, validate_name};
use super::{at, new_id, Result};
use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::HashSet;
use std::io::Write;
use std::path::Path;

pub type Selection = IndexMap<String, Vec<String>>;

/// Fields this version doesn't know are kept in `extra`, so saving never drops them.
#[derive(Clone, Deserialize, Serialize)]
pub struct Profile {
    pub id: String,
    pub name: String,
    pub apps: Vec<String>,
    pub skills: Selection,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    #[serde(rename = "type")]
    pub kind: String,
    pub path: String,
    pub links: IndexMap<String, String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub inactive: Option<IndexMap<String, String>>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub source_links: Vec<String>,
    /// Stable across renames, removal and restore. Added on the next save.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tags: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub origin: Option<Value>,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

impl Entry {
    pub fn new(name: &str, is_file: bool) -> Self {
        let (kind, path) = if is_file { ("file", name.to_string()) } else { ("directory", format!("{name}/")) };
        Self { kind: kind.into(), path, ..Self::default() }
    }

    pub fn is_directory(&self) -> bool { self.kind == "directory" }

    pub fn paused(&self, app: &str) -> Option<&String> { self.inactive.as_ref().and_then(|links| links.get(app)) }

    pub fn turn_on(&mut self, app: &str, link: String) {
        self.links.insert(app.into(), link);
        if let Some(links) = &mut self.inactive { links.shift_remove(app); }
    }

    pub fn pause(&mut self, app: &str) {
        if let Some(link) = self.links.shift_remove(app) { self.inactive.get_or_insert_default().insert(app.into(), link); }
    }
}

/// State before the last profile switch, for switching back.
#[derive(Clone, Deserialize, Serialize)]
pub struct Previous {
    pub apps: Vec<String>,
    pub skills: Selection,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub profile: Option<String>,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
    pub version: u32,
    pub skills: IndexMap<String, Entry>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub profiles: Vec<Profile>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub active_profile: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub previous_selection: Option<Previous>,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

impl Manifest {
    pub fn ensure_ids(&mut self) {
        for entry in self.skills.values_mut() { entry.id.get_or_insert_with(new_id); }
    }

    pub fn skill(&self, name: &str) -> Result<&Entry> { self.skills.get(name).ok_or_else(|| format!("Skill '{name}' not found in the hub.")) }

    pub fn skill_mut(&mut self, name: &str) -> Result<&mut Entry> { self.skills.get_mut(name).ok_or_else(|| format!("Skill '{name}' not found in the hub.")) }

    pub fn name_of(&self, id: Option<&str>) -> Option<&String> {
        let id = id?;
        self.skills.iter().find(|(_, entry)| entry.id.as_deref() == Some(id)).map(|(name, _)| name)
    }
}

fn check_link(name: &str, app: &str, link: &str) -> Result<()> {
    validate_name(app, "App identifier")?;
    if !Path::new(link).is_absolute() || link.contains('\0') { return Err(format!("Invalid link path for '{name}' in '{app}'.")) }
    Ok(())
}

fn validate(manifest: &Manifest) -> Result<()> {
    if manifest.version != 1 { return Err("Unsupported or invalid manifest format. Expected version 1 and a skills object.".into()) }
    let mut profiles = HashSet::new();
    if !manifest.profiles.iter().all(|profile| profiles.insert(&profile.id)) { return Err("Invalid profile entry.".into()) }
    let (mut ids, mut sources, mut active) = (HashSet::new(), HashSet::new(), HashSet::new());
    for (name, entry) in &manifest.skills {
        validate_name(name, "Skill name")?;
        if !["file", "directory"].contains(&entry.kind.as_str()) { return Err(format!("Invalid manifest entry for '{name}'.")) }
        if entry.id.as_ref().is_some_and(|id| id.is_empty() || !ids.insert(id)) { return Err(format!("Invalid or repeated ID for '{name}'.")) }
        if entry.origin.as_ref().is_some_and(|origin| origin["type"] != "github"
            || ["repo", "ref", "path", "commit", "tree"].iter().any(|field| !origin[field].is_string())) {
            return Err(format!("Invalid source information for '{name}'."));
        }
        if !sources.insert(managed(Path::new("/"), &entry.path)?) { return Err(format!("Multiple skills reference the same source: '{}'.", entry.path)) }
        for (app, link) in entry.links.iter().chain(entry.inactive.iter().flatten()) { check_link(name, app, link)? }
        if entry.source_links.iter().any(|link| !Path::new(link).is_absolute() || link.contains('\0')) { return Err(format!("Invalid original source links for '{name}'.")) }
        for link in entry.links.values().chain(&entry.source_links) {
            if !active.insert(normalize(Path::new(link))) { return Err(format!("Multiple active connections reference '{link}'.")) }
        }
    }
    Ok(())
}

pub fn parse(data: &[u8]) -> Result<Manifest> {
    let manifest = serde_json::from_slice(data).map_err(|error| error.to_string())?;
    validate(&manifest)?;
    Ok(manifest)
}

pub fn load(hub: &Path) -> Result<Manifest> {
    let file = hub.join("manifest.json");
    let result = match std::fs::read(&file) {
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return parse(br#"{"version":1,"skills":{}}"#),
        Err(error) => Err(error.to_string()),
        Ok(data) => parse(&data),
    };
    result.map_err(|error| format!("Cannot read {}: {error} Your manifest has been preserved. Restore a valid copy from manifest.json.bak if needed.", file.display()))
}

/// Replaces the manifest in one step, keeping the last good copy. A damaged manifest is never overwritten.
pub fn save(hub: &Path, manifest: &mut Manifest) -> Result<()> {
    manifest.ensure_ids();
    validate(manifest)?;
    let mut data = serde_json::to_vec_pretty(manifest).map_err(|error| error.to_string())?;
    data.push(b'\n');
    std::fs::create_dir_all(hub).map_err(at(hub))?;
    let file = hub.join("manifest.json");
    if file.exists() {
        load(hub)?;
        let backup = hub.join("manifest.json.bak");
        std::fs::copy(&file, &backup).map_err(at(&backup))?;
    }
    write_atomic(&file, &data)
}

/// Writes beside the file and swaps it in, so an interruption leaves either the old or the new content.
pub fn write_atomic(file: &Path, data: &[u8]) -> Result<()> {
    let temporary = file.with_file_name(format!("{}.{}.tmp", super::paths::base_name(file), new_id()));
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    let result = options.open(&temporary)
        .and_then(|mut output| output.write_all(data).and_then(|()| output.sync_all()))
        .and_then(|()| std::fs::rename(&temporary, file));
    if result.is_err() { let _ = std::fs::remove_file(&temporary); }
    result.map_err(at(file))
}
