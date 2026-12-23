use super::paths::{normalize, resolve, text, validate_name};
use super::{at, Result};
use serde::Serialize;
use serde_json::{json, Map, Value};
use std::collections::HashSet;
use std::path::{Path, PathBuf};

#[derive(Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum RootKind { Plugin, BuiltIn, Cli }

#[derive(Clone, Serialize)]
pub struct DiscoveryRoot { pub path: PathBuf, pub source: RootKind }

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct App {
    pub id: String,
    pub label: String,
    pub primary: PathBuf,
    pub paths: Vec<PathBuf>,
    pub source: &'static str,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub discovery_roots: Vec<DiscoveryRoot>,
    /// A folder the app also reads. Links saved there are managed, but new ones are never added to it.
    #[serde(skip)]
    pub also_reads: Option<PathBuf>,
}

/// Everything read from the environment and the settings file, taken once per request.
pub struct Config {
    pub home: PathBuf,
    pub hub: PathBuf,
    pub hub_source: &'static str,
    pub apps: Vec<App>,
    settings: Map<String, Value>,
    settings_file: PathBuf,
}

fn settings_file(home: &Path) -> PathBuf {
    let folder = if cfg!(target_os = "macos") { home.join("Library/Application Support") }
        else if cfg!(windows) { std::env::var_os("APPDATA").map(PathBuf::from).unwrap_or_else(|| home.join("AppData/Roaming")) }
        else { std::env::var_os("XDG_CONFIG_HOME").map(PathBuf::from).unwrap_or_else(|| home.join(".config")) };
    folder.join("allskills").join("app-settings.json")
}

fn expand(home: &Path, value: &str) -> Option<PathBuf> {
    let value = value.trim();
    if value.is_empty() { return None }
    if value == "~" { return Some(home.to_path_buf()) }
    let inside = value.strip_prefix("~/").or_else(|| value.strip_prefix("~\\"));
    let path = resolve(&inside.map_or_else(|| PathBuf::from(value), |rest| home.join(rest)));
    // Early versions could save "~" as if it were a folder name.
    let misread = path.components().skip_while(|part| part.as_os_str() != "~").skip(1).collect::<PathBuf>();
    if misread != Path::new("") && !path.exists() && home.join(&misread).exists() { return Some(home.join(misread)) }
    Some(path)
}

fn built_in(home: &Path) -> Vec<App> {
    let app = |id: &str, label: &str, folders: &[&str]| {
        let paths: Vec<PathBuf> = folders.iter().map(|folder| normalize(&home.join(folder))).collect();
        App { id: id.into(), label: label.into(), primary: paths[0].clone(), paths, source: "built-in", discovery_roots: vec![], also_reads: None }
    };
    // The stored identifier predates the Antigravity name; existing links depend on it.
    let mut antigravity = app("gemini", "Antigravity", &[".gemini/config/skills", ".gemini/antigravity/skills", ".gemini/skills"]);
    antigravity.discovery_roots = [
        (".gemini/config/plugins", RootKind::Plugin),
        (".gemini/antigravity/builtin/skills", RootKind::BuiltIn),
        (".gemini/antigravity-cli/skills", RootKind::Cli),
        (".gemini/antigravity-cli/plugins", RootKind::Plugin),
    ].map(|(path, source)| DiscoveryRoot { path: normalize(&home.join(path)), source }).into();
    // Cursor rewrites its built-in folder itself. Earlier versions made links there, and those still work.
    let mut cursor = app("cursor", "Cursor", &[".cursor/skills"]);
    let built_in = normalize(&home.join(".cursor/skills-cursor"));
    cursor.discovery_roots = vec![DiscoveryRoot { path: built_in.clone(), source: RootKind::BuiltIn }];
    cursor.also_reads = Some(built_in);
    vec![
        antigravity,
        cursor,
        app("claude", "Claude", &[".claude/skills"]),
        app("codex", "Codex", &[".codex/skills"]),
        app("copilot", "Copilot", &[".copilot/skills"]),
        app("openclaw", "OpenClaw", &[".openclaw/skills"]),
        app("opencode", "OpenCode", &[".config/opencode/skills"]),
        app("hermes", "Hermes", &[".hermes/skills"]),
    ]
}

/// The built-in apps, given the saved custom ones. Someone may have added Cursor's folder as a custom app
/// before it was built in. It stays theirs, because a folder can't belong to two apps.
fn known_apps(home: &Path, custom: Option<&Value>) -> Vec<App> {
    let mut apps = built_in(home);
    let claimed = |folder: &Path| custom.and_then(Value::as_array).into_iter().flatten()
        .filter_map(|item| expand(home, item.get("path")?.as_str()?)).any(|path| path == folder);
    if let Some(cursor) = apps.iter_mut().find(|app| app.id == "cursor" && claimed(&app.primary)) {
        cursor.primary = cursor.discovery_roots.remove(0).path;
        cursor.paths = vec![cursor.primary.clone()];
        cursor.also_reads = None;
    }
    apps
}

fn custom_apps(home: &Path, known: &[App], value: &Value) -> Result<Vec<App>> {
    let mut ids: HashSet<String> = known.iter().map(|app| app.id.clone()).collect();
    ids.extend(["constructor", "prototype", "unlinked"].map(String::from));
    let mut folders: HashSet<PathBuf> = known.iter().flat_map(|app| app.paths.clone()).collect();
    value.as_array().ok_or("Custom apps must be an array.")?.iter().map(|item| {
        let field = |name: &str| item.get(name).and_then(Value::as_str).unwrap_or_default().trim();
        let (id, label) = (field("id").to_lowercase(), field("label"));
        let valid = id.starts_with(|c: char| c.is_ascii_lowercase()) && id.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-');
        if !valid {
            let shown = if id.is_empty() { "(empty)" } else { &id };
            return Err(format!("App id '{shown}' must start with a letter and contain only lowercase letters, numbers, and hyphens."));
        }
        if !ids.insert(id.clone()) { return Err(format!("App id '{id}' is already in use.")) }
        if label.is_empty() { return Err(format!("Custom app '{id}' needs a display name.")) }
        let path = expand(home, field("path")).ok_or_else(|| format!("Custom app '{label}' needs a skill directory."))?;
        if !folders.insert(path.clone()) { return Err(format!("Skill directory '{}' is already assigned to another app.", path.display())) }
        Ok(App { id, label: label.into(), primary: path.clone(), paths: vec![path], source: "custom", discovery_roots: vec![], also_reads: None })
    }).collect()
}

impl Config {
    pub fn load() -> Result<Self> {
        let home = std::env::home_dir().ok_or("Your home folder couldn't be found.")?;
        let file = settings_file(&home);
        Ok(Self::read(home, file, std::env::var("SKM_HUB").ok().as_deref()))
    }

    pub fn read(home: PathBuf, settings_file: PathBuf, env_hub: Option<&str>) -> Self {
        let settings: Map<String, Value> = std::fs::read(&settings_file).ok()
            .and_then(|data| serde_json::from_slice(&data).ok()).unwrap_or_default();
        let from_env = env_hub.and_then(|value| expand(&home, value));
        let stored = settings.get("hubPath").and_then(Value::as_str).and_then(|value| expand(&home, value));
        let (hub, hub_source) = match (from_env, stored) {
            (Some(path), _) => (path, "env"),
            (None, Some(path)) => (path, "custom"),
            (None, None) => (home.join(".allskills"), "default"),
        };
        let mut apps = known_apps(&home, settings.get("customApps"));
        // One invalid entry sets the whole list aside, as earlier versions did.
        let custom = settings.get("customApps").and_then(|value| custom_apps(&home, &apps, value).ok()).unwrap_or_default();
        apps.extend(custom);
        Self { home, hub, hub_source, apps, settings, settings_file }
    }

    /// Saves changed settings and keeps the rest of the file, including settings this version doesn't know.
    pub fn store(&mut self, changes: Map<String, Value>) -> Result<()> {
        let mut settings = match std::fs::read(&self.settings_file) {
            Ok(data) => serde_json::from_slice(&data).map_err(|error| format!("Your settings file is damaged, so nothing was saved. {}: {error}", self.settings_file.display()))?,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Map::new(),
            Err(error) => return Err(at(&self.settings_file)(error)),
        };
        settings.extend(changes);
        let data = serde_json::to_vec_pretty(&settings).map_err(|error| error.to_string())?;
        if let Some(folder) = self.settings_file.parent() { std::fs::create_dir_all(folder).map_err(at(folder))? }
        super::manifest::write_atomic(&self.settings_file, &data)?;
        let env_hub = (self.hub_source == "env").then(|| text(&self.hub));
        *self = Self::read(self.home.clone(), self.settings_file.clone(), env_hub.as_deref());
        Ok(())
    }

    pub fn default_hub(&self) -> PathBuf { self.home.join(".allskills") }

    /// The shared folder several apps read directly, which other installers also use.
    pub fn legacy_hub(&self) -> PathBuf { normalize(&self.home.join(".agents/skills")) }

    pub fn expand(&self, value: &str) -> Option<PathBuf> { expand(&self.home, value) }

    pub fn custom(&self) -> Vec<&App> { self.apps.iter().filter(|app| app.source == "custom").collect() }

    pub fn check_custom(&self, value: &Value) -> Result<Vec<App>> { custom_apps(&self.home, &known_apps(&self.home, self.settings.get("customApps")), value) }

    /// Where a saved link lives now. Refuses one outside the app's own folders.
    pub fn saved_links(&self, app: &str, saved: &str, cache: &mut super::paths::Cache) -> Result<Vec<PathBuf>> {
        let saved = Path::new(saved);
        let extra = self.app(app).and_then(|app| app.also_reads.as_deref()).map(resolve);
        if extra.is_some() && extra == saved.parent().map(resolve) {
            validate_name(&super::paths::base_name(saved), "Link name")?;
            return Ok(vec![saved.to_path_buf()]);
        }
        let links = self.link_paths(app, &super::paths::base_name(saved), cache)?;
        if self.owns(app, saved) { Ok(links) } else { Err(format!("The saved link for '{app}' is outside its configured skill directories.")) }
    }

    /// Whether a saved link sits in one of the folders where the app's links are made.
    pub fn owns(&self, app: &str, saved: &Path) -> bool {
        self.app(app).is_some_and(|app| app.paths.iter().any(|folder| Some(resolve(folder)) == saved.parent().map(resolve)))
    }

    pub fn app(&self, id: &str) -> Option<&App> { self.apps.iter().find(|app| app.id == id) }

    /// Apps that aren't hidden in Settings.
    pub fn visible(&self) -> Vec<&App> {
        let hidden: Vec<&str> = self.settings.get("hiddenAppIds").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_str).collect();
        self.apps.iter().filter(|app| !hidden.contains(&app.id.as_str())).collect()
    }

    pub fn folders(&self) -> Vec<PathBuf> {
        let mut folders = vec![self.hub.clone()];
        for app in &self.apps {
            folders.extend(app.paths.iter().cloned());
            folders.extend(app.discovery_roots.iter().map(|root| root.path.clone()));
        }
        folders
    }

    /// Where a skill's link can live for an app, without folders that are aliases of each other.
    pub fn link_paths(&self, app: &str, name: &str, cache: &mut super::paths::Cache) -> Result<Vec<PathBuf>> {
        validate_name(name, "Link name")?;
        let app = self.app(app).ok_or_else(|| format!("Unknown app '{app}'. Check Settings before retrying."))?;
        let mut seen = HashSet::new();
        let mut result = vec![];
        for folder in &app.paths {
            let link = folder.join(name);
            if seen.insert(super::paths::link_location(&link, cache)?) { result.push(link) }
        }
        Ok(result)
    }

    fn flag(&self, name: &str, default: bool) -> bool { self.settings.get(name).and_then(Value::as_bool).unwrap_or(default) }

    fn choice(&self, name: &str, options: [&'static str; 2]) -> &'static str {
        let value = self.settings.get(name).and_then(Value::as_str);
        options.into_iter().find(|option| value == Some(option)).unwrap_or(options[0])
    }

    pub fn show_menu_bar(&self) -> bool { self.flag("showMenuBar", true) }

    pub fn light_icon(&self) -> bool { self.choice("appIconTheme", ["dark", "light"]) == "light" }

    pub fn trash_retention(&self) -> u64 { self.settings.get("trashRetentionDays").and_then(Value::as_u64).filter(|days| [30, 90].contains(days)).unwrap_or(0) }

    pub fn settings(&self) -> Value {
        let mut seen_hidden = HashSet::new();
        let hidden: Vec<&str> = self.settings.get("hiddenAppIds").and_then(Value::as_array).into_iter().flatten()
            .filter_map(Value::as_str).filter(|id| self.app(id).is_some() && seen_hidden.insert(*id)).collect();
        let custom: Vec<Value> = self.custom().iter()
            .map(|app| json!({ "id": app.id, "label": app.label, "path": app.primary })).collect();
        json!({
            "theme": self.choice("theme", ["dark", "light"]),
            "appIconTheme": self.choice("appIconTheme", ["dark", "light"]),
            "defaultViewMode": self.choice("defaultViewMode", ["grid", "kanban"]),
            "autoRefresh": self.flag("autoRefresh", true),
            "confirmDestructiveActions": self.flag("confirmDestructiveActions", true),
            "showMenuBar": self.show_menu_bar(),
            "launchAtLogin": false,
            "trashRetentionDays": self.trash_retention(),
            "hubPath": self.hub,
            "hubPathSource": self.hub_source,
            "hiddenAppIds": hidden,
            "customApps": custom,
            "appCatalog": self.apps,
        })
    }

    pub fn hub_setup(&self) -> Value {
        let default_hub = self.default_hub();
        let (exists, count) = match std::fs::read(self.hub.join("manifest.json")) {
            Ok(data) => (true, serde_json::from_slice::<Value>(&data).ok().and_then(|value| value["skills"].as_object().map(Map::len)).unwrap_or(0)),
            Err(error) => (error.kind() != std::io::ErrorKind::NotFound, 0),
        };
        let legacy = self.legacy_hub().exists();
        let handled = self.flag("hubSetupPromptHandled", false);
        let editable = self.hub_source != "env";
        let can_create = editable && (!exists || count == 0);
        let can_migrate = editable && self.hub == default_hub && legacy;
        json!({
            "shouldPrompt": !handled && (can_create || can_migrate),
            "hubExists": exists,
            "hubHasSkills": count > 0,
            "skillCount": count,
            "legacyHubExists": legacy,
            "canCreate": can_create,
            "canMigrateLegacy": can_migrate,
            "promptHandled": handled,
            "hubPath": text(&self.hub),
            "defaultHubPath": text(&default_hub),
            "hubPathSource": self.hub_source,
        })
    }
}
