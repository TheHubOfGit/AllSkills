use super::config::Config;
use super::content::{self, Content};
use super::manifest::{self, Entry, Manifest, Previous as Saved, Profile, Selection};
use super::paths::{base_name, link_location, managed, occupied, points_to, text, Cache};
use super::transaction::Transaction;
use super::trash::{self, Kind, Record};
use super::{at, metadata, new_id, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::HashSet;
use std::path::{Path, PathBuf};

/// Skills with this tag are never paused by a profile.
const ALWAYS_ON: &str = "always-on";

#[derive(Serialize)]
pub struct ProfileSummary { pub id: String, pub name: String, pub apps: Vec<String>, pub skills: usize, pub links: usize }

#[derive(Serialize)]
pub struct Previous { pub name: Option<String> }

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct State {
    pub profiles: Vec<ProfileSummary>,
    pub active_profile: Option<String>,
    pub modified: bool,
    pub previous: Option<Previous>,
    pub trash_count: usize,
}

/// Whether applying the profile again would turn anything on or off.
fn is_modified(config: &Config, manifest: &Manifest, profile: &Profile) -> Result<bool> {
    let mut cache = Cache::new();
    let apps: Vec<&String> = profile.apps.iter().filter(|app| config.app(app).is_some()).collect();
    let wanted = |entry: &Entry, app: &String| entry.id.as_ref().and_then(|id| profile.skills.get(id)).is_some_and(|apps| apps.contains(app));
    // Skills tagged always-on are never paused by a profile.
    let pauses = manifest.skills.values().filter(|entry| !entry.tags.iter().any(|tag| tag == ALWAYS_ON))
        .any(|entry| apps.iter().any(|app| entry.links.contains_key(*app) && !wanted(entry, app)));
    if pauses { return Ok(true) }
    for entry in manifest.skills.values() {
        let target = managed(&config.hub, &entry.path)?;
        for app in &apps {
            if entry.links.contains_key(*app) || !wanted(entry, app) || !target.exists() { continue }
            let saved = entry.inactive.as_ref().and_then(|links| links.get(*app));
            let name = saved.map_or_else(|| base_name(&target), |link| base_name(Path::new(link)));
            // Something else in the way blocks the skill, which is a conflict rather than a change.
            let links = config.link_paths(app, &name, &mut cache)?;
            if !links.iter().any(|link| occupied(link) && !points_to(link, &target)) { return Ok(true) }
        }
    }
    Ok(false)
}

pub fn state(config: &Config) -> Result<State> {
    let manifest = manifest::load(&config.hub)?;
    state_from_manifest(config, &manifest)
}

pub fn state_from_manifest(config: &Config, manifest: &Manifest) -> Result<State> {
    let ids: HashSet<&String> = manifest.skills.values().filter_map(|entry| entry.id.as_ref()).collect();
    let find = |id: &Option<String>| manifest.profiles.iter().find(|profile| Some(&profile.id) == id.as_ref());
    let active = find(&manifest.active_profile);
    Ok(State {
        profiles: manifest.profiles.iter().map(|profile| {
            let present: Vec<usize> = profile.skills.iter().filter(|(id, _)| ids.contains(id)).map(|(_, apps)| apps.len()).collect();
            ProfileSummary { id: profile.id.clone(), name: profile.name.clone(), apps: profile.apps.clone(), skills: present.len(), links: present.iter().sum() }
        }).collect(),
        active_profile: active.map(|profile| profile.id.clone()),
        modified: active.map_or(Ok(false), |profile| is_modified(config, manifest, profile))?,
        previous: manifest.previous_selection.as_ref().map(|previous| Previous { name: find(&previous.profile).map(|profile| profile.name.clone()) }),
        trash_count: trash::count(config),
    })
}

pub fn app_status(config: &Config) -> Result<Value> {
    let manifest = manifest::load(&config.hub)?;
    let status: Map<String, Value> = config.apps.iter().map(|app| {
        let active = manifest.skills.values().filter(|entry| entry.links.contains_key(&app.id)).count();
        let inactive = manifest.skills.values().filter(|entry| entry.inactive.as_ref().is_some_and(|links| links.contains_key(&app.id))).count();
        (app.id.clone(), json!({ "active": active, "inactive": inactive, "excluded": active == 0 && inactive > 0 }))
    }).collect();
    Ok(status.into())
}

/* Editing */

pub fn save_markdown(config: &Config, name: &str, content: &str, expected_hash: &str) -> Result<Content> {
    if content.encode_utf16().count() > 512 * 1024 { return Err("This file is too large to edit here.".into()) }
    let mut manifest = manifest::load(&config.hub)?;
    // An earlier version is found again through its skill's ID.
    if manifest.skill(name)?.id.is_none() { manifest::save(&config.hub, &mut manifest)? }
    let entry = manifest.skill(name)?;
    let source = content::source_of(config, entry)?;
    let markdown = metadata::find_markdown(&source, entry.is_directory()).ok_or("This skill has no SKILL.md to edit.")?;
    let relative = base_name(&markdown);
    let file = content::resolve_inside(&source, &relative)?;
    if content::hash_text(&std::fs::read(&file).map_err(at(&file))?) != expected_hash {
        return Err("This file changed on disk after you opened it. Nothing was saved. Copy your text, then reopen the skill to see the latest version.".into());
    }
    let temporary = file.with_file_name(format!(".{relative}.{}.tmp", new_id()));
    let result = Transaction::run(|transaction| {
        std::fs::write(&temporary, content).map_err(at(&temporary))?;
        let permissions = file.metadata().map_err(at(&file))?.permissions();
        std::fs::set_permissions(&temporary, permissions).map_err(at(&temporary))?;
        let record = Record { file: Some(relative.clone()), ..Record::new(name, entry, Kind::Version) };
        trash::discard(config, transaction, record, Some(&file), true)?;
        std::fs::rename(&temporary, &file).map_err(at(&file))
    });
    if result.is_err() { let _ = std::fs::remove_file(&temporary); }
    result?;
    content::read(&source, &relative)
}

/* Tags */

fn normalize_tag(value: &str) -> Result<String> {
    let tag = value.trim().to_lowercase().split_whitespace().collect::<Vec<_>>().join("-");
    if tag.is_empty() || tag.encode_utf16().count() > 40 || tag.chars().any(|c| c == ',' || c < ' ') { return Err("Tags must be 1 to 40 characters without commas.".into()) }
    Ok(tag)
}

pub fn update_tags(config: &Config, names: &[String], add: &[String], remove: &[String]) -> Result<()> {
    let normalize = |tags: &[String]| tags.iter().map(|tag| normalize_tag(tag)).collect::<Result<Vec<_>>>();
    let (added, removed) = (normalize(add)?, normalize(remove)?);
    let mut manifest = manifest::load(&config.hub)?;
    for name in names {
        let tags = &mut manifest.skill_mut(name)?.tags;
        tags.extend(added.iter().cloned());
        tags.retain(|tag| !removed.contains(tag));
        tags.sort();
        tags.dedup();
    }
    manifest::save(&config.hub, &mut manifest)
}

/* Profiles */

#[derive(Debug, PartialEq, Serialize)]
pub struct Change { pub skill: String, pub app: String }

#[derive(Debug, PartialEq, Serialize)]
pub struct Blocked { pub skill: String, pub app: String, pub reason: String }

#[derive(Debug, Default, PartialEq, Serialize)]
pub struct Plan { pub activate: Vec<Change>, pub pause: Vec<Change>, pub blocked: Vec<Blocked> }

/// The name an app uses for a skill: the one it had when paused, or the skill's own.
fn link_name(entry: &Entry, app: &str, target: &Path) -> String { entry.paused(app).map_or_else(|| base_name(target), |link| base_name(Path::new(link))) }

fn plan(config: &Config, manifest: &Manifest, apps: &[String], selection: &Selection, keep_always_on: bool) -> Result<Plan> {
    let mut plan = Plan::default();
    let mut cache = Cache::new();
    let scope: Vec<&String> = apps.iter().filter(|app| config.app(app).is_some()).collect();
    let wanted = |entry: &Entry, app: &String| entry.id.as_ref().and_then(|id| selection.get(id)).is_some_and(|apps| apps.contains(app));
    // Locations this switch frees up can be used by other skills in the same switch.
    let mut freed = HashSet::new();
    for (skill, entry) in &manifest.skills {
        if keep_always_on && entry.tags.iter().any(|tag| tag == ALWAYS_ON) { continue }
        let target = managed(&config.hub, &entry.path)?;
        for app in &scope {
            let Some(saved) = entry.links.get(*app).filter(|_| !wanted(entry, app)) else { continue };
            plan.pause.push(Change { skill: skill.clone(), app: app.to_string() });
            for link in config.link_paths(app, &base_name(Path::new(saved)), &mut cache)? {
                if points_to(&link, &target) { freed.insert(link_location(&link, &mut cache)?); }
            }
        }
    }
    let mut claimed: HashSet<PathBuf> = HashSet::new();
    for (skill, entry) in &manifest.skills {
        let target = managed(&config.hub, &entry.path)?;
        for app in &scope {
            if entry.links.contains_key(*app) || !wanted(entry, app) { continue }
            let mut block = |reason: String| plan.blocked.push(Blocked { skill: skill.clone(), app: app.to_string(), reason });
            if !target.exists() { block("Its source is missing.".into()); continue }
            let links = config.link_paths(app, &link_name(entry, app, &target), &mut cache)?;
            let locations = links.iter().map(|link| link_location(link, &mut cache)).collect::<Result<Vec<_>>>()?;
            let conflict = links.iter().zip(&locations).find(|(link, location)| claimed.contains(*location)
                || (occupied(link) && !points_to(link, &target) && !freed.contains(*location)));
            if let Some((link, _)) = conflict { block(format!("Another item is already at {}.", link.display())); continue }
            claimed.extend(locations);
            plan.activate.push(Change { skill: skill.clone(), app: app.to_string() });
        }
    }
    Ok(plan)
}

/// Links that are on now, for the given apps.
fn capture(manifest: &mut Manifest, apps: &[String]) -> Selection {
    manifest.ensure_ids();
    manifest.skills.values().filter_map(|entry| {
        let active: Vec<String> = apps.iter().filter(|app| entry.links.contains_key(*app)).cloned().collect();
        entry.id.clone().filter(|_| !active.is_empty()).map(|id| (id, active))
    }).collect()
}

fn apply(config: &Config, mut manifest: Manifest, apps: &[String], selection: &Selection, profile: Option<String>, keep_always_on: bool) -> Result<Plan> {
    let plan = plan(config, &manifest, apps, selection, keep_always_on)?;
    let previous = Saved { apps: apps.to_vec(), skills: capture(&mut manifest, apps), profile: manifest.active_profile.take(), extra: Map::new() };
    let mut cache = Cache::new();
    Transaction::run(|transaction| {
        // Pause first, so a name freed by one skill can be used by another.
        for Change { skill, app } in &plan.pause {
            let entry = manifest.skill_mut(skill)?;
            let target = managed(&config.hub, &entry.path)?;
            for link in config.saved_links(app, &entry.links[app], &mut cache)? { transaction.remove_link(&link, &target)? }
            entry.pause(app);
        }
        for Change { skill, app } in &plan.activate {
            let entry = manifest.skill_mut(skill)?;
            let target = managed(&config.hub, &entry.path)?;
            let links = config.link_paths(app, &link_name(entry, app, &target), &mut cache)?;
            for link in &links { transaction.link(&target, link, false)? }
            entry.turn_on(app, text(&links[0]));
        }
        if !plan.pause.is_empty() || !plan.activate.is_empty() { manifest.previous_selection = Some(previous) }
        manifest.active_profile = profile;
        manifest::save(&config.hub, &mut manifest)
    })?;
    Ok(plan)
}

fn profile<'a>(manifest: &'a Manifest, id: &str) -> Result<&'a Profile> {
    manifest.profiles.iter().find(|profile| profile.id == id).ok_or_else(|| "This profile no longer exists.".into())
}

#[derive(Default, Deserialize)]
#[serde(default)]
pub struct ProfileInput { pub id: Option<String>, pub name: String, pub apps: Vec<String>, pub tag: Option<String>, pub capture: Option<bool> }

pub fn save_profile(config: &Config, input: ProfileInput) -> Result<String> {
    let name = input.name.trim().to_string();
    if name.is_empty() || name.encode_utf16().count() > 60 { return Err("Give the profile a name of up to 60 characters.".into()) }
    let mut seen = HashSet::new();
    let apps: Vec<String> = input.apps.into_iter().filter(|app| config.app(app).is_some() && seen.insert(app.clone())).collect();
    if apps.is_empty() { return Err("Choose at least one app for this profile.".into()) }
    let mut manifest = manifest::load(&config.hub)?;
    let id = input.id.filter(|id| !id.is_empty());
    if manifest.profiles.iter().any(|profile| Some(&profile.id) != id.as_ref() && profile.name.to_lowercase() == name.to_lowercase()) {
        return Err(format!("A profile named '{name}' already exists."));
    }
    let current = capture(&mut manifest, &apps);
    let tag = input.tag.filter(|tag| !tag.is_empty()).map(|tag| normalize_tag(&tag)).transpose()?;
    let tagged = tag.map(|tag| manifest.skills.values().filter(|entry| entry.tags.contains(&tag))
        .filter_map(|entry| Some((entry.id.clone()?, apps.clone()))).collect::<Selection>());
    let Some(id) = id else {
        let id = new_id();
        // A profile captured from the current setup is already in effect.
        if tagged.is_none() { manifest.active_profile = Some(id.clone()) }
        manifest.profiles.push(Profile { id: id.clone(), name, apps, skills: tagged.unwrap_or(current), extra: Map::new() });
        manifest::save(&config.hub, &mut manifest)?;
        return Ok(id);
    };
    let profile = manifest.profiles.iter_mut().find(|profile| profile.id == id).ok_or("This profile no longer exists.")?;
    if let Some(tagged) = tagged { profile.skills = tagged }
    else if input.capture == Some(true) { profile.skills = current }
    else {
        for list in profile.skills.values_mut() { list.retain(|app| apps.contains(app)) }
        // A newly included app starts from its current skills, not from "everything off".
        for (skill, active) in current {
            let added = active.into_iter().filter(|app| !profile.apps.contains(app));
            profile.skills.entry(skill).or_default().extend(added);
        }
        profile.skills.retain(|_, list| !list.is_empty());
    }
    profile.name = name;
    profile.apps = apps;
    manifest::save(&config.hub, &mut manifest)?;
    Ok(id)
}

pub fn delete_profile(config: &Config, id: &str) -> Result<()> {
    let mut manifest = manifest::load(&config.hub)?;
    profile(&manifest, id)?;
    manifest.profiles.retain(|profile| profile.id != id);
    if manifest.active_profile.as_deref() == Some(id) { manifest.active_profile = None }
    manifest::save(&config.hub, &mut manifest)
}

pub fn plan_profile(config: &Config, id: &str) -> Result<Plan> {
    let manifest = manifest::load(&config.hub)?;
    let profile = profile(&manifest, id)?;
    plan(config, &manifest, &profile.apps, &profile.skills, true)
}

pub fn apply_profile(config: &Config, id: &str) -> Result<Plan> {
    let manifest = manifest::load(&config.hub)?;
    let profile = profile(&manifest, id)?.clone();
    apply(config, manifest, &profile.apps, &profile.skills, Some(profile.id), true)
}

pub fn pause_everything(config: &Config) -> Result<Plan> {
    let apps: Vec<String> = config.apps.iter().map(|app| app.id.clone()).collect();
    apply(config, manifest::load(&config.hub)?, &apps, &Selection::new(), None, false)
}

pub fn switch_back(config: &Config) -> Result<Plan> {
    let manifest = manifest::load(&config.hub)?;
    let previous = manifest.previous_selection.clone().ok_or("There is no earlier setup to switch back to.")?;
    let active = previous.profile.filter(|id| profile(&manifest, id).is_ok());
    apply(config, manifest, &previous.apps, &previous.skills, active, false)
}
