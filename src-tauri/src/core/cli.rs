//! `allskills add` and `allskills hub`, so scripts and AI agents can share a skill without the window.
use super::config::Config;
use super::{commands, operations, Result};
use std::path::Path;

/// Runs a command and gives its exit code. None means the app should open, whatever else was passed to it.
pub fn run(args: &[String]) -> Option<i32> {
    let result = match args.first()?.as_str() {
        "hub" => Config::load().map(|config| (config.hub.display().to_string(), true)),
        "add" => match args.get(1) {
            Some(source) => { let _guard = commands::changing(); Config::load().and_then(|config| add(&config, source)) }
            None => Err("Usage: allskills add <skill name or folder>".into()),
        },
        _ => return None,
    };
    Some(match result {
        Ok((message, complete)) => { println!("{message}"); if complete { 0 } else { 2 } }
        Err(error) => { eprintln!("{error}"); 1 }
    })
}

/// What happened, and whether every app got its link.
pub fn add(config: &Config, source: &str) -> Result<(String, bool)> {
    // A relative path is only a skill's name when nothing by that name is in the current folder.
    let local = Path::new(source).join("SKILL.md").exists() && !config.hub.join(source).exists();
    let absolute = if local { std::path::absolute(source).map_err(|error| error.to_string())?.display().to_string() } else { source.into() };
    let (name, shared) = operations::share(config, &absolute)?;
    let mut lines = vec![format!("'{name}' is in {} and linked to {} apps.", config.hub.join(&name).display(), shared.count)];
    lines.extend(shared.failures.iter().map(|failure| format!("Not linked to {}: {}", failure.name, failure.error)));
    Ok((lines.join("\n"), shared.failures.is_empty()))
}
