use super::config::Config;
use super::manifest::Entry;
use super::paths::{base_name, managed, normalize, occupied};
use super::scan::compare_names;
use super::{at, manifest, metadata, Result};
use regex::Regex;
use serde::Serialize;
use serde_json::{json, Value};
use sha1::Sha1;
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::LazyLock;

const IGNORED: [&str; 5] = [".DS_Store", ".git", "node_modules", "__pycache__", "Thumbs.db"];
const MAX_FILES: usize = 500;
const MAX_TEXT: u64 = 512 * 1024;
static SCRIPT: LazyLock<Regex> = LazyLock::new(|| Regex::new(
    r"(?i)\.(?:sh|bash|zsh|fish|command|py|rb|pl|js|mjs|cjs|ts|tsx|jsx|ps1|bat|cmd|php|lua|swift|go|rs|applescript|scpt)$").unwrap());

#[derive(Serialize)]
pub struct File { pub path: String, pub size: u64, pub kind: &'static str }

#[derive(Serialize)]
pub struct Content { pub path: String, pub content: String, pub hash: String, pub truncated: bool, pub kind: &'static str }

fn read_start(file: &Path, limit: u64) -> Result<Vec<u8>> {
    let mut buffer = vec![];
    let read = std::fs::File::open(file).and_then(|file| file.take(limit).read_to_end(&mut buffer));
    read.map_err(|error| format!("{}: {error}", file.display()))?;
    Ok(buffer)
}

#[cfg(unix)]
fn is_executable(stat: &std::fs::Metadata) -> bool {
    use std::os::unix::fs::PermissionsExt;
    stat.permissions().mode() & 0o111 != 0
}
#[cfg(not(unix))]
fn is_executable(_stat: &std::fs::Metadata) -> bool { false }

/// The permission Git records.
#[cfg(unix)]
fn is_owner_executable(stat: &std::fs::Metadata) -> bool { std::os::unix::fs::PermissionsExt::mode(&stat.permissions()) & 0o100 != 0 }
#[cfg(not(unix))]
fn is_owner_executable(_stat: &std::fs::Metadata) -> bool { false }

fn classify(file: &Path, stat: &std::fs::Metadata, sample: &[u8]) -> &'static str {
    if sample.contains(&0) { "binary" }
    else if SCRIPT.is_match(&file.to_string_lossy()) || sample.starts_with(b"#!") || is_executable(stat) { "script" }
    else { "text" }
}

fn kind_of(file: &Path, stat: &std::fs::Metadata) -> Result<&'static str> {
    // use a stack buffer here so we dont allocate a vec for every single file
    let mut buf = [0u8; 8000];
    let mut handle = std::fs::File::open(file).map_err(|error| format!("{}: {error}", file.display()))?;
    let mut total = 0;
    while total < buf.len() {
        let n = handle.read(&mut buf[total..]).map_err(|error| format!("{}: {error}", file.display()))?;
        if n == 0 { break }
        total += n;
    }
    Ok(classify(file, stat, &buf[..total]))
}

pub fn list(root: &Path) -> Result<(Vec<File>, bool)> {
    fn describe(item: &Path, path: String) -> Result<File> {
        let stat = item.metadata().map_err(|error| error.to_string())?;
        Ok(File { path, size: stat.len(), kind: kind_of(item, &stat)? })
    }
    fn visit(folder: &Path, prefix: &str, files: &mut Vec<File>) -> Result<bool> {
        let mut items: Vec<_> = std::fs::read_dir(folder).map_err(|error| error.to_string())?.flatten().collect();
        items.sort_by(|a, b| compare_names(&a.file_name().to_string_lossy(), &b.file_name().to_string_lossy(), false));
        let mut truncated = false;
        for item in items {
            let name = item.file_name().to_string_lossy().into_owned();
            if IGNORED.contains(&name.as_str()) { continue }
            if files.len() >= MAX_FILES { return Ok(true) }
            let Ok(kind) = item.file_type() else { continue };
            if kind.is_dir() { truncated |= visit(&item.path(), &format!("{prefix}{name}/"), files)? }
            else if kind.is_file() { files.push(describe(&item.path(), format!("{prefix}{name}"))?) }
        }
        Ok(truncated)
    }
    let mut files = vec![];
    if !root.is_dir() { return Ok((vec![describe(root, base_name(root))?], false)) }
    let truncated = visit(root, "", &mut files)?;
    Ok((files, truncated))
}

/// Resolve a file inside a skill, refusing traversal and links that lead outside it.
pub fn resolve_inside(root: &Path, relative: &str) -> Result<PathBuf> {
    const CHOOSE: &str = "Choose a file in this skill.";
    if relative.is_empty() || relative.contains('\0') || Path::new(relative).has_root() { return Err(CHOOSE.into()) }
    let root_path = dunce::canonicalize(root).map_err(|error| error.to_string())?;
    if root_path.is_file() { return if relative == base_name(root) { Ok(root_path) } else { Err(CHOOSE.into()) } }
    let file = normalize(&root_path.join(relative));
    let inside = |path: &Path| path != root_path && path.starts_with(&root_path);
    if !inside(&file) { return Err(CHOOSE.into()) }
    if !occupied(&file) { return Err(format!("'{relative}' no longer exists.")) }
    let real = dunce::canonicalize(&file).map_err(|error| error.to_string())?;
    if !inside(&real) { return Err(format!("'{relative}' links to a file outside this skill.")) }
    Ok(real)
}

pub fn read(root: &Path, relative: &str) -> Result<Content> {
    let file = resolve_inside(root, relative)?;
    let stat = file.metadata().map_err(|error| error.to_string())?;
    if !stat.is_file() { return Err("Choose a file in this skill.".into()) }
    // only open and read the file once instead of twice
    let data = read_start(&file, MAX_TEXT)?;
    let kind = classify(&file, &stat, &data[..data.len().min(8000)]);
    let mut result = Content { path: relative.into(), content: String::new(), hash: String::new(), truncated: false, kind };
    if kind == "binary" { return Ok(result) }
    result.truncated = stat.len() > MAX_TEXT;
    if !result.truncated { result.hash = hash_text(&data) }
    result.content = String::from_utf8_lossy(&data).into_owned();
    Ok(result)
}

pub fn hash_text(data: &[u8]) -> String { format!("{:x}", Sha256::digest(data)) }

fn git_hash(kind: &str, data: &[u8]) -> [u8; 20] {
    Sha1::new().chain_update(format!("{kind} {}\0", data.len())).chain_update(data).finalize().into()
}

fn hex(hash: [u8; 20]) -> String { hash.iter().map(|byte| format!("{byte:02x}")).collect() }

pub fn git_blob_hash(data: &[u8]) -> String { hex(git_hash("blob", data)) }

fn git_tree(folder: &Path) -> Result<Option<[u8; 20]>> {
    let mut entries = vec![];
    for item in std::fs::read_dir(folder).map_err(at(folder))? {
        let item = item.map_err(at(folder))?;
        let (path, name) = (item.path(), item.file_name().to_string_lossy().into_owned());
        if IGNORED.contains(&name.as_str()) { continue }
        let stat = path.symlink_metadata().map_err(at(&path))?;
        let (mode, hash) = if stat.file_type().is_symlink() {
            ("120000", git_hash("blob", std::fs::read_link(&path).map_err(at(&path))?.to_string_lossy().as_bytes()))
        } else if stat.is_file() {
            (if is_owner_executable(&stat) { "100755" } else { "100644" }, git_hash("blob", &std::fs::read(&path).map_err(at(&path))?))
        } else if stat.is_dir() {
            let Some(hash) = git_tree(&path)? else { continue };
            ("40000", hash)
        } else { continue };
        // Git sorts folders as if their names ended in a slash.
        let key = if mode == "40000" { format!("{name}/") } else { name.clone() };
        entries.push((key, mode, name, hash));
    }
    if entries.is_empty() { return Ok(None) }
    entries.sort();
    let body: Vec<u8> = entries.iter().flat_map(|(_, mode, name, hash)| [format!("{mode} {name}\0").as_bytes(), hash].concat()).collect();
    Ok(Some(git_hash("tree", &body)))
}

/// The hash Git gives this file or folder, so it can be compared with GitHub without downloading anything.
pub fn content_hash(item: &Path) -> Result<String> {
    if item.is_dir() { return Ok(git_tree(item)?.map_or_else(|| "empty".into(), hex)) }
    Ok(git_blob_hash(&std::fs::read(item).map_err(at(item))?))
}

#[derive(Debug, Serialize)]
pub struct Change { pub path: String, pub change: &'static str, before: Option<String>, after: Option<String>, script: bool }

/// File-level differences. Text is included for display; binaries and very large files are only named.
pub fn compare(before: &Path, after: &Path) -> Result<Vec<Change>> {
    let files = |root: &Path| -> Result<BTreeMap<String, File>> {
        let (files, truncated) = list(root)?;
        if truncated { return Err(format!("This skill has more than {MAX_FILES} files, which is too many to compare here.")) }
        // Two single-file skills are the same document whatever they are called.
        let single = root.is_file();
        Ok(files.into_iter().map(|file| (if single { "SKILL.md".into() } else { file.path.clone() }, file)).collect())
    };
    let shown = |root: &Path, file: Option<&File>| match file {
        Some(file) if file.kind != "binary" && file.size <= MAX_TEXT => read(root, &file.path).map(|content| Some(content.content)),
        _ => Ok(None),
    };
    let bytes = |root: &Path, file: &File| resolve_inside(root, &file.path).and_then(|path| std::fs::read(&path).map_err(at(&path)));
    let (left, right) = (files(before)?, files(after)?);
    let mut changes = vec![];
    for name in left.keys().chain(right.keys()).collect::<BTreeSet<_>>() {
        let (a, b) = (left.get(name), right.get(name));
        let change = match (a, b) {
            (None, _) => "added",
            (_, None) => "removed",
            (Some(a), Some(b)) if a.size == b.size && bytes(before, a)? == bytes(after, b)? => continue,
            _ => "changed",
        };
        let script = [a, b].into_iter().flatten().any(|file| file.kind == "script");
        changes.push(Change { path: name.clone(), change, before: shown(before, a)?, after: shown(after, b)?, script });
    }
    Ok(changes)
}

pub fn source_of(config: &Config, entry: &Entry) -> Result<PathBuf> {
    let source = managed(&config.hub, &entry.path)?;
    if source.exists() { Ok(source) } else { Err("This skill's source is missing.".into()) }
}

fn skill_at(config: &Config, name: &str) -> Result<(bool, PathBuf)> {
    let manifest = manifest::load(&config.hub)?;
    let entry = manifest.skill(name)?;
    Ok((entry.is_directory(), source_of(config, entry)?))
}

pub fn file_path(config: &Config, name: &str, relative: &str) -> Result<PathBuf> { resolve_inside(&skill_at(config, name)?.1, relative) }

pub fn skill_files(config: &Config, name: &str) -> Result<Value> {
    let (is_directory, source) = skill_at(config, name)?;
    let markdown = metadata::find_markdown(&source, is_directory).map(|file| read(&source, &base_name(&file))).transpose()?;
    let (files, truncated) = list(&source)?;
    Ok(json!({ "files": files, "truncated": truncated, "markdown": markdown }))
}

pub fn skill_file(config: &Config, name: &str, relative: &str) -> Result<Content> { read(&skill_at(config, name)?.1, relative) }

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refuses_files_outside_the_skill() {
        let root = std::env::temp_dir().join(format!("allskills-content-{}", std::process::id()));
        std::fs::create_dir_all(root.join("skill")).unwrap();
        std::fs::write(root.join("secret.txt"), "no").unwrap();
        std::fs::write(root.join("skill/SKILL.md"), "yes").unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(root.join("secret.txt"), root.join("skill/link.txt")).unwrap();
        let skill = root.join("skill");
        assert_eq!(read(&skill, "SKILL.md").unwrap().content, "yes");
        assert!(read(&skill, "../secret.txt").is_err());
        assert!(read(&skill, "/etc/hosts").is_err());
        #[cfg(unix)]
        assert!(read(&skill, "link.txt").is_err());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn classifies_text_script_and_binary_files() {
        let root = std::env::temp_dir().join(format!("allskills-kinds-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(root.join("note.md"), "hello").unwrap();
        std::fs::write(root.join("run.sh"), "#!/bin/sh\necho hi\n").unwrap();
        std::fs::write(root.join("data.bin"), b"\x00\x01\x02").unwrap();
        assert_eq!(read(&root, "note.md").unwrap().kind, "text");
        assert!(!read(&root, "note.md").unwrap().hash.is_empty());
        assert_eq!(read(&root, "run.sh").unwrap().kind, "script");
        let bin = read(&root, "data.bin").unwrap();
        assert_eq!(bin.kind, "binary");
        assert!(bin.content.is_empty());
        std::fs::remove_dir_all(root).unwrap();
    }
}
