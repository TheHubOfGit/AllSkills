//! The skill library. Every change runs in a `transaction::Transaction`, so a failure puts files back.
pub mod cli;
pub mod commands;
pub mod config;
pub mod content;
pub mod duplicates;
pub mod github;
pub mod installer_lock;
pub mod library;
pub mod manifest;
pub mod metadata;
pub mod operations;
pub mod paths;
pub mod scan;
pub mod settings;
pub mod transaction;
pub mod trash;

use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

pub type Result<T> = std::result::Result<T, String>;

/// Something that couldn't be done in a batch, while the rest went ahead.
#[derive(Debug, PartialEq, serde::Serialize)]
pub struct Failure { pub name: String, pub error: String }

#[derive(Debug, PartialEq, serde::Serialize)]
pub struct Batch { pub count: usize, pub failures: Vec<Failure> }

/// Names the file an operating system error is about.
pub fn at(path: &Path) -> impl Fn(std::io::Error) -> String + '_ { move |error| format!("{}: {error}", path.display()) }

pub fn new_id() -> String { uuid::Uuid::new_v4().to_string() }

pub fn millis(time: SystemTime) -> u64 { time.duration_since(UNIX_EPOCH).map_or(0, |elapsed| elapsed.as_millis() as u64) }

/// The same text as JavaScript's `toISOString`.
pub fn iso(millis: u64) -> String {
    let (days, rest) = ((millis / 86_400_000) as i64, millis % 86_400_000);
    // Counting years from March puts the leap day last.
    let shifted = days + 719_468;
    let era = shifted / 146_097;
    let day_of_era = shifted % 146_097;
    let year_of_era = (day_of_era - day_of_era / 1460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let part = (5 * day_of_year + 2) / 153;
    let (day, month) = (day_of_year - (153 * part + 2) / 5 + 1, if part < 10 { part + 3 } else { part - 9 });
    let year = year_of_era + era * 400 + i64::from(month <= 2);
    format!("{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}.{:03}Z", rest / 3_600_000, rest / 60_000 % 60, rest / 1000 % 60, rest % 1000)
}

#[cfg(test)]
mod tests {
    #[test]
    fn dates_match_javascript() {
        assert_eq!(super::iso(0), "1970-01-01T00:00:00.000Z");
        assert_eq!(super::iso(1_709_210_096_789), "2024-02-29T12:34:56.789Z");
        assert_eq!(super::iso(1_798_761_599_999), "2026-12-31T23:59:59.999Z");
    }
}
