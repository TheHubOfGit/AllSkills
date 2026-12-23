use super::Result;
use std::collections::HashMap;
use std::ffi::OsString;
use std::path::{Component, Path, PathBuf};

pub type Cache = HashMap<PathBuf, PathBuf>;

pub fn text(path: &Path) -> String { path.to_string_lossy().into_owned() }

pub fn base_name(path: &Path) -> String {
    path.file_name().map(|name| name.to_string_lossy().into_owned()).unwrap_or_default()
}

/// Lexical cleanup only. Links are not followed.
pub fn normalize(path: &Path) -> PathBuf {
    let mut result = PathBuf::new();
    for part in path.components() {
        match part {
            Component::CurDir => {}
            Component::ParentDir => { if !result.pop() && !path.is_absolute() { result.push("..") } }
            other => result.push(other),
        }
    }
    result
}

pub fn resolve(path: &Path) -> PathBuf {
    if path.is_absolute() { return normalize(path) }
    normalize(&std::env::current_dir().unwrap_or_default().join(path))
}

/// Resolve linked ancestors even when the final destination does not exist.
pub fn canonical(value: &Path, cache: &mut Cache) -> Result<PathBuf> {
    let resolved = resolve(value);
    if let Some(found) = cache.get(&resolved) { return Ok(found.clone()) }
    let mut existing = resolved.clone();
    let mut suffix: Vec<OsString> = Vec::new();
    while !existing.exists() {
        let (Some(parent), Some(name)) = (existing.parent(), existing.file_name()) else { break };
        suffix.push(name.to_owned());
        existing = parent.to_path_buf();
    }
    let mut result = dunce::canonicalize(&existing).map_err(|error| format!("{}: {error}", existing.display()))?;
    result.extend(suffix.iter().rev());
    cache.insert(resolved, result.clone());
    Ok(result)
}

/// Resolve folder aliases without resolving the skill link itself.
pub fn link_location(value: &Path, cache: &mut Cache) -> Result<PathBuf> {
    let parent = value.parent().unwrap_or(value);
    Ok(canonical(parent, cache)?.join(value.file_name().unwrap_or_default()))
}

/// True for anything at this path, including a broken link.
pub fn occupied(path: &Path) -> bool { path.symlink_metadata().is_ok() }

pub fn is_link(path: &Path) -> bool { path.symlink_metadata().is_ok_and(|item| item.file_type().is_symlink()) }

/// Windows reports a folder link's target in a longer form (`\\?\C:\…`) that never equals an ordinary path.
pub fn read_link(link: &Path) -> std::io::Result<PathBuf> { std::fs::read_link(link).map(|target| dunce::simplified(&target).to_path_buf()) }

pub fn points_to(link: &Path, target: &Path) -> bool {
    points_to_with_real(link, target, None)
}

pub fn points_to_with_real(link: &Path, target: &Path, target_real: Option<&Path>) -> bool {
    let Ok(raw) = read_link(link) else { return false };
    let target = resolve(target);
    if resolve(&link.parent().unwrap_or(link).join(raw)) == target { return true }
    let Ok(link_real) = dunce::canonicalize(link) else { return false };
    match target_real {
        Some(real) => link_real == real,
        None => dunce::canonicalize(&target).is_ok_and(|real| link_real == real),
    }
}

pub fn validate_name(value: &str, label: &str) -> Result<()> {
    let stem = value.split('.').next().unwrap_or_default().to_ascii_lowercase();
    let device = ["con", "prn", "aux", "nul"].contains(&stem.as_str())
        || (stem.len() == 4 && (stem.starts_with("com") || stem.starts_with("lpt")) && matches!(stem.as_bytes()[3], b'1'..=b'9'));
    let invalid = value.is_empty() || value != value.trim() || value.encode_utf16().count() > 200
        || value.chars().any(|c| "<>:\"/\\|?*".contains(c) || c < ' ')
        || value.starts_with('.') || value.ends_with('.') || device
        || ["__proto__", "constructor", "prototype", "manifest.json", "manifest.json.bak"].contains(&value);
    if invalid { return Err(format!("{label} must be a plain file name without path separators, reserved names, or leading dots.")) }
    Ok(())
}

pub fn managed(hub: &Path, relative: &str) -> Result<PathBuf> {
    let name = relative.strip_suffix('/').unwrap_or(relative);
    validate_name(name, "Manifest path")?;
    Ok(hub.join(name))
}
