use objc2::{AnyThread, MainThreadMarker};
use objc2_app_kit::{NSApplication, NSImage, NSModalResponseOK, NSOpenPanel};
use objc2_foundation::{NSData, NSString, NSURL};
use std::path::{Path, PathBuf};

pub fn set_dock_icon(png: &[u8]) {
    let Some(main) = MainThreadMarker::new() else { return };
    let image = NSImage::initWithData(NSImage::alloc(), &NSData::with_bytes(png));
    if image.is_some() { unsafe { NSApplication::sharedApplication(main).setApplicationIconImage(image.as_deref()) } }
}

/// The system's file dialog, which on macOS can offer files and folders together.
pub fn choose_file_or_folder(start: &Path) -> Option<PathBuf> {
    let panel = NSOpenPanel::openPanel(MainThreadMarker::new()?);
    panel.setCanChooseFiles(true);
    panel.setCanChooseDirectories(true);
    panel.setAllowsMultipleSelection(false);
    panel.setDirectoryURL(Some(&NSURL::fileURLWithPath(&NSString::from_str(&start.to_string_lossy()))));
    if panel.runModal() != NSModalResponseOK { return None }
    panel.URLs().firstObject()?.path().map(|path| PathBuf::from(path.to_string()))
}
