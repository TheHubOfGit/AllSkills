use super::paths::{is_link, occupied, points_to, read_link};
use super::{at, Result};
use std::fs;
use std::io::{Error, ErrorKind};
use std::path::Path;

type Undo = Box<dyn FnOnce() -> Result<()> + Send>;

/// A journal of file changes. If any step or the manifest save fails, earlier steps are
/// put back in reverse order. Nothing unrelated is ever overwritten.
#[derive(Default)]
pub struct Transaction { undo: Vec<Undo> }

fn taken(path: &Path) -> String { format!("'{}' already exists. Nothing was replaced.", path.display()) }

#[cfg(unix)]
fn make_link(target: &Path, link: &Path, _directory: bool) -> std::io::Result<()> { std::os::unix::fs::symlink(target, link) }

/// Junctions need no administrator rights, unlike symbolic links to folders.
#[cfg(windows)]
fn make_link(target: &Path, link: &Path, directory: bool) -> std::io::Result<()> {
    if directory { junction::create(target, link) } else { std::os::windows::fs::symlink_file(target, link) }
}

/// Whether the link itself is a folder link, which Windows removes differently.
#[cfg(windows)]
fn is_folder_link(link: &Path) -> bool {
    use std::os::windows::fs::FileTypeExt;
    link.symlink_metadata().is_ok_and(|item| item.file_type().is_symlink_dir())
}
#[cfg(not(windows))]
fn is_folder_link(_link: &Path) -> bool { false }

fn delete_link(link: &Path) -> std::io::Result<()> { if is_folder_link(link) { fs::remove_dir(link) } else { fs::remove_file(link) } }

pub fn remove_all(path: &Path) -> Result<()> {
    let result = match path.symlink_metadata() {
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(()),
        Err(error) => Err(error),
        Ok(item) if item.is_dir() => fs::remove_dir_all(path),
        Ok(item) if item.file_type().is_symlink() => delete_link(path),
        Ok(_) => fs::remove_file(path),
    };
    result.map_err(at(path))
}

/// Copies a file or folder with its permissions and dates. Links are copied as links.
pub fn copy_all(source: &Path, destination: &Path) -> std::io::Result<()> {
    let item = source.symlink_metadata()?;
    if item.file_type().is_symlink() { return make_link(&read_link(source)?, destination, is_folder_link(source)) }
    if item.is_dir() {
        fs::create_dir(destination)?;
        for child in fs::read_dir(source)? {
            let child = child?;
            copy_all(&child.path(), &destination.join(child.file_name()))?;
        }
        return fs::set_permissions(destination, item.permissions());
    }
    if !item.is_file() { return Err(Error::other(format!("{} isn't a regular file", source.display()))) }
    fs::copy(source, destination)?;
    // Dates are only informative, and a read-only copy can't be opened to set them.
    if let (Ok(time), Ok(file)) = (item.modified(), fs::File::options().write(true).open(destination)) { let _ = file.set_modified(time); }
    Ok(())
}

fn move_item(source: &Path, destination: &Path) -> Result<()> {
    if occupied(destination) { return Err(taken(destination)) }
    if let Some(parent) = destination.parent() { fs::create_dir_all(parent).map_err(at(parent))? }
    match fs::rename(source, destination) {
        Err(error) if error.kind() == ErrorKind::CrossesDevices => {}
        result => return result.map_err(at(source)),
    }
    if let Err(error) = copy_all(source, destination) {
        let _ = remove_all(destination);
        return Err(at(source)(error));
    }
    remove_all(source).map_err(|error| format!("A complete copy is at {}, but the original couldn't be removed. {error}", destination.display()))
}

impl Transaction {
    /// Does the work, putting every step back if it fails.
    pub fn run<T>(work: impl FnOnce(&mut Self) -> Result<T>) -> Result<T> { Self::start(work).map(|(value, _)| value) }

    /// Like `run`, but the steps can still be undone afterwards.
    pub fn start<T>(work: impl FnOnce(&mut Self) -> Result<T>) -> Result<(T, Self)> {
        let mut transaction = Self::default();
        match work(&mut transaction) {
            Ok(value) => Ok((value, transaction)),
            Err(error) => Err(transaction.roll_back(error)),
        }
    }

    /// Adds another transaction's steps, so both are undone together.
    pub fn absorb(&mut self, other: Self) { self.undo.extend(other.undo) }

    /// Undoes everything and returns the message to show.
    pub fn roll_back(self, error: String) -> String {
        let failures: Vec<String> = self.undo.into_iter().rev().filter_map(|undo| undo().err()).collect();
        if failures.is_empty() { error } else { format!("{error} Some changes could not be restored: {}", failures.join("; ")) }
    }

    /// Registers cleanup for work done outside the journal's own steps.
    pub fn on_rollback(&mut self, undo: impl FnOnce() -> Result<()> + Send + 'static) { self.undo.push(Box::new(undo)) }

    pub fn move_item(&mut self, source: &Path, destination: &Path) -> Result<()> {
        move_item(source, destination)?;
        let (source, destination) = (source.to_path_buf(), destination.to_path_buf());
        self.on_rollback(move || move_item(&destination, &source));
        Ok(())
    }

    fn take_link(&mut self, link: &Path) -> Result<()> {
        let (previous, directory) = (read_link(link).map_err(at(link))?, is_folder_link(link));
        delete_link(link).map_err(at(link))?;
        let link = link.to_path_buf();
        self.on_rollback(move || make_link(&previous, &link, directory).map_err(at(&link)));
        Ok(())
    }

    pub fn remove_link(&mut self, link: &Path, target: &Path) -> Result<()> {
        if !occupied(link) { return Ok(()) }
        if !points_to(link, target) { return Err(format!("'{}' is no longer this skill's managed link. Move it aside before retrying.", link.display())) }
        self.take_link(link)
    }

    /// Repairing may replace a link that points elsewhere, but never a real file or folder.
    pub fn link(&mut self, target: &Path, link: &Path, repair: bool) -> Result<()> {
        if points_to(link, target) { return Ok(()) }
        if occupied(link) {
            if !repair || !is_link(link) { return Err(taken(link)) }
            self.take_link(link)?;
        }
        if let Some(parent) = link.parent() { fs::create_dir_all(parent).map_err(at(parent))? }
        make_link(target, link, target.is_dir()).map_err(at(link))?;
        let link = link.to_path_buf();
        self.on_rollback(move || delete_link(&link).map_err(at(&link)));
        Ok(())
    }
}
