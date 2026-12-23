use super::paths::base_name;
use regex::Regex;
use serde::Serialize;
use std::collections::HashMap;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};
use std::time::SystemTime;
use yaml_rust2::{Yaml, YamlLoader};

const MARKDOWN: [&str; 3] = ["SKILL.md", "Skill.md", "skill.md"];
const MAX_BYTES: u64 = 256 * 1024;
const CACHE_LIMIT: usize = 2048;

#[derive(Clone, Serialize)]
pub struct Issue { pub severity: &'static str, pub code: &'static str, pub message: String }

impl Issue {
    fn new(severity: &'static str, code: &'static str, message: impl Into<String>) -> Self { Self { severity, code, message: message.into() } }
}

#[derive(Clone, Default)]
pub struct Metadata {
    pub name: String,
    pub description: String,
    /// Characters an app loads up front to know the skill exists.
    pub listed_chars: usize,
    /// Characters loaded when the skill is used, excluding bundled files.
    pub full_chars: usize,
    pub issues: Vec<Issue>,
    pub references: Vec<String>,
    /// References whose line also names something that could be the skill holding them.
    borrowed: Vec<(String, String)>,
}

macro_rules! pattern {
    ($name:ident, $source:literal) => { static $name: LazyLock<Regex> = LazyLock::new(|| Regex::new($source).unwrap()); };
}
pattern!(FRONTMATTER, r"\A---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|\z)");
pattern!(INLINE_CODE, r"`[^`\n]*`");
pattern!(LINK, r#"\]\(\s*(<[^>\n]+>|[^)\s]+)(?:\s+["'][^)]*)?\)"#);
pattern!(CODE_FILE, r"(?i)`((?:\./)?(?:scripts|references|assets)/[^`\s]+\.[a-z0-9]+)`");
pattern!(SCHEME, r"(?i)^[a-z][a-z0-9+.-]*:");
pattern!(PLACEHOLDER, r"[<>*{}$|]|\.\.\.");
pattern!(NAME, r"^[a-z0-9]+(?:-[a-z0-9]+)*$");
pattern!(BLOCK_SCALAR, r"^[>|][-+]?\d*$");

/// JavaScript string length, so both versions of the app agree.
fn length(value: &str) -> usize { value.encode_utf16().count() }

fn shorten(value: &str, limit: usize) -> String {
    let mut used = 0;
    value.chars().take_while(|c| { used += c.len_utf16(); used <= limit }).collect()
}

fn grouped(value: usize) -> String {
    let digits = value.to_string();
    let mut result = String::new();
    for (index, digit) in digits.chars().enumerate() {
        if index > 0 && (digits.len() - index).is_multiple_of(3) { result.push(',') }
        result.push(digit);
    }
    result
}

/// Tolerant fallback, so a skill with imperfect YAML still shows a description.
fn loose_field(source: &str, field: &str) -> String {
    let prefix = format!("{field}:");
    // check ascii case insensitive so unicode chars dont panic when slicing
    let mut lines = source.lines().skip_while(|line| {
        !line.get(..prefix.len()).is_some_and(|head| head.eq_ignore_ascii_case(&prefix))
    });
    let Some(first) = lines.next().map(|line| line[prefix.len()..].trim()) else { return String::new() };
    let mut collected = if BLOCK_SCALAR.is_match(first) { vec![] } else { vec![first] };
    collected.extend(lines.take_while(|line| line.trim().is_empty() || line.starts_with(char::is_whitespace)).map(str::trim));
    let joined = collected.join(" ");
    let value = joined.trim();
    let quoted = ['"', '\''].iter().find_map(|quote| value.strip_prefix(*quote)?.strip_suffix(*quote));
    quoted.unwrap_or(value).trim().to_string()
}

fn first_paragraph(body: &str) -> String {
    let mut paragraph = vec![];
    let mut in_code = false;
    for line in body.lines().map(str::trim) {
        if line.starts_with("```") { in_code = !in_code; continue }
        if in_code || line.is_empty() || line.starts_with('#') {
            if !paragraph.is_empty() { break }
            continue;
        }
        paragraph.push(line);
    }
    paragraph.join(" ")
}

fn without_code_blocks(body: &str) -> String {
    let blank = |c: char| c == ' ' || c == '\t' || c == '\r';
    let lines: Vec<&str> = body.split('\n').collect();
    let mut result = vec![];
    let mut index = 0;
    while index < lines.len() {
        let start = lines[index].trim_start_matches([' ', '\t']);
        let mark = start.chars().next().filter(|c| "`~".contains(*c));
        let run = mark.map_or(0, |mark| start.chars().take_while(|c| *c == mark).count());
        // An unclosed fence is left as text, like any other line.
        let close = (3..=run).rev().find_map(|size| lines[index + 1..].iter().position(|line| line.trim_matches(blank) == &start[..size]));
        match close {
            Some(offset) => { result.push(""); index += offset + 2 }
            None => { result.push(lines[index]); index += 1 }
        }
    }
    result.join("\n")
}

fn percent_decode(value: &str) -> Option<String> {
    let bytes = value.as_bytes();
    let mut result = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' {
            let digit = |at: usize| (*bytes.get(at)? as char).to_digit(16);
            result.push((digit(index + 1)? * 16 + digit(index + 2)?) as u8);
            index += 3;
        } else { result.push(bytes[index]); index += 1 }
    }
    String::from_utf8(result).ok()
}

/// Drops lines contrasting a good and a bad example, whose paths are made up.
fn without_examples(text: &str) -> String {
    let lines: Vec<&str> = text.lines().collect();
    let bad = |index: Option<usize>| index.and_then(|index| lines.get(index)).is_some_and(|line| line.contains('❌'));
    lines.iter().enumerate()
        .filter(|(index, line)| !bad(Some(*index)) && !(line.contains('✅') && (bad(index.checked_sub(1)) || bad(Some(index + 1)))))
        .map(|(_, line)| format!("{line}\n")).collect()
}

/// Pairs such as "`agents-sdk` skill, its `references/mcp.md`".
fn find_borrowed(body: &str) -> Vec<(String, String)> {
    without_code_blocks(body).lines().flat_map(|line| {
        let names: Vec<&str> = INLINE_CODE.find_iter(line).map(|code| code.as_str().trim_matches('`')).filter(|code| NAME.is_match(code)).collect();
        CODE_FILE.captures_iter(line).flat_map(|file| names.iter().map(|name| (file[1].trim_start_matches("./").to_string(), name.to_string())).collect::<Vec<_>>()).collect::<Vec<_>>()
    }).collect()
}

/// Local files a skill's instructions point at. Placeholders and examples in code blocks are ignored.
fn find_references(body: &str) -> Vec<String> {
    let text = without_code_blocks(body);
    let mut found: Vec<String> = vec![];
    let mut add = |raw: &str| {
        let raw = raw.strip_prefix('<').unwrap_or(raw);
        let raw = raw.strip_suffix('>').unwrap_or(raw);
        let target = raw.split(['?', '#']).next().unwrap_or_default();
        let target = percent_decode(target).unwrap_or_else(|| target.to_string());
        if target.is_empty() || SCHEME.is_match(&target) || target.starts_with(['/', '\\', '~']) || PLACEHOLDER.is_match(&target) { return }
        let mut parts: Vec<&str> = vec![];
        for part in target.split('/') {
            match part {
                "" | "." => {}
                ".." => { if parts.pop().is_none() { return } }
                other => parts.push(other),
            }
        }
        let normalized = parts.join("/");
        if !normalized.is_empty() && !normalized.starts_with("..") && !found.contains(&normalized) { found.push(normalized) }
    };
    for link in LINK.captures_iter(&INLINE_CODE.replace_all(&text, "")) {
        // "[title](URL)" is a template, not a file.
        if link[1].contains(['.', '/']) { add(&link[1]) }
    }
    for code in CODE_FILE.captures_iter(&without_examples(&text)) { add(&code[1]) }
    found
}

fn read_fields(source: &str) -> Result<HashMap<String, String>, String> {
    let documents = YamlLoader::load_from_str(source).map_err(|error| error.to_string())?;
    let fields = match documents.into_iter().next() {
        Some(Yaml::Hash(fields)) => fields,
        None | Some(Yaml::Null | Yaml::Boolean(false)) => return Ok(HashMap::new()),
        Some(_) => return Err("Expected a list of fields.".into()),
    };
    Ok(fields.into_iter().filter_map(|(key, value)| {
        let value = match value {
            Yaml::String(value) => value,
            Yaml::Integer(value) => value.to_string(),
            Yaml::Real(value) => value.parse::<f64>().map(|number| number.to_string()).unwrap_or(value),
            _ => return None,
        };
        Some((key.into_string()?, value.trim().to_string()))
    }).collect())
}

pub fn parse(content: &str) -> Metadata {
    let text = content.strip_prefix('\u{feff}').unwrap_or(content);
    let mut issues = vec![];
    let found = FRONTMATTER.captures(text);
    let mut fields = HashMap::new();
    if let Some(found) = &found {
        let source = found.get(1).map_or("", |part| part.as_str());
        fields = read_fields(source).unwrap_or_else(|error| {
            let detail = error.lines().next().unwrap_or_default().trim_end().trim_end_matches(':');
            issues.push(Issue::new("error", "frontmatter-invalid", format!("The frontmatter isn't valid YAML: {detail}. Quoting the description often fixes this.")));
            ["name", "description"].map(|field| (field.to_string(), loose_field(source, field))).into()
        });
        let missing = |field: &str| fields.get(field).is_none_or(String::is_empty);
        if missing("name") { issues.push(Issue::new("error", "name-missing", "The frontmatter has no name.")) }
        if missing("description") { issues.push(Issue::new("error", "description-missing", "The frontmatter has no description, so apps can't tell when to use this skill.")) }
    } else if text.starts_with("---") {
        issues.push(Issue::new("error", "frontmatter-invalid", "The frontmatter is never closed with a second --- line."));
    } else {
        issues.push(Issue::new("error", "frontmatter-missing", "The skill has no frontmatter with a name and description."));
    }
    let mut take = |field: &str| fields.remove(field).unwrap_or_default();
    let (name, description, when_to_use) = (take("name"), take("description"), take("when_to_use"));
    if !name.is_empty() && (length(&name) > 64 || !NAME.is_match(&name)) {
        issues.push(Issue::new("warning", "name-format", format!("The name '{}' should use up to 64 lowercase letters, numbers and single hyphens.", shorten(&name, 80))));
    }
    if length(&description) > 1024 {
        issues.push(Issue::new("warning", "description-long", format!("The description is {} characters. The limit in the skill format is 1,024.", grouped(length(&description)))));
    }
    let lines = text.matches('\n').count() + 1;
    if lines > 500 {
        issues.push(Issue::new("suggestion", "long", format!("SKILL.md has {} lines. Moving detail into separate files keeps it under the recommended 500.", grouped(lines))));
    }
    let body = found.map_or(text, |found| &text[found.get(0).unwrap().end()..]);
    let shown = if description.is_empty() { first_paragraph(body) } else { description };
    Metadata {
        listed_chars: length(&name) + length(&shown) + length(&when_to_use),
        description: shorten(&shown, 4000),
        references: find_references(body),
        borrowed: find_borrowed(body),
        full_chars: 0,
        name,
        issues,
    }
}

#[cfg(unix)]
fn stamp_of(stat: &std::fs::Metadata) -> (Option<SystemTime>, i64, i64, u64) {
    use std::os::unix::fs::MetadataExt;
    (stat.modified().ok(), stat.ctime(), stat.ctime_nsec(), stat.len())
}
#[cfg(not(unix))]
fn stamp_of(stat: &std::fs::Metadata) -> (Option<SystemTime>, i64, i64, u64) {
    (stat.modified().ok(), 0, 0, stat.len())
}

type Stamp = (Option<SystemTime>, i64, i64, u64);
static CACHE: LazyLock<Mutex<HashMap<PathBuf, (Stamp, Metadata)>>> = LazyLock::new(Default::default);

fn find_markdown_meta(item: &Path, is_directory: bool) -> Option<(PathBuf, std::fs::Metadata)> {
    if !is_directory {
        let stat = item.metadata().ok()?;
        return stat.is_file().then(|| (item.to_path_buf(), stat));
    }
    for name in MARKDOWN {
        let candidate = item.join(name);
        if let Ok(stat) = candidate.metadata() {
            if stat.is_file() { return Some((candidate, stat)) }
        }
    }
    None
}

pub fn find_markdown(item: &Path, is_directory: bool) -> Option<PathBuf> {
    find_markdown_meta(item, is_directory).map(|(file, _)| file)
}

fn read_file(file: &Path, stat: &std::fs::Metadata) -> std::io::Result<Metadata> {
    let stamp = stamp_of(stat);
    // unlock before reading disk so other threads dont get stuck waiting
    if let Some((_, metadata)) = CACHE.lock().unwrap_or_else(|error| error.into_inner()).get(file).filter(|(saved, _)| *saved == stamp) {
        return Ok(metadata.clone());
    }
    let mut buffer = Vec::with_capacity(stat.len().min(MAX_BYTES) as usize);
    std::fs::File::open(file)?.take(MAX_BYTES).read_to_end(&mut buffer)?;
    let content = String::from_utf8_lossy(&buffer);
    let mut metadata = parse(&content);
    metadata.full_chars = if stat.len() > MAX_BYTES { stat.len() as usize } else { length(&content) };
    let mut cache = CACHE.lock().unwrap_or_else(|error| error.into_inner());
    if cache.len() >= CACHE_LIMIT {
        if let Some(key) = cache.keys().next().cloned() { cache.remove(&key); }
    }
    cache.insert(file.to_path_buf(), (stamp, metadata.clone()));
    Ok(metadata)
}

pub fn read(item: &Path, is_directory: bool) -> Metadata {
    let failed = |code, message: &str| Metadata { issues: vec![Issue::new("error", code, message)], ..Metadata::default() };
    match find_markdown_meta(item, is_directory) {
        None => failed("markdown-missing", "This folder has no SKILL.md, so apps will not load it as a skill."),
        Some((file, stat)) => read_file(&file, &stat).unwrap_or_else(|_| failed("unreadable", "SKILL.md can't be read. Check its permissions.")),
    }
}

/// Content checks plus the ones that depend on where the skill lives.
pub fn issues(item: &Path, is_directory: bool, metadata: &Metadata) -> Vec<Issue> {
    let mut issues = metadata.issues.clone();
    let folder = if is_directory { base_name(item) } else { item.file_stem().unwrap_or_default().to_string_lossy().into_owned() };
    if !metadata.name.is_empty() && metadata.name != folder {
        let place = if is_directory { "folder" } else { "file" };
        issues.push(Issue::new("warning", "name-mismatch", format!("The name '{}' doesn't match its {place}, '{folder}'.", metadata.name)));
    }
    if is_directory {
        let elsewhere = |reference: &String| metadata.borrowed.iter().any(|(file, skill)| file == reference && item.with_file_name(skill).join(file).exists());
        let missing: Vec<&str> = metadata.references.iter().filter(|reference| !item.join(reference).exists() && !elsewhere(reference)).map(String::as_str).collect();
        if !missing.is_empty() {
            let more = if missing.len() > 3 { format!(" and {} more", missing.len() - 3) } else { String::new() };
            issues.push(Issue::new("warning", "reference-missing", format!("The instructions mention files that aren't in the skill: {}{more}.", missing[..missing.len().min(3)].join(", "))));
        }
    }
    issues
}

#[cfg(test)]
mod tests {
    use super::*;

    fn codes(content: &str) -> Vec<&'static str> { parse(content).issues.iter().map(|issue| issue.code).collect() }

    #[test]
    fn reads_fields_and_counts_utf16() {
        let skill = parse("\u{feff}---\r\nname: my-skill\r\ndescription: >\r\n  Two\r\n  lines 😀\r\n---\r\nBody");
        assert_eq!((skill.name.as_str(), skill.description.as_str()), ("my-skill", "Two lines 😀"));
        assert_eq!(skill.listed_chars, 8 + 12);
        assert!(skill.issues.is_empty());
    }

    #[test]
    fn keeps_a_description_when_yaml_is_invalid() {
        let skill = parse("---\nname: a\ndescription: Use when: something: else\n---\n");
        assert_eq!(skill.description, "Use when: something: else");
        assert_eq!(skill.issues[0].code, "frontmatter-invalid");
    }

    #[test]
    fn loose_field_handles_unicode_without_panicking() {
        let skill = parse("---\nİnvalid: yes\nKey: val\nNAME: unicode-ok\nDESCRIPTION: bad: yaml: here\n---\n");
        assert_eq!(skill.name, "unicode-ok");
        assert_eq!(skill.description, "bad: yaml: here");
    }

    #[test]
    fn reports_missing_and_unclosed_frontmatter() {
        assert_eq!(codes("# Title\n\nText"), ["frontmatter-missing"]);
        assert_eq!(codes("---\nname: a\n"), ["frontmatter-invalid"]);
        assert_eq!(codes("---\n---\n"), ["name-missing", "description-missing"]);
        assert_eq!(parse("# Title\n\nFirst\nparagraph\n\nSecond").description, "First paragraph");
    }

    #[test]
    fn finds_only_real_references() {
        let body = "[a](docs/a%20b.md#x) [t](URL) [w](https://x.y) [up](../z.md) `scripts/run.sh` `[c](c.md)`\n````md\n[no](no.md)\n```\n[no](no2.md)\n````\n<a> [b](<b c.md>)";
        assert_eq!(find_references(body), ["docs/a b.md", "b c.md", "scripts/run.sh"]);
    }

    #[test]
    fn made_up_example_paths_are_not_references() {
        let body = "- ✅ Use: `scripts/helper.py`\n- ❌ Avoid: `scripts/other.py`\n\n- ✅ Run `scripts/real.sh`\n";
        assert_eq!(find_references(body), ["scripts/real.sh"]);
    }

    #[test]
    fn a_file_in_another_skill_is_missing_only_if_that_skill_lacks_it() {
        let root = std::env::temp_dir().join(format!("allskills-borrowed-{}", crate::core::new_id()));
        std::fs::create_dir_all(root.join("tools/references")).unwrap();
        std::fs::create_dir_all(root.join("guide")).unwrap();
        std::fs::write(root.join("tools/references/a.md"), "x").unwrap();
        let codes = |line: &str| {
            let metadata = parse(&format!("---\nname: guide\ndescription: Guides.\n---\n{line}\n"));
            issues(&root.join("guide"), true, &metadata).iter().map(|issue| issue.code).collect::<Vec<_>>()
        };
        assert!(codes("Use the `tools` skill, its `references/a.md`.").is_empty());
        assert_eq!(codes("Use the `tools` skill, its `references/b.md`."), ["reference-missing"]);
        assert_eq!(codes("Read `references/a.md`."), ["reference-missing"]);
        std::fs::remove_dir_all(root).unwrap();
    }
}
