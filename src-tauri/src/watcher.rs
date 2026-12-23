use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{channel, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

const SETTLE: Duration = Duration::from_millis(500);
const MAX_SETTLE: Duration = Duration::from_secs(5);
const RETRY: Duration = Duration::from_secs(60);

fn is_ignored(path: &Path, folders: &HashSet<PathBuf>) -> bool {
    let inside = folders.iter().find_map(|folder| path.strip_prefix(folder).ok()).unwrap_or(path);
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    (name.starts_with("manifest.json.") && name.ends_with(".tmp"))
        || inside.components().any(|part| ["node_modules", ".git", ".trash", ".staging", ".DS_Store"].iter().any(|ignored| part.as_os_str() == *ignored))
}

/// Matches the watches to the folders that exist now. Returns whether any were added, and whether some are missing.
fn sync(watcher: &mut RecommendedWatcher, watched: &Mutex<HashSet<PathBuf>>, wanted: &[PathBuf]) -> (bool, bool) {
    let found: HashSet<PathBuf> = wanted.iter().filter_map(|folder| dunce::canonicalize(folder).ok()).collect();
    let mut missing = wanted.iter().any(|folder| !folder.exists());
    // A parent's watch already covers the folders inside it.
    let targets: HashSet<PathBuf> = found.iter().filter(|folder| !found.iter().any(|other| *other != **folder && folder.starts_with(other))).cloned().collect();
    let current = watched.lock().unwrap().clone();
    let mut active: HashSet<PathBuf> = current.intersection(&targets).cloned().collect();
    for folder in current.difference(&targets) { let _ = watcher.unwatch(folder); }
    let mut added = false;
    for folder in targets.difference(&current) {
        match watcher.watch(folder, RecursiveMode::Recursive) {
            Ok(()) => { active.insert(folder.clone()); added = true }
            Err(error) => { eprintln!("Unable to watch a skill folder: {error}"); missing = true }
        }
    }
    *watched.lock().unwrap() = active;
    (added, missing)
}

/// Reports changes anywhere inside the folders, once each burst settles. Send on the returned channel after the folders change.
pub fn watch(folders: impl Fn() -> Vec<PathBuf> + Send + 'static, changed: impl Fn() + Send + 'static) -> Sender<()> {
    let (send, receive) = channel();
    let check = send.clone();
    std::thread::spawn(move || {
        let watched = Arc::new(Mutex::new(HashSet::new()));
        let known = watched.clone();
        let watcher = notify::recommended_watcher(move |event: notify::Result<notify::Event>| {
            let relevant = event.map_or(true, |event| {
                let folders = known.lock().unwrap();
                !event.kind.is_access() && (event.paths.is_empty() || event.paths.iter().any(|path| !is_ignored(path, &folders)))
            });
            if relevant { let _ = send.send(()); }
        });
        let mut watcher = match watcher {
            Ok(watcher) => watcher,
            Err(error) => { eprintln!("Unable to watch skill folders: {error}"); return }
        };
        let (_, mut missing) = sync(&mut watcher, &watched, &folders());
        loop {
            // Folders that don't exist yet can't be watched, so look for them occasionally.
            let event = if missing { receive.recv_timeout(RETRY) } else { receive.recv().map_err(|_| RecvTimeoutError::Disconnected) };
            if event == Err(RecvTimeoutError::Disconnected) { return }
            if event.is_ok() {
                // cap how long we wait for a burst so continuous writes dont starve refreshes forever
                let deadline = Instant::now() + MAX_SETTLE;
                while let Some(remaining) = deadline.checked_duration_since(Instant::now()) {
                    if receive.recv_timeout(SETTLE.min(remaining)).is_err() { break }
                }
            }
            let (added, still_missing) = sync(&mut watcher, &watched, &folders());
            missing = still_missing;
            if event.is_ok() || added { changed() }
        }
    });
    check
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc::Receiver;

    fn folder(name: &str) -> PathBuf {
        let path = std::env::temp_dir().join(format!("allskills-watch-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&path).unwrap();
        path
    }

    fn start(path: PathBuf) -> Receiver<()> {
        let (send, receive) = channel();
        watch(move || vec![path.clone()], move || { let _ = send.send(()); });
        std::thread::sleep(Duration::from_millis(700));
        while receive.try_recv().is_ok() {}
        receive
    }

    #[test]
    fn reports_a_burst_once() {
        let path = folder("burst");
        let changes = start(path.clone());
        std::fs::create_dir_all(path.join("skill")).unwrap();
        for index in 0..20 { std::fs::write(path.join("skill/SKILL.md"), index.to_string()).unwrap() }
        changes.recv_timeout(Duration::from_secs(5)).unwrap();
        assert!(changes.recv_timeout(Duration::from_millis(1200)).is_err());
        std::fs::remove_dir_all(path).unwrap();
    }

    #[test]
    fn ignores_git_and_dependencies() {
        let path = folder("ignored");
        for name in [".git", "node_modules"] { std::fs::create_dir_all(path.join(name)).unwrap() }
        let changes = start(path.clone());
        for name in [".git/index", "node_modules/a.js", ".DS_Store", "manifest.json.1.tmp"] { std::fs::write(path.join(name), "x").unwrap() }
        assert!(changes.recv_timeout(Duration::from_millis(1500)).is_err());
        std::fs::remove_dir_all(path).unwrap();
    }
}
