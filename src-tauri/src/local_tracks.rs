use crate::storage::{
    atomic_write, file_extension, folder_bytes, image_extension_for_mime, is_supported_audio,
    mime_for_extension, now_ms, remove_dir, remove_file, sha1_hex_file,
};
use lofty::prelude::*;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

const ID_PATTERN_LEN: usize = 20;
const LIBRARY_FOLDERS: &[&str] = &["audio", "covers"];

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalTrackRecord {
    pub id: String,
    pub title: String,
    pub artist: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub album: Option<String>,
    pub duration_ms: u64,
    pub file_name: String,
    pub audio_file: String,
    pub mime_type: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cover_file: Option<String>,
    pub byte_size: u64,
    pub added_at: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalImportResult {
    pub added: Vec<LocalTrackRecord>,
    pub duplicates: u32,
    pub failed: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalLibraryUsage {
    pub count: usize,
    pub bytes: u64,
}

pub struct LocalLibrary {
    root: PathBuf,
    records: Mutex<Option<Vec<LocalTrackRecord>>>,
}

struct TrackTags {
    title: String,
    artist: String,
    album: Option<String>,
    duration_ms: u64,
    mime_type: String,
    cover: Option<(Vec<u8>, String)>,
}

fn valid_id(id: &str) -> bool {
    id.len() == ID_PATTERN_LEN && id.chars().all(|c| c.is_ascii_hexdigit())
}

fn names_from_file_name(path: &Path) -> (String, String) {
    let base = path
        .file_stem()
        .and_then(|name| name.to_str())
        .unwrap_or_default()
        .trim()
        .to_string();
    let mut cleaned = base.clone();
    let bytes = base.as_bytes();
    let digits = bytes.iter().take_while(|c| c.is_ascii_digit()).count();
    if (1..=3).contains(&digits) {
        let rest = base[digits..].trim_start();
        let separator = |c: char| c == ' ' || c == '.' || c == '-' || c == '_';
        if rest.chars().next().map(separator).unwrap_or(false) {
            let trimmed = rest.trim_start_matches(separator).trim();
            if !trimmed.is_empty() {
                cleaned = trimmed.to_string();
            }
        }
    }
    if let Some(index) = cleaned.find(" - ") {
        if index > 0 {
            let artist = cleaned[..index].trim().to_string();
            let title = cleaned[index + 3..].trim().to_string();
            if !title.is_empty() {
                return (title, artist);
            }
        }
    }
    (cleaned, String::new())
}

fn read_tags(path: &Path) -> TrackTags {
    let (fallback_title, fallback_artist) = names_from_file_name(path);
    let mime_type = mime_for_extension(&file_extension(path));
    let Ok(tagged) = lofty::read_from_path(path) else {
        return TrackTags {
            title: fallback_title,
            artist: fallback_artist,
            album: None,
            duration_ms: 0,
            mime_type,
            cover: None,
        };
    };
    let tag = tagged.primary_tag().or_else(|| tagged.first_tag());
    let title = tag
        .and_then(|tag| tag.title())
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .unwrap_or(fallback_title);
    let artist = tag
        .and_then(|tag| tag.artist())
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .unwrap_or(fallback_artist);
    let album = tag
        .and_then(|tag| tag.album())
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty());
    let duration_ms = tagged.properties().duration().as_millis() as u64;
    let cover = tag
        .and_then(|tag| tag.pictures().first())
        .and_then(|picture| {
            let extension = picture
                .mime_type()
                .and_then(|mime| image_extension_for_mime(mime.as_str()))
                .map(|extension| extension.to_string())
                .or_else(|| {
                    picture
                        .mime_type()
                        .and_then(|mime| mime.ext())
                        .map(|extension| extension.to_string())
                })?;
            Some((picture.data().to_vec(), extension))
        });
    TrackTags {
        title,
        artist,
        album,
        duration_ms,
        mime_type,
        cover,
    }
}

impl LocalLibrary {
    pub fn new(root: PathBuf) -> Self {
        Self {
            root,
            records: Mutex::new(None),
        }
    }

    fn file_path(&self, parts: &[&str]) -> PathBuf {
        let mut path = self.root.clone();
        for part in parts {
            path.push(part);
        }
        path
    }

    fn index_path(&self) -> PathBuf {
        self.root.join("library.json")
    }

    fn load(&self) -> Vec<LocalTrackRecord> {
        let mut guard = self.records.lock().unwrap();
        if let Some(records) = guard.as_ref() {
            return records.clone();
        }
        let parsed = fs::read_to_string(self.index_path())
            .ok()
            .and_then(|raw| serde_json::from_str::<Vec<LocalTrackRecord>>(&raw).ok())
            .unwrap_or_default();
        *guard = Some(parsed.clone());
        parsed
    }

    fn save(&self, records: Vec<LocalTrackRecord>) -> Result<(), String> {
        let json = serde_json::to_vec(&records).map_err(|error| error.to_string())?;
        atomic_write(&self.index_path(), &json).map_err(|error| error.to_string())?;
        *self.records.lock().unwrap() = Some(records);
        Ok(())
    }

    pub fn list(&self) -> Vec<LocalTrackRecord> {
        self.load()
    }

    pub fn import_files(&self, paths: Vec<String>) -> Result<LocalImportResult, String> {
        let mut records = self.load();
        let mut known: std::collections::HashSet<String> =
            records.iter().map(|record| record.id.clone()).collect();
        let mut result = LocalImportResult {
            added: Vec::new(),
            duplicates: 0,
            failed: Vec::new(),
        };
        fs::create_dir_all(self.file_path(&["audio"])).map_err(|error| error.to_string())?;
        fs::create_dir_all(self.file_path(&["covers"])).map_err(|error| error.to_string())?;
        for source in paths {
            let source_path = PathBuf::from(&source);
            match self.import_file(&source_path, &known) {
                Ok(Some(record)) => {
                    known.insert(record.id.clone());
                    result.added.push(record.clone());
                    records.push(record);
                }
                Ok(None) => result.duplicates += 1,
                Err(_) => result.failed.push(
                    source_path
                        .file_name()
                        .and_then(|name| name.to_str())
                        .unwrap_or(&source)
                        .to_string(),
                ),
            }
        }
        if !result.added.is_empty() {
            self.save(records)?;
        }
        Ok(result)
    }

    fn import_file(
        &self,
        source: &Path,
        known: &std::collections::HashSet<String>,
    ) -> Result<Option<LocalTrackRecord>, String> {
        let real = fs::canonicalize(source).map_err(|error| error.to_string())?;
        let extension = file_extension(&real);
        if !is_supported_audio(&real) || file_extension(source) != extension {
            return Err("unsupported".to_string());
        }
        let stat = fs::metadata(&real).map_err(|error| error.to_string())?;
        if !stat.is_file() {
            return Err("not a file".to_string());
        }
        let id = sha1_hex_file(&real).map_err(|error| error.to_string())?;
        if known.contains(&id) {
            return Ok(None);
        }
        let audio_file = format!("{id}.{extension}");
        fs::copy(&real, self.file_path(&["audio", &audio_file]))
            .map_err(|error| error.to_string())?;
        let tags = read_tags(&real);
        let cover_file = tags
            .cover
            .as_ref()
            .map(|(_, extension)| format!("{id}.{extension}"));
        if let (Some((data, _)), Some(file)) = (tags.cover.as_ref(), cover_file.as_ref()) {
            atomic_write(&self.file_path(&["covers", file]), data)
                .map_err(|error| error.to_string())?;
        }
        Ok(Some(LocalTrackRecord {
            id,
            title: tags.title,
            artist: tags.artist,
            album: tags.album,
            duration_ms: tags.duration_ms,
            file_name: source
                .file_name()
                .and_then(|name| name.to_str())
                .unwrap_or_default()
                .to_string(),
            audio_file,
            mime_type: tags.mime_type,
            cover_file,
            byte_size: stat.len(),
            added_at: now_ms(),
        }))
    }

    pub fn remove(&self, ids: Vec<String>) -> Result<(), String> {
        let removing: std::collections::HashSet<String> = ids.into_iter().collect();
        let records = self.load();
        let gone: Vec<LocalTrackRecord> = records
            .iter()
            .filter(|record| removing.contains(&record.id))
            .cloned()
            .collect();
        if gone.is_empty() {
            return Ok(());
        }
        let kept: Vec<LocalTrackRecord> = records
            .into_iter()
            .filter(|record| !removing.contains(&record.id))
            .collect();
        self.save(kept)?;
        for record in gone {
            remove_file(&self.file_path(&["audio", &record.audio_file]));
            if let Some(cover) = record.cover_file {
                remove_file(&self.file_path(&["covers", &cover]));
            }
        }
        Ok(())
    }

    pub fn remove_all(&self) -> Result<usize, String> {
        let count = self.load().len();
        self.save(Vec::new())?;
        for folder in LIBRARY_FOLDERS {
            remove_dir(&self.file_path(&[folder]));
        }
        Ok(count)
    }

    pub fn usage(&self) -> LocalLibraryUsage {
        let records = self.load();
        let mut bytes = 0;
        for folder in LIBRARY_FOLDERS {
            bytes += folder_bytes(&self.file_path(&[folder]));
        }
        if !records.is_empty() {
            if let Ok(meta) = fs::metadata(self.index_path()) {
                bytes += meta.len();
            }
        }
        LocalLibraryUsage {
            count: records.len(),
            bytes,
        }
    }

    pub fn locate(&self, kind: &str, id: &str) -> Option<(PathBuf, Option<String>)> {
        if !valid_id(id) {
            return None;
        }
        let records = self.load();
        let record = records.iter().find(|record| record.id == id)?;
        let file = match kind {
            "audio" => Some(record.audio_file.clone()),
            "cover" => record.cover_file.clone(),
            _ => None,
        }?;
        let folder = if kind == "audio" { "audio" } else { "covers" };
        Some((
            self.file_path(&[folder, &file]),
            if kind == "audio" {
                Some(record.mime_type.clone())
            } else {
                None
            },
        ))
    }
}
