use super::config::Config;
use super::content::{self, Content, File};
use super::manifest::{self, Entry, Manifest};
use super::metadata::{self, Issue};
use super::paths::{base_name, managed, occupied, validate_name};
use super::transaction::{remove_all, Transaction};
use super::{at, installer_lock, iso, millis, new_id, operations, scan, trash, Failure, Result};
use indexmap::IndexMap;
use percent_encoding::{percent_decode_str, utf8_percent_encode, AsciiSet, NON_ALPHANUMERIC};
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{LazyLock, Mutex, MutexGuard};
use std::time::{Duration, SystemTime};

const MAX_FILES: usize = 300;
const MAX_BYTES: u64 = 25 * 1024 * 1024;
/// GitHub lists at most 7 MB of files for a repository.
const MAX_RESPONSE: u64 = 32 * 1024 * 1024;
const TIMEOUT: Duration = Duration::from_secs(30);
const WORKERS: usize = 8;
const UNEXPECTED: &str = "GitHub returned an unexpected response.";

static SHORT: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^[A-Za-z0-9_-]+/[A-Za-z0-9_.-]+$").unwrap());
static LINK: LazyLock<Regex> = LazyLock::new(|| Regex::new(
    r"^(?:https?://)?(?:www\.)?github\.com/([A-Za-z0-9_-]+)/([A-Za-z0-9_.-]+?)(?:\.git)?(?:/(?:tree|blob)/([^/?#]+)(?:/([^?#]*))?)?/?(?:[?#].*)?$").unwrap());
static MARKER: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)(?:^|/)SKILL\.md$").unwrap());
static SCRIPT: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)\.(?:sh|py|js|mjs|cjs|ts|rb|pl|ps1|bat|cmd|command)$").unwrap());
const COMPONENT: &AsciiSet = &NON_ALPHANUMERIC.remove(b'-').remove(b'_').remove(b'.').remove(b'!').remove(b'~').remove(b'*').remove(b'\'').remove(b'(').remove(b')');

/// Fetches one address. Tests replace this with a local copy of GitHub.
pub type Fetch<'a> = &'a (dyn Fn(&str) -> Result<Vec<u8>> + Sync);

#[derive(Debug, PartialEq)]
pub struct Source { pub repo: String, pub reference: String, pub path: String }

#[derive(Clone, Deserialize)]
struct TreeEntry { path: String, mode: String, #[serde(rename = "type")] kind: String, sha: String, #[serde(default)] size: Option<u64> }

struct Snapshot { repo: String, reference: String, commit: String, root: String, entries: Vec<TreeEntry> }

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteSkill { pub name: String, pub path: String, tree: String, pub files: usize, size: u64, pub scripts: usize, in_hub: bool, pub problem: Option<String> }

#[derive(Debug, Serialize)]
pub struct Listing { repo: String, #[serde(rename = "ref")] reference: String, pub commit: String, pub skills: Vec<RemoteSkill> }

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StagedSkill { name: String, path: String, description: String, files: Vec<File>, markdown: Option<Content>, issues: Vec<Issue>, in_hub: bool }

#[derive(Serialize)]
pub struct Stage { pub token: String, pub skills: Vec<StagedSkill> }

#[derive(Debug, Serialize)]
pub struct Update { skill: String, repo: String, pub state: &'static str, pub edited: bool, #[serde(skip_serializing_if = "Option::is_none")] detail: Option<String> }

#[derive(Serialize)]
pub struct StagedUpdate { pub token: String, pub edited: bool, pub changes: Vec<content::Change> }

#[derive(Debug, PartialEq, Serialize)]
pub struct Installed { pub installed: Vec<String>, pub failures: Vec<Failure> }

#[derive(Serialize)]
pub struct Known { pub skill: String, pub repo: String }

#[derive(Clone)]
struct Download { source: PathBuf, origin: Value }

#[derive(Clone)]
struct Staged { folder: PathBuf, skills: IndexMap<String, Download>, replaces: Option<String> }

/// Downloads waiting for review, by token.
static STAGED: LazyLock<Mutex<HashMap<String, Staged>>> = LazyLock::new(Default::default);

fn staged() -> MutexGuard<'static, HashMap<String, Staged>> { STAGED.lock().unwrap_or_else(|error| error.into_inner()) }

fn staging_root(config: &Config) -> PathBuf { config.hub.join(".staging") }

fn is_hash(value: &str) -> bool { value.len() == 40 && value.bytes().all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c)) }

/// Accepts owner/repo and github.com links to a repository, folder or SKILL.md.
pub fn parse_source(input: &str) -> Result<Source> {
    let value = input.trim();
    if SHORT.is_match(value) { return Ok(Source { repo: value.strip_suffix(".git").unwrap_or(value).into(), reference: String::new(), path: String::new() }) }
    let link = LINK.captures(value).ok_or("Paste a GitHub link, such as https://github.com/owner/repository.")?;
    let part = |index: usize| percent_decode_str(link.get(index).map_or("", |found| found.as_str())).decode_utf8().map_err(|_| "This link isn't valid.");
    let path = part(4)?;
    Ok(Source { repo: format!("{}/{}", &link[1], &link[2]), reference: part(3)?.into(), path: MARKER.replace(path.trim_end_matches('/'), "").into() })
}

/* Requests */

static AGENT: LazyLock<ureq::Agent> = LazyLock::new(|| {
    let tls = ureq::tls::TlsConfig::builder().provider(ureq::tls::TlsProvider::NativeTls).root_certs(ureq::tls::RootCerts::PlatformVerifier).build();
    ureq::Agent::config_builder().tls_config(tls).https_only(true).http_status_as_error(false).timeout_global(Some(TIMEOUT))
        .max_idle_connections_per_host(WORKERS).user_agent("AllSkills").accept("application/vnd.github+json").build().into()
});

pub fn fetch(url: &str) -> Result<Vec<u8>> {
    const UNREACHABLE: &str = "GitHub couldn't be reached. Check your connection and try again.";
    let mut response = AGENT.get(url).call().map_err(|_| UNREACHABLE)?;
    let status = response.status().as_u16();
    let header = |name: &str| response.headers().get(name).and_then(|value| value.to_str().ok()?.parse::<u64>().ok());
    if status == 404 || status == 422 { return Err("GitHub couldn't find that repository, branch or folder. Private repositories aren't supported yet.".into()) }
    if status == 429 || (status == 403 && header("x-ratelimit-remaining") == Some(0)) {
        let wait = header("x-ratelimit-reset").map(|reset| (reset * 1000).saturating_sub(millis(SystemTime::now())).div_ceil(60_000).max(1));
        let when = wait.map_or("later".into(), |minutes| format!("in {minutes} minute{}", if minutes == 1 { "" } else { "s" }));
        return Err(format!("GitHub's hourly request limit was reached. Try again {when}."));
    }
    if !response.status().is_success() { return Err(format!("GitHub returned an error ({status}). Try again later.")) }
    response.body_mut().with_config().limit(MAX_RESPONSE).read_to_vec().map_err(|_| UNREACHABLE.into())
}

/// Runs a job for each item on a few threads and returns the results in order.
fn in_parallel<T: Sync, R: Send>(items: &[T], work: impl Fn(&T) -> R + Sync) -> Vec<R> {
    let next = AtomicUsize::new(0);
    let done = Mutex::new(Vec::with_capacity(items.len()));
    std::thread::scope(|scope| for _ in 0..items.len().min(WORKERS) {
        scope.spawn(|| while let Some((index, item)) = Some(next.fetch_add(1, Ordering::Relaxed)).and_then(|index| Some((index, items.get(index)?))) {
            let result = work(item);
            done.lock().unwrap().push((index, result));
        });
    });
    let mut done = done.into_inner().unwrap();
    done.sort_by_key(|(index, _)| *index);
    done.into_iter().map(|(_, result)| result).collect()
}

fn load_snapshot(fetch: Fetch, repo: &str, reference: &str) -> Result<Snapshot> {
    let read = |url: String| fetch(&url).and_then(|data| serde_json::from_slice::<Value>(&data).map_err(|_| UNEXPECTED.into()));
    let wanted = if reference.is_empty() { "HEAD" } else { reference };
    let commit = read(format!("https://api.github.com/repos/{repo}/commits/{}", utf8_percent_encode(wanted, COMPONENT)))?;
    let hash = |value: &Value| value.as_str().filter(|value| is_hash(value)).map(String::from).ok_or(UNEXPECTED);
    let root = hash(&commit["commit"]["tree"]["sha"])?;
    let mut tree = read(format!("https://api.github.com/repos/{repo}/git/trees/{root}?recursive=1"))?;
    if tree["truncated"] == true { return Err("This repository is too large to list in full.".into()) }
    let entries = serde_json::from_value(tree["tree"].take()).map_err(|_| UNEXPECTED)?;
    Ok(Snapshot { repo: repo.into(), reference: reference.into(), commit: hash(&commit["sha"])?, root, entries })
}

/* Listing */

impl Snapshot {
    /// Files inside a folder, with paths relative to it.
    fn files(&self, folder: &str) -> Vec<TreeEntry> {
        let prefix = if folder.is_empty() { String::new() } else { format!("{folder}/") };
        self.entries.iter().filter(|entry| entry.kind != "tree")
            .filter_map(|entry| entry.path.strip_prefix(&prefix).map(|path| TreeEntry { path: path.into(), ..entry.clone() })).collect()
    }

    fn tree(&self, folder: &str) -> Option<&str> {
        if folder.is_empty() { return Some(&self.root) }
        self.entries.iter().find(|entry| entry.kind == "tree" && entry.path == folder).map(|entry| entry.sha.as_str())
    }

    fn skills(&self, config: &Config, folder: &str) -> Result<Vec<RemoteSkill>> {
        let installed = manifest::load(&config.hub)?.skills;
        let inside = |path: &str| folder.is_empty() || path.strip_prefix(folder).is_some_and(|rest| rest.starts_with('/'));
        let mut skills: Vec<RemoteSkill> = self.entries.iter()
            .filter(|entry| entry.kind == "blob" && MARKER.is_match(&entry.path) && inside(&entry.path) && !entry.path.contains("node_modules/"))
            .map(|marker| {
                let path = marker.path.rsplit_once('/').map_or("", |(folder, _)| folder);
                let name = path.rsplit('/').next().filter(|name| !name.is_empty()).or(self.repo.split('/').nth(1)).unwrap_or_default().to_string();
                let files = self.files(path);
                RemoteSkill {
                    tree: self.tree(path).unwrap_or_default().into(),
                    size: files.iter().filter_map(|file| file.size).sum(),
                    scripts: files.iter().filter(|file| file.mode == "100755" || SCRIPT.is_match(&file.path)).count(),
                    problem: problem_with(&name, &files),
                    in_hub: installed.contains_key(&name) || (validate_name(&name, "Skill name").is_ok() && occupied(&config.hub.join(&name))),
                    files: files.len(), path: path.into(), name,
                }
            }).collect();
        skills.sort_by(|a, b| scan::compare_names(&a.name, &b.name, false));
        Ok(skills)
    }
}

fn is_unsafe(path: &str) -> bool {
    path.contains(['\\', '\0']) || (cfg!(windows) && path.contains(['<', '>', ':', '"', '|', '?', '*']))
        || path.split('/').any(|part| part.is_empty() || part == "." || part == ".." || part.eq_ignore_ascii_case(".git"))
}

fn problem_with(name: &str, files: &[TreeEntry]) -> Option<String> {
    let mut names = HashSet::new();
    if validate_name(name, "Skill name").is_err() { return Some("Its folder name can't be used in the hub.".into()) }
    if files.len() > MAX_FILES { return Some(format!("It has more than {MAX_FILES} files.")) }
    if files.iter().filter_map(|file| file.size).sum::<u64>() > MAX_BYTES { return Some("It is larger than 25 MB.".into()) }
    if files.iter().any(|file| file.kind != "blob" || file.mode == "120000") { return Some("It contains links or submodules, which are not supported.".into()) }
    if files.iter().any(|file| is_unsafe(&file.path)) { return Some("It contains an unsafe file path.".into()) }
    if !files.iter().all(|file| names.insert(file.path.to_lowercase())) { return Some("It contains file names that differ only by case.".into()) }
    None
}

pub fn list(config: &Config, fetch: Fetch, input: &str) -> Result<Listing> {
    let source = parse_source(input)?;
    let snapshot = load_snapshot(fetch, &source.repo, &source.reference)?;
    let skills = snapshot.skills(config, &source.path)?;
    if skills.is_empty() {
        let place = if source.path.is_empty() { "in this repository".into() } else { format!("in {}", source.path) };
        return Err(format!("No skills were found {place}. A skill is a folder with a SKILL.md file."));
    }
    Ok(Listing { repo: source.repo, reference: source.reference, commit: snapshot.commit, skills })
}

/* Downloading */

fn write_new(path: &Path, data: &[u8], _executable: bool) -> Result<()> {
    if let Some(parent) = path.parent() { std::fs::create_dir_all(parent).map_err(at(parent))? }
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, if _executable { 0o755 } else { 0o644 });
    options.open(path).and_then(|mut file| file.write_all(data)).map_err(at(path))
}

fn download(fetch: Fetch, snapshot: &Snapshot, folder: &str, destination: &Path) -> Result<()> {
    let (files, name) = (snapshot.files(folder), base_name(destination));
    if let Some(problem) = problem_with(&name, &files) { return Err(format!("'{name}' can't be installed. {problem}")) }
    let failed = AtomicUsize::new(0);
    in_parallel(&files, |file| {
        // One failure ends the download, so don't fetch the rest.
        if failed.load(Ordering::Relaxed) > 0 { return Ok(()) }
        let remote: Vec<String> = folder.split('/').chain(file.path.split('/')).filter(|part| !part.is_empty()).map(|part| utf8_percent_encode(part, COMPONENT).to_string()).collect();
        let result = fetch(&format!("https://raw.githubusercontent.com/{}/{}/{}", snapshot.repo, snapshot.commit, remote.join("/"))).and_then(|data| {
            // GitHub's own hash proves the file matches the commit that was listed.
            if content::git_blob_hash(&data) != file.sha { return Err(format!("'{}' didn't download correctly. Try again.", file.path)) }
            write_new(&file.path.split('/').fold(destination.to_path_buf(), |path, part| path.join(part)), &data, file.mode == "100755")
        });
        if result.is_err() { failed.fetch_add(1, Ordering::Relaxed); }
        result
    }).into_iter().collect()
}

fn stage(config: &Config, fetch: Fetch, snapshot: &Snapshot, folders: &[(String, String)], replaces: Option<String>) -> Result<String> {
    let token = new_id();
    let folder = staging_root(config).join(&token);
    let download_all = || {
        let mut skills = IndexMap::new();
        for (path, name) in folders {
            if skills.contains_key(name) { return Err(format!("Two of the chosen skills are named '{name}'. Install them separately.")) }
            let tree = snapshot.tree(path).ok_or_else(|| format!("'{name}' is no longer in this repository."))?;
            validate_name(name, "Skill name")?;
            let source = folder.join(name);
            std::fs::create_dir_all(&source).map_err(at(&source))?;
            download(fetch, snapshot, path, &source)?;
            let origin = json!({ "type": "github", "repo": snapshot.repo, "ref": snapshot.reference, "path": path, "commit": snapshot.commit, "tree": tree, "installedAt": iso(millis(SystemTime::now())) });
            skills.insert(name.clone(), Download { source, origin });
        }
        Ok(skills)
    };
    match download_all() {
        Ok(skills) => { staged().insert(token.clone(), Staged { folder, skills, replaces }); Ok(token) }
        Err(error) => { let _ = remove_all(&folder); Err(error) }
    }
}

pub fn stage_skills(config: &Config, fetch: Fetch, input: &str, commit: &str, paths: &[String]) -> Result<Stage> {
    if paths.is_empty() { return Err("Choose at least one skill.".into()) }
    if !is_hash(commit) { return Err("List the repository again.".into()) }
    let source = parse_source(input)?;
    let snapshot = Snapshot { reference: source.reference, ..load_snapshot(fetch, &source.repo, commit)? };
    let available = snapshot.skills(config, "")?;
    let chosen = paths.iter().map(|path| available.iter().find(|skill| skill.path == *path).ok_or("A chosen skill is no longer in this repository.")).collect::<std::result::Result<Vec<_>, _>>()?;
    let folders: Vec<(String, String)> = chosen.iter().map(|skill| (skill.path.clone(), skill.name.clone())).collect();
    let token = stage(config, fetch, &snapshot, &folders, None)?;
    let item = get(&token)?;
    let skills = item.skills.iter().zip(&chosen).map(|((name, Download { source, .. }), remote)| {
        let metadata = metadata::read(source, true);
        Ok(StagedSkill {
            name: name.clone(), path: remote.path.clone(), in_hub: remote.in_hub, files: content::list(source)?.0,
            markdown: metadata::find_markdown(source, true).map(|file| content::read(source, &base_name(&file))).transpose()?,
            issues: metadata::issues(source, true, &metadata), description: metadata.description,
        })
    }).collect::<Result<_>>();
    match skills {
        Ok(skills) => Ok(Stage { token, skills }),
        Err(error) => { let _ = discard(&token); Err(error) }
    }
}

fn get(token: &str) -> Result<Staged> { staged().get(token).cloned().ok_or_else(|| "This download has expired. Start again.".into()) }

pub fn read_staged(token: &str, name: &str, relative: &str) -> Result<Content> {
    content::read(&get(token)?.skills.get(name).ok_or("Choose a downloaded skill.")?.source, relative)
}

pub fn discard(token: &str) -> Result<()> {
    let item = staged().remove(token);
    item.map_or(Ok(()), |item| remove_all(&item.folder))
}

/// Downloads left by an earlier session are never installed.
pub fn clear_staging(config: &Config) -> Result<()> {
    staged().clear();
    remove_all(&staging_root(config))
}

pub fn install(config: &Config, token: &str, apps: &[String]) -> Result<Installed> {
    let item = get(token)?;
    if item.replaces.is_some() { return Err("This download is an update.".into()) }
    if !config.hub.join("manifest.json").exists() { return Err("Initialize your skill hub from Settings before installing.".into()) }
    let mut result = Installed { installed: vec![], failures: vec![] };
    for (name, Download { source, origin }) in item.skills {
        let install = || {
            let mut manifest = manifest::load(&config.hub)?;
            let target = config.hub.join(&name);
            if manifest.skills.contains_key(&name) || occupied(&target) { return Err("The hub already has a skill with this name.".into()) }
            Transaction::run(|transaction| {
                transaction.move_item(&source, &target)?;
                manifest.skills.insert(name.clone(), Entry { origin: Some(origin), ..Entry::new(&name, false) });
                manifest::save(&config.hub, &mut manifest)
            })
        };
        if let Err(error) = install() { result.failures.push(Failure { name, error }); continue }
        for app in apps {
            if let Err(error) = operations::link_skill(config, &name, app, None) { result.failures.push(Failure { name: format!("{name} in {app}"), error }) }
        }
        result.installed.push(name);
    }
    discard(token)?;
    Ok(result)
}

/* Updates */

/// Hub skills another installer recorded a GitHub source for.
fn known(config: &Config, manifest: &Manifest) -> Vec<(String, String, installer_lock::Record)> {
    let mut lock = installer_lock::read(config);
    manifest.skills.iter().filter(|(_, entry)| entry.origin.is_none() && entry.is_directory()).filter_map(|(skill, _)| {
        let mut record = lock.remove(skill).filter(|record| is_hash(&record.tree))?;
        Some((skill.clone(), record.repo.take()?, record))
    }).collect()
}

pub fn known_sources(config: &Config) -> Result<Vec<Known>> {
    Ok(known(config, &manifest::load(&config.hub)?).into_iter().map(|(skill, repo, _)| Known { skill, repo }).collect())
}

pub fn connect_known_sources(config: &Config) -> Result<usize> {
    let mut manifest = manifest::load(&config.hub)?;
    let known = known(config, &manifest);
    for (skill, repo, record) in &known {
        manifest.skill_mut(skill)?.origin = Some(json!({ "type": "github", "repo": repo, "ref": "", "path": record.path, "commit": "", "tree": record.tree, "installedAt": "" }));
    }
    if !known.is_empty() { manifest::save(&config.hub, &mut manifest)? }
    Ok(known.len())
}

fn field<'a>(origin: &'a Value, name: &str) -> &'a str { origin[name].as_str().unwrap_or_default() }

fn is_edited(config: &Config, entry: &Entry, origin: &Value) -> Result<bool> {
    let source = managed(&config.hub, &entry.path)?;
    Ok(!source.exists() || content::content_hash(&source)? != field(origin, "tree"))
}

pub fn check_updates(config: &Config, fetch: Fetch) -> Result<Vec<Update>> {
    let manifest = manifest::load(&config.hub)?;
    let tracked: Vec<(&String, &Entry, &Value)> = manifest.skills.iter().filter_map(|(skill, entry)| Some((skill, entry, entry.origin.as_ref()?))).collect();
    let mut sources: Vec<(&str, &str)> = tracked.iter().map(|(_, _, origin)| (field(origin, "repo"), field(origin, "ref"))).collect();
    sources.sort();
    sources.dedup();
    let snapshots: HashMap<_, _> = sources.iter().copied().zip(in_parallel(&sources, |(repo, reference)| load_snapshot(fetch, repo, reference))).collect();
    Ok(tracked.into_iter().map(|(skill, entry, origin)| {
        let status = snapshots[&(field(origin, "repo"), field(origin, "ref"))].as_ref().map_err(String::clone).and_then(|snapshot| {
            let edited = is_edited(config, entry, origin)?;
            Ok(match snapshot.tree(field(origin, "path")) {
                None => ("missing", edited, Some("It is no longer in its repository.".into())),
                Some(tree) if tree == field(origin, "tree") || tree == field(origin, "skippedTree") => ("current", edited, None),
                Some(_) => ("available", edited, None),
            })
        });
        let (state, edited, detail) = status.unwrap_or_else(|error| ("failed", false, Some(error)));
        Update { skill: skill.clone(), repo: field(origin, "repo").into(), state, edited, detail }
    }).collect())
}

pub fn stage_update(config: &Config, fetch: Fetch, skill: &str) -> Result<StagedUpdate> {
    let manifest = manifest::load(&config.hub)?;
    let entry = manifest.skill(skill)?;
    let origin = entry.origin.as_ref().ok_or_else(|| format!("'{skill}' has no GitHub source."))?;
    let target = managed(&config.hub, &entry.path)?;
    let snapshot = load_snapshot(fetch, field(origin, "repo"), field(origin, "ref"))?;
    let token = stage(config, fetch, &snapshot, &[(field(origin, "path").into(), base_name(&target))], Some(skill.into()))?;
    let compared = get(&token).and_then(|item| Ok((is_edited(config, entry, origin)?, content::compare(&target, &item.skills[0].source)?)));
    match compared {
        Ok((edited, changes)) => Ok(StagedUpdate { token, edited, changes }),
        Err(error) => { let _ = discard(&token); Err(error) }
    }
}

/// Replace: use the new version. Both: also keep the current one as a separate skill. Skip: ignore this version.
pub fn finish_update(config: &Config, token: &str, action: &str) -> Result<Option<String>> {
    if !["replace", "both", "skip"].contains(&action) { return Err("Choose what to do with this update.".into()) }
    let item = get(token)?;
    let skill = item.replaces.ok_or("This download is not an update.")?;
    let Download { source, origin } = item.skills[0].clone();
    let mut manifest = manifest::load(&config.hub)?;
    manifest.ensure_ids();
    let mut entry = manifest.skills.get(&skill).filter(|entry| entry.origin.is_some()).cloned().ok_or_else(|| format!("'{skill}' is no longer in the hub."))?;
    let mut kept = None;
    if action == "skip" {
        if let Some(current) = &mut entry.origin { current["skippedTree"] = origin["tree"].clone() }
        manifest.skills.insert(skill, entry);
        manifest::save(&config.hub, &mut manifest)?;
    } else {
        Transaction::run(|transaction| {
            if action == "both" {
                let name = (1..).map(|index| if index == 1 { format!("{skill}-local") } else { format!("{skill}-local-{index}") })
                    .find(|name| !manifest.skills.contains_key(name) && !occupied(&config.hub.join(name))).unwrap_or_default();
                let target = managed(&config.hub, &entry.path)?;
                transaction.move_item(&target, &config.hub.join(&name))?;
                transaction.move_item(&source, &target)?;
                manifest.skills.insert(name.clone(), Entry { tags: entry.tags.clone(), ..Entry::new(&name, false) });
                kept = Some(name);
            } else { trash::replace_content(config, transaction, &skill, &entry, &source)? }
            entry.origin = Some(origin);
            manifest.skills.insert(skill.clone(), entry);
            manifest::save(&config.hub, &mut manifest)
        })?;
    }
    discard(token)?;
    Ok(kept)
}
