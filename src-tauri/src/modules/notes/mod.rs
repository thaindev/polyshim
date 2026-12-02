//! Scratch notes: one JSON file in the app's data folder. The frontend owns
//! the format; this only reads and writes the file.

use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use serde::ser::SerializeStruct;
use serde::{Serialize, Serializer};
use tauri::Manager;

const FILE: &str = "notes.json";

#[derive(Debug, thiserror::Error)]
#[error("notes: {0}")]
pub struct NotesError(String);

/// Serialized to the frontend as `{ code, message }`, like other tool errors.
impl Serialize for NotesError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut s = serializer.serialize_struct("NotesError", 2)?;
        s.serialize_field("code", "storage")?;
        s.serialize_field("message", &self.to_string())?;
        s.end()
    }
}

fn path(app: &tauri::AppHandle) -> Result<PathBuf, NotesError> {
    let dir = app.path().app_data_dir().map_err(|e| NotesError(e.to_string()))?;
    Ok(dir.join(FILE))
}

/// The saved notes, or an empty string before the first save.
#[tauri::command]
pub fn notes_load(app: tauri::AppHandle) -> Result<String, NotesError> {
    read(&path(&app)?)
}

#[tauri::command]
pub fn notes_save(app: tauri::AppHandle, data: String) -> Result<(), NotesError> {
    write(&path(&app)?, &data)
}

/// Moves an unreadable notes file out of the way (kept beside it, renamed) so
/// a new one can start; the path it was moved to.
#[tauri::command]
pub fn notes_set_aside(app: tauri::AppHandle) -> Result<String, NotesError> {
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_secs());
    set_aside(&path(&app)?, stamp)
}

fn set_aside(path: &Path, stamp: u64) -> Result<String, NotesError> {
    let to = path.with_file_name(format!("notes-unreadable-{stamp}.json"));
    fs::rename(path, &to).map_err(|e| NotesError(e.to_string()))?;
    Ok(to.display().to_string())
}

fn read(path: &Path) -> Result<String, NotesError> {
    match fs::read_to_string(path) {
        Ok(text) => Ok(text),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(String::new()),
        Err(e) => Err(NotesError(e.to_string())),
    }
}

/// Written to a temporary file first, then renamed over the old one, so a
/// crash mid-write never leaves half a file.
fn write(path: &Path, data: &str) -> Result<(), NotesError> {
    let err = |e: std::io::Error| NotesError(e.to_string());
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(err)?;
    }
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, data).map_err(err)?;
    fs::rename(&tmp, path).map_err(err)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_nothing_before_the_first_save_then_what_was_saved() {
        let dir = std::env::temp_dir().join(format!("polyshim-notes-{}", std::process::id()));
        let file = dir.join("sub").join(FILE);
        assert_eq!(read(&file).unwrap(), "");
        write(&file, r#"{"notes":[]}"#).unwrap();
        write(&file, r#"{"notes":[1]}"#).unwrap();
        assert_eq!(read(&file).unwrap(), r#"{"notes":[1]}"#);
        assert!(!file.with_extension("json.tmp").exists());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn sets_an_unreadable_file_aside() {
        let dir = std::env::temp_dir().join(format!("polyshim-notes-aside-{}", std::process::id()));
        let file = dir.join(FILE);
        write(&file, "{broken").unwrap();
        let moved = set_aside(&file, 42).unwrap();
        assert!(moved.ends_with("notes-unreadable-42.json"));
        assert_eq!(fs::read_to_string(&moved).unwrap(), "{broken");
        assert_eq!(read(&file).unwrap(), "");
        fs::remove_dir_all(&dir).unwrap();
    }
}
