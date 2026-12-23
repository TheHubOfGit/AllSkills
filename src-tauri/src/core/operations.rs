use super::config::Config;
use super::manifest::{self, Entry, Manifest};
use super::paths::{base_name, canonical, is_link, managed, occupied, resolve, text, validate_name, Cache};
use super::scan::{self, ReadOnly};
use super::transaction::Transaction;
use super::trash::{self, Kind, Record};
use super::{at, metadata, Batch, Failure, Result};
use std::collections::HashSet;
use std::path::{Path, PathBuf};

const NO_HUB: &str = "Initialize your skill hub from Settings before importing.";

/// Every link file for an entry's active connections, plus links left where it was imported from.
fn active_links(config: &Config, entry: &Entry, cache: &mut Cache) -> Result<Vec<PathBuf>> {
    let mut links = vec![];
    for (app, saved) in &entry.links { links.extend(config.saved_links(app, saved, cache)?) }
    links.extend(entry.source_links.iter().map(PathBuf::from));
    Ok(links)
}

/* The hub */

fn validate_hub_move(config: &Config, source: &Path, destination: &Path) -> Result<()> {
    if destination.starts_with(source) || source.starts_with(destination) {
        return Err("Hub directory cannot be moved into itself or one of its parent directories.".into());
    }
    for folder in config.apps.iter().flat_map(|app| &app.paths) {
        let folder = canonical(folder, &mut Cache::new())?;
        if destination.starts_with(&folder) || folder.starts_with(destination) { return Err("Choose a hub directory separate from app skill directories.".into()) }
    }
    Ok(())
}

/// Moves the hub and points every link at its new place.
pub fn relocate_hub(config: &Config, source: &Path, destination: &Path) -> Result<()> {
    let (real_source, real_destination) = (canonical(source, &mut Cache::new())?, canonical(destination, &mut Cache::new())?);
    if real_source == real_destination { return Ok(()) }
    validate_hub_move(config, &real_source, &real_destination)?;
    let mut manifest = manifest::load(source)?;
    if occupied(destination) && !std::fs::read_dir(destination).is_ok_and(|mut items| items.next().is_none()) {
        return Err("The destination is not empty. Choose an empty directory to keep existing skills and files safe.".into());
    }
    let mut cache = Cache::new();
    let links = manifest.skills.values().map(|entry| active_links(config, entry, &mut cache)).collect::<Result<Vec<_>>>()?;
    Transaction::run(|transaction| {
        for (entry, links) in manifest.skills.values().zip(&links) {
            let target = managed(source, &entry.path)?;
            for link in links { transaction.remove_link(link, &target)? }
        }
        if occupied(destination) { std::fs::remove_dir(destination).map_err(at(destination))? }
        if occupied(source) { transaction.move_item(source, destination)? } else { std::fs::create_dir_all(destination).map_err(at(destination))? }
        for (entry, links) in manifest.skills.values().zip(&links) {
            let target = managed(destination, &entry.path)?;
            if !target.exists() { continue }
            for link in links { transaction.link(&target, link, false)? }
        }
        manifest::save(destination, &mut manifest)
    })
}

pub fn init_hub(config: &Config, migrate_legacy: bool) -> Result<()> {
    let legacy = config.legacy_hub();
    if migrate_legacy && config.hub_source != "env" && config.hub == config.default_hub() && legacy.exists() { relocate_hub(config, &legacy, &config.hub)? }
    manifest::save(&config.hub, &mut manifest::load(&config.hub)?)
}

/* Importing */

struct Importer<'a> { config: &'a Config, real_hub: PathBuf, read_only: ReadOnly, cache: Cache }

impl<'a> Importer<'a> {
    fn new(config: &'a Config) -> Result<Self> {
        if !config.hub.join("manifest.json").exists() { return Err(NO_HUB.into()) }
        let mut cache = Cache::new();
        Ok(Self { config, real_hub: canonical(&config.hub, &mut cache)?, read_only: ReadOnly::new(config, &mut cache)?, cache })
    }

    /// Moves a skill into the hub and leaves links behind. The caller saves the manifest.
    fn import(&mut self, manifest: &mut Manifest, source: &Path) -> Result<(String, Transaction)> {
        let config = self.config;
        if let Some(owner) = self.read_only.owner(source, &mut self.cache)? {
            return Err(format!("This skill is managed by {owner} or one of its plugins. Copy it outside that installation before importing a separate version."));
        }
        let real = canonical(source, &mut self.cache)?;
        if real.starts_with(&self.real_hub) || self.real_hub.starts_with(&real) { return Err("Choose a skill outside the shared hub, not the hub or its parent directory.".into()) }
        if is_link(source) { return Err("This path is already a symlink. Choose the original skill file or directory.".into()) }
        if !occupied(source) { return Err(format!("Source does not exist: {}", source.display())) }
        let stat = source.metadata().map_err(at(source))?;
        if !stat.is_dir() && !stat.is_file() { return Err("Only regular files and directories can be imported.".into()) }
        let base = base_name(source);
        let name = if stat.is_dir() { base.clone() } else { source.file_stem().unwrap_or_default().to_string_lossy().to_lowercase() };
        validate_name(&name, "Skill name")?;
        validate_name(&base, "File name")?;
        let destination = config.hub.join(&base);
        if manifest.skills.contains_key(&name) || occupied(&destination) {
            return Err(format!("A skill named '{name}' already exists in the hub. Rename the incoming skill before importing. Both copies have been preserved."));
        }
        let app = config.apps.iter().find(|app| app.paths.iter().any(|folder| source.starts_with(folder)));
        if app.is_some_and(|app| !app.paths.iter().any(|folder| Some(folder.as_path()) == source.parent())) {
            return Err("Select a skill directly inside the app skill directory, not a nested resource.".into());
        }
        let mut entry = Entry::new(&base, stat.is_file());
        let links = match app {
            Some(app) => {
                let links = config.link_paths(&app.id, &base, &mut self.cache)?;
                entry.links.insert(app.id.clone(), text(&links[0]));
                links
            }
            None => {
                entry.source_links.push(text(source));
                vec![source.to_path_buf()]
            }
        };
        let ((), transaction) = Transaction::start(|transaction| {
            transaction.move_item(source, &destination)?;
            links.iter().try_for_each(|link| transaction.link(&destination, link, false))
        })?;
        manifest.skills.insert(name.clone(), entry);
        Ok((name, transaction))
    }
}

/// Saves after a batch. If that fails, the whole batch is undone.
fn save_batch(config: &Config, manifest: &mut Manifest, done: Transaction) -> Result<()> {
    manifest::save(&config.hub, manifest).map_err(|error| done.roll_back(error))
}

pub fn import_skill(config: &Config, source: &str) -> Result<String> {
    let source = config.expand(source).ok_or("Choose a skill file or directory.")?;
    let mut manifest = manifest::load(&config.hub)?;
    let (name, done) = Importer::new(config)?.import(&mut manifest, &source)?;
    save_batch(config, &mut manifest, done)?;
    Ok(name)
}

pub fn import_all(config: &Config, only: Option<&str>) -> Result<(Vec<String>, Vec<Failure>)> {
    let mut importer = Importer::new(config)?;
    if only.is_some_and(|app| config.app(app).is_none()) { return Err("Unknown app. Check Settings before importing.".into()) }
    let mut manifest = manifest::load(&config.hub)?;
    let (mut imported, mut failures, mut done, mut visited) = (vec![], vec![], Transaction::default(), HashSet::new());
    for app in config.apps.iter().filter(|app| only.is_none_or(|only| app.id == only)) {
        for folder in &app.paths {
            if !visited.insert(canonical(folder, &mut importer.cache)?) { continue }
            for item in scan::entries(folder) {
                let name = item.file_name().to_string_lossy().into_owned();
                if name.starts_with('.') || is_link(&item.path()) { continue }
                match importer.import(&mut manifest, &item.path()) {
                    Ok((name, transaction)) => { imported.push(name); done.absorb(transaction) }
                    Err(error) => failures.push(Failure { name: format!("{}: {name}", app.id), error }),
                }
            }
        }
    }
    if !imported.is_empty() { save_batch(config, &mut manifest, done)? }
    Ok((imported, failures))
}

/// Puts a skill in the hub, if it isn't there yet, and links it to every visible app.
/// Takes the name of a skill in the hub or the path of one anywhere else. Apps that can't take the link are reported.
pub fn share(config: &Config, source: &str) -> Result<(String, Batch)> {
    let given = config.expand(source).ok_or("Choose a skill folder.")?;
    let in_hub = config.hub.join(source);
    let path = if validate_name(source, "Skill name").is_ok() && in_hub.exists() { in_hub } else { given };
    let is_dir = path.is_dir();
    if !path.exists() { return Err(format!("Source does not exist: {}", path.display())) }
    let markdown = metadata::find_markdown(&path, is_dir).ok_or_else(|| format!("There is no SKILL.md in {}.", path.display()))?;
    if metadata::read(&path, is_dir).description.is_empty() { return Err(format!("{} needs a description before apps can use it.", markdown.display())) }
    let mut cache = Cache::new();
    let (real, hub) = (canonical(&path, &mut cache)?, canonical(&config.hub, &mut cache)?);
    let mut manifest = manifest::load(&config.hub)?;
    let mut known = None;
    for (name, entry) in &manifest.skills {
        if canonical(&managed(&config.hub, &entry.path)?, &mut cache)? == real { known = Some(name.clone()) }
    }
    let name = match known {
        Some(name) => name,
        // Written straight into the hub, so only the record is missing.
        None if real.parent() == Some(hub.as_path()) => {
            let base = base_name(&real);
            validate_name(&base, "File name")?;
            let name = if is_dir { base.clone() } else { real.file_stem().unwrap_or_default().to_string_lossy().to_lowercase() };
            validate_name(&name, "Skill name")?;
            if manifest.skills.contains_key(&name) { return Err(format!("A skill named '{name}' already exists in the hub.")) }
            manifest.skills.insert(name.clone(), Entry::new(&base, !is_dir));
            manifest::save(&config.hub, &mut manifest)?;
            name
        }
        None => import_skill(config, &text(&path))?,
    };
    let entry = manifest::load(&config.hub)?.skill(&name)?.clone();
    let mut result = Batch { count: 0, failures: vec![] };
    for app in config.visible() {
        // A paused link was turned off on purpose.
        if entry.paused(&app.id).is_some() { continue }
        match link_skill(config, &name, &app.id, None) {
            Ok(()) => result.count += 1,
            Err(error) => result.failures.push(Failure { name: app.label.clone(), error }),
        }
    }
    Ok((name, result))
}

/* Links */

pub fn link_skill(config: &Config, skill: &str, app: &str, alias: Option<&str>) -> Result<()> {
    validate_name(skill, "Skill name")?;
    let mut manifest = manifest::load(&config.hub)?;
    let entry = manifest.skill_mut(skill)?;
    let target = managed(&config.hub, &entry.path)?;
    if !target.exists() { return Err(format!("Master skill path does not exist: {}", target.display())) }
    let mut cache = Cache::new();
    let active = entry.links.get(app).cloned();
    let name = alias.filter(|alias| !alias.is_empty()).map(String::from)
        .or_else(|| active.as_ref().or(entry.paused(app)).map(|saved| base_name(Path::new(saved)))).unwrap_or_else(|| base_name(&target));
    let links = config.link_paths(app, &name, &mut cache)?;
    let moved = active.filter(|saved| base_name(Path::new(saved)) != name || !config.owns(app, Path::new(saved)));
    let old = moved.map_or(Ok(vec![]), |saved| config.saved_links(app, &saved, &mut cache))?;
    entry.turn_on(app, text(&links[0]));
    Transaction::run(|transaction| {
        for link in &old { transaction.remove_link(link, &target)? }
        for link in &links { transaction.link(&target, link, false)? }
        manifest::save(&config.hub, &mut manifest)
    })
}

fn remove_managed_link(config: &Config, skill: &str, app: &str, pause: bool) -> Result<()> {
    validate_name(skill, "Skill name")?;
    let mut manifest = manifest::load(&config.hub)?;
    let entry = manifest.skill_mut(skill)?;
    let target = managed(&config.hub, &entry.path)?;
    let links = match entry.links.get(app) {
        Some(saved) => config.saved_links(app, saved, &mut Cache::new())?,
        None if entry.paused(app).is_none() => return Err(format!("No managed link for '{skill}' in '{app}'.")),
        None if pause => return Err("This link is already paused.".into()),
        // A paused destination may now belong to someone else. It is never removed.
        None => vec![],
    };
    if pause { entry.pause(app) } else {
        entry.links.shift_remove(app);
        if let Some(links) = &mut entry.inactive { links.shift_remove(app); }
    }
    Transaction::run(|transaction| {
        for link in &links { transaction.remove_link(link, &target)? }
        manifest::save(&config.hub, &mut manifest)
    })
}

pub fn unlink_skill(config: &Config, skill: &str, app: &str) -> Result<()> { remove_managed_link(config, skill, app, false) }

pub fn pause_skill(config: &Config, skill: &str, app: &str) -> Result<()> { remove_managed_link(config, skill, app, true) }

pub fn resume_skill(config: &Config, skill: &str, app: &str) -> Result<()> {
    if manifest::load(&config.hub)?.skills.get(skill).is_none_or(|entry| entry.paused(app).is_none()) { return Err("This link is not paused.".into()) }
    link_skill(config, skill, app, None)
}

/// Pauses or resumes every skill in one app. Skills that can't change are reported and skipped.
pub fn set_app_paused(config: &Config, app: &str, paused: bool) -> Result<Batch> {
    if config.app(app).is_none() { return Err(format!("Unknown app '{app}'.")) }
    let mut manifest = manifest::load(&config.hub)?;
    let (mut result, mut done, mut cache) = (Batch { count: 0, failures: vec![] }, Transaction::default(), Cache::new());
    for (name, entry) in &mut manifest.skills {
        let saved = if paused { entry.links.get(app) } else { entry.paused(app) };
        let Some(saved) = saved.cloned() else { continue };
        let mut change = || {
            let target = managed(&config.hub, &entry.path)?;
            if paused {
                let links = config.saved_links(app, &saved, &mut cache)?;
                let ((), transaction) = Transaction::start(|transaction| links.iter().try_for_each(|link| transaction.remove_link(link, &target)))?;
                entry.pause(app);
                return Ok(transaction);
            }
            if !target.exists() { return Err(format!("Master skill path does not exist: {}", target.display())) }
            let links = config.link_paths(app, &base_name(Path::new(&saved)), &mut cache)?;
            let ((), transaction) = Transaction::start(|transaction| links.iter().try_for_each(|link| transaction.link(&target, link, false)))?;
            entry.turn_on(app, text(&links[0]));
            Ok(transaction)
        };
        match change() {
            Ok(transaction) => { done.absorb(transaction); result.count += 1 }
            Err(error) => result.failures.push(Failure { name: name.clone(), error }),
        }
    }
    if result.count > 0 { save_batch(config, &mut manifest, done)? }
    Ok(result)
}

/* Skills */

/// Unlinks a skill everywhere and moves it to the trash. A skill whose source is missing still leaves a record.
pub fn remove_skill(config: &Config, skill: &str) -> Result<String> {
    validate_name(skill, "Skill name")?;
    let mut manifest = manifest::load(&config.hub)?;
    manifest.ensure_ids();
    let entry = manifest.skill(skill)?.clone();
    let target = managed(&config.hub, &entry.path)?;
    let links = active_links(config, &entry, &mut Cache::new())?;
    Transaction::run(|transaction| {
        for link in &links { transaction.remove_link(link, &target)? }
        let id = trash::discard(config, transaction, Record::new(skill, &entry, Kind::Skill), occupied(&target).then_some(&target), false)?;
        manifest.skills.shift_remove(skill);
        manifest::save(&config.hub, &mut manifest)?;
        Ok(id)
    })
}

/// Renames the source. Apps keep the link names they already use, including paused ones.
pub fn rename_skill(config: &Config, old: &str, new: &str) -> Result<()> {
    validate_name(old, "Skill name")?;
    validate_name(new, "Skill name")?;
    let mut manifest = manifest::load(&config.hub)?;
    let mut entry = manifest.skill(old)?.clone();
    if old == new { return Ok(()) }
    if manifest.skills.contains_key(new) { return Err(format!("Skill '{new}' already exists in the hub.")) }
    let old_path = managed(&config.hub, &entry.path)?;
    let extension = old_path.extension().filter(|_| !entry.is_directory()).map(|extension| format!(".{}", extension.to_string_lossy())).unwrap_or_default();
    let file = if new.ends_with(&extension) { new.to_string() } else { format!("{new}{extension}") };
    let new_path = managed(&config.hub, &file)?;
    let links = active_links(config, &entry, &mut Cache::new())?;
    entry.path = if entry.is_directory() { format!("{file}/") } else { file };
    manifest.skills.shift_remove(old);
    manifest.skills.insert(new.into(), entry);
    Transaction::run(|transaction| {
        for link in &links { transaction.remove_link(link, &old_path)? }
        transaction.move_item(&old_path, &new_path)?;
        for link in &links { transaction.link(&new_path, link, false)? }
        manifest::save(&config.hub, &mut manifest)
    })
}

/* Custom apps */

pub fn managed_link_count(config: &Config, app: &str) -> Result<usize> {
    Ok(manifest::load(&config.hub)?.skills.values().map(|entry| usize::from(entry.links.contains_key(app)) + usize::from(entry.paused(app).is_some())).sum())
}

/// Moves an app's links after its folder setting changes.
pub fn migrate_app_folder(config: &Config, app: &str, previous: &Path, next: &Path) -> Result<()> {
    if canonical(previous, &mut Cache::new())? == canonical(next, &mut Cache::new())? { return Ok(()) }
    let mut manifest = manifest::load(&config.hub)?;
    Transaction::run(|transaction| {
        for (name, entry) in &mut manifest.skills {
            let moved = |saved: &str| next.join(base_name(Path::new(saved)));
            if let Some(active) = entry.links.get(app).map(PathBuf::from) {
                if active.parent().map(resolve) != Some(resolve(previous)) { return Err(format!("Unexpected saved directory for '{name}'.")) }
                let target = managed(&config.hub, &entry.path)?;
                if !target.exists() { return Err(format!("Cannot move '{name}': its source is missing.")) }
                let destination = moved(&text(&active));
                transaction.link(&target, &destination, false)?;
                transaction.remove_link(&active, &target)?;
                entry.links.insert(app.into(), text(&destination));
            }
            if let Some(saved) = entry.inactive.as_mut().and_then(|links| links.get_mut(app)) { *saved = text(&moved(saved)) }
        }
        manifest::save(&config.hub, &mut manifest)
    })
}
