//! Prints what the app reads, for comparison with the TypeScript version.
use allskills::core::{config::Config, content, library, scan};
use serde_json::{json, Value};

fn main() -> Result<(), String> {
    let config = Config::load()?;
    let started = std::time::Instant::now();
    let found = scan::library(&config)?;
    let first = started.elapsed();
    let started = std::time::Instant::now();
    scan::library(&config)?;
    eprintln!("scan {first:?}, again {:?}", started.elapsed());
    let files: serde_json::Map<String, Value> = found.skills.iter()
        .map(|skill| (skill.name.clone(), content::skill_files(&config, &skill.name).unwrap_or_else(|error| json!({ "error": error })))).collect();
    println!("{}", json!({
        "skills": found, "check": scan::check_links(&config, false)?, "state": library::state(&config)?, "status": library::app_status(&config)?,
        "apps": config.apps, "settings": config.settings(), "setup": config.hub_setup(), "files": files,
    }));
    Ok(())
}
