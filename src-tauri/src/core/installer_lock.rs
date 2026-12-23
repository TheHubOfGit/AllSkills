use super::config::Config;
use regex::Regex;
use serde_json::Value;
use std::collections::HashMap;
use std::sync::LazyLock;

static REPO: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^https://github\.com/([A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+?)(?:\.git)?/?$").unwrap());
static MARKER: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)/?SKILL\.md$").unwrap());

pub struct Record { pub repo: Option<String>, pub path: String, pub tree: String }

/// Skills tracked by the `skills` command-line installer, which may rewrite its own copies later.
pub fn read(config: &Config) -> HashMap<String, Record> {
    let lock: Value = std::fs::read(config.home.join(".agents/.skill-lock.json")).ok()
        .and_then(|data| serde_json::from_slice(&data).ok()).unwrap_or_default();
    let skills = lock["skills"].as_object().cloned().unwrap_or_default();
    skills.into_iter().map(|(name, record)| {
        let field = |key: &str| record[key].as_str().unwrap_or_default();
        let repo = REPO.captures(field("sourceUrl")).filter(|_| field("sourceType") == "github").map(|found| found[1].to_string());
        (name, Record { repo, path: MARKER.replace(field("skillPath"), "").into_owned(), tree: field("skillFolderHash").into() })
    }).collect()
}
