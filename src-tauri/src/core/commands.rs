//! Requests from the window, by the channel names and reply shapes the Electron app used.
use super::config::Config;
use super::{content, duplicates, github, library, operations, scan, settings, trash, Result};
use serde::de::DeserializeOwned;
use serde::Serialize;
use serde_json::{json, Value};
use std::path::Path;
use std::sync::{RwLock, RwLockReadGuard, RwLockWriteGuard};

/// Changes run one at a time, and nothing reads the library halfway through one.
static LIBRARY: RwLock<()> = RwLock::new(());

pub fn reading() -> RwLockReadGuard<'static, ()> { LIBRARY.read().unwrap_or_else(|error| error.into_inner()) }
pub fn changing() -> RwLockWriteGuard<'static, ()> { LIBRARY.write().unwrap_or_else(|error| error.into_inner()) }

fn value(data: impl Serialize) -> Result<Value> { serde_json::to_value(data).map_err(|error| error.to_string()) }

struct Args<'a>(&'a [Value]);

impl Args<'_> {
    fn text(&self, index: usize) -> Result<&str> { self.maybe(index).ok_or_else(|| "This request is missing some text.".into()) }
    fn maybe(&self, index: usize) -> Option<&str> { self.0.get(index).and_then(Value::as_str) }
    fn flag(&self, index: usize) -> bool { self.0.get(index) == Some(&Value::Bool(true)) }
    fn read<T: DeserializeOwned>(&self, index: usize, problem: &str) -> Result<T> {
        self.0.get(index).and_then(|value| serde_json::from_value(value.clone()).ok()).ok_or_else(|| problem.into())
    }
}

fn read(config: &Config, channel: &str, args: &Args) -> Option<Result<Value>> {
    let text = |index| args.text(index);
    let run = || Ok(match channel {
        "skills:list" => value(scan::library(config)?)?,
        "skills:appStatus" => library::app_status(config)?,
        "settings:get" => config.settings(),
        "settings:getHubSetupStatus" => config.hub_setup(),
        "library:state" => value(library::state(config)?)?,
        "library:listTrash" => value(trash::list(config)?)?,
        "library:files" => content::skill_files(config, text(0)?)?,
        "library:readFile" => value(content::skill_file(config, text(0)?, text(1)?)?)?,
        "library:planProfile" => value(library::plan_profile(config, text(0)?)?)?,
        "library:findDuplicates" => value(duplicates::find(config)?)?,
        "library:compareCopies" => value(duplicates::compare_copies(config, text(0)?, text(1)?, text(2)?)?)?,
        "library:githubRead" => value(github::read_staged(text(0)?, text(1)?, text(2)?)?)?,
        "library:knownSources" => value(github::known_sources(config)?)?,
        _ => return Ok(None),
    }.into());
    run().transpose()
}

/// GitHub requests can take a while, so changes elsewhere aren't held up. Nothing here touches installed skills.
fn download(config: &Config, channel: &str, args: &Args) -> Option<Result<Value>> {
    let text = |index| args.text(index);
    let run = || Ok(match channel {
        "library:githubList" => value(github::list(config, &github::fetch, text(0)?)?)?,
        "library:githubStage" => value(github::stage_skills(config, &github::fetch, text(0)?, text(1)?, &args.read::<Vec<String>>(2, "Choose at least one skill.")?)?)?,
        "library:checkUpdates" => value(github::check_updates(config, &github::fetch)?)?,
        "library:stageUpdate" => value(github::stage_update(config, &github::fetch, text(0)?)?)?,
        _ => return Ok(None),
    }.into());
    run().transpose()
}

fn change(config: &mut Config, channel: &str, args: &Args) -> Result<Value> {
    let text = |index| args.text(index);
    let names = |index| args.read::<Vec<String>>(index, "Choose skills and tags.");
    let done = |()| Value::Null;
    match channel {
        "skills:link" => operations::link_skill(config, text(0)?, text(1)?, args.maybe(2)).map(done),
        "skills:unlink" => operations::unlink_skill(config, text(0)?, text(1)?).map(done),
        "skills:deactivate" => operations::pause_skill(config, text(0)?, text(1)?).map(done),
        "skills:activate" => operations::resume_skill(config, text(0)?, text(1)?).map(done),
        "skills:rename" => operations::rename_skill(config, text(0)?, text(1)?).map(done),
        "skills:import" => operations::import_skill(config, text(0)?).map(|name| json!({ "name": name })),
        "skills:importAll" => operations::import_all(config, args.maybe(0).filter(|app| !app.is_empty()))
            .map(|(imported, failures)| json!({ "count": imported.len(), "imported": imported, "failures": failures })),
        "skills:deactivateApp" => value(operations::set_app_paused(config, text(0)?, true)?),
        "skills:activateApp" => value(operations::set_app_paused(config, text(0)?, false)?),
        "skills:remove" => operations::remove_skill(config, text(0)?).map(|id| json!({ "trashId": id })),
        "skills:sync" => value(scan::check_links(config, args.read(0, "Repair must be true or false.")?)?),
        "settings:update" => {
            settings::update(config, args.0.first().unwrap_or(&Value::Null))?;
            Ok(config.settings())
        }
        "settings:runHubSetup" => settings::run_setup(config, args.read(0, "Migration must be true or false.")?),
        "settings:dismissHubSetupPrompt" => settings::dismiss_setup(config),
        "library:restoreTrash" => value(trash::restore(config, text(0)?, args.maybe(1))?),
        "library:deleteTrash" => value(trash::delete(config, &args.read::<Vec<String>>(0, "Choose items to delete.")?)?),
        "library:saveMarkdown" => value(library::save_markdown(config, text(0)?, text(1)?, text(2)?)?),
        "library:updateTags" => library::update_tags(config, &names(0)?, &names(1)?, &names(2)?).map(done),
        "library:saveProfile" => value(library::save_profile(config, args.read(0, "Give the profile a name and at least one app.")?)?),
        "library:deleteProfile" => library::delete_profile(config, text(0)?).map(done),
        "library:applyProfile" => value(library::apply_profile(config, text(0)?)?),
        "library:pauseEverything" => value(library::pause_everything(config)?),
        "library:switchBack" => value(library::switch_back(config)?),
        "library:mergeDuplicates" => duplicates::merge(config, text(0)?, Path::new(text(1)?), args.flag(2)).map(|linked| json!({ "linked": linked })),
        "library:mergeIdentical" => value(duplicates::merge_identical(config, &args.read::<Vec<String>>(0, "Choose skills to combine.")?)),
        "library:githubDiscard" => github::discard(text(0)?).map(done),
        "library:githubInstall" => value(github::install(config, text(0)?, &args.read::<Vec<String>>(1, "Choose apps.").unwrap_or_default())?),
        "library:connectKnownSources" => value(github::connect_known_sources(config)?),
        "library:finishUpdate" => github::finish_update(config, text(0)?, text(1)?).map(|kept| json!({ "kept": kept })),
        _ => Err(format!("Unknown request '{channel}'.")),
    }
}

/// These `skills:` replies put their fields beside `ok`. Everything else puts them under `data`.
fn is_flat(channel: &str) -> bool { channel.starts_with("skills:") && !["skills:list", "skills:appStatus"].contains(&channel) }

pub fn reply(channel: &str, result: Result<Value>) -> Value {
    match result {
        Err(error) => json!({ "ok": false, "error": error }),
        Ok(Value::Object(mut fields)) if is_flat(channel) => { fields.insert("ok".into(), true.into()); fields.into() }
        Ok(_) if is_flat(channel) => json!({ "ok": true }),
        Ok(data) => json!({ "ok": true, "data": data }),
    }
}

pub fn run(channel: &str, args: &[Value]) -> Result<Value> {
    let args = Args(args);
    if let Some(result) = download(&Config::load()?, channel, &args) { return result }
    {
        let _guard = reading();
        let config = Config::load()?;
        if channel == "skills:sync" && !args.flag(0) { return value(scan::check_links(&config, args.read(0, "Repair must be true or false.")?)?) }
        if let Some(result) = read(&config, channel, &args) { return result }
    }
    let _guard = changing();
    change(&mut Config::load()?, channel, &args)
}
