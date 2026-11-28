use crate::storage::{
    atomic_write, audio_extension_for_mime, base_mime, folder_bytes, image_extension_for_mime,
    now_ms, remove_dir, remove_file, sha1_hex,
};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

const KEY_PATTERN_LEN: usize = 20;
const LIBRARY_FOLDERS: &[&str] = &["audio", "covers", "lyrics"];
const MAX_AUDIO_BYTES: usize = 200 * 1024 * 1024;
const MAX_COVER_BYTES: usize = 10 * 1024 * 1024;
const MAX_LYRICS_JSON_LENGTH: usize = 2_000_000;

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedTrackMeta {
    pub track_id: String,
    pub title: String,
    #[serde(default)]
    pub artists: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub album: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub album_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub artist_id: Option<String>,
    #[serde(default)]
    pub duration_ms: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cover_url: Option<String>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub explicit: bool,
}

fn is_false(value: &bool) -> bool {
    !*value
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedTrackRecord {
    #[serde(flatten)]
    pub meta: SavedTrackMeta,
    pub key: String,
    pub audio_file: String,
    pub mime_type: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cover_file: Option<String>,
    pub byte_size: u64,
    pub saved_at: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lyrics: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedCoverWire {
    pub data: String,
    #[serde(default)]
    pub mime_type: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedTrackWire {
    pub meta: SavedTrackMeta,
    pub audio: String,
    pub mime_type: String,
    #[serde(default)]
    pub cover: Option<SavedCoverWire>,
    #[serde(default)]
    pub lyrics_state: Option<String>,
    #[serde(default)]
    pub lyrics: Option<serde_json::Value>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedLibraryUsage {
    pub count: usize,
    pub bytes: u64,
    pub free_bytes: Option<u64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedTracksPartUsage {
    pub count: usize,
    pub bytes: u64,
}

pub struct SavedLibrary {
    root: PathBuf,
    records: Mutex<Option<Vec<SavedTrackRecord>>>,
}

fn valid_key(key: &str) -> bool {
    key.len() == KEY_PATTERN_LEN && key.chars().all(|c| c.is_ascii_hexdigit())
}

fn decode_base64(value: &str, max: usize) -> Option<Vec<u8>> {
    use base64::Engine as _;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(value)
        .ok()?;
    if bytes.is_empty() || bytes.len() > max {
        return None;
    }
    Some(bytes)
}

impl SavedLibrary {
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

    pub fn root(&self) -> &Path {
        &self.root
    }

    fn lyrics_path(&self, key: &str) -> PathBuf {
        self.file_path(&["lyrics", &format!("{key}.json")])
    }

    fn load(&self) -> Vec<SavedTrackRecord> {
        let mut guard = self.records.lock().unwrap();
        if let Some(records) = guard.as_ref() {
            return records.clone();
        }
        let parsed = fs::read_to_string(self.index_path())
            .ok()
            .and_then(|raw| serde_json::from_str::<Vec<SavedTrackRecord>>(&raw).ok())
            .unwrap_or_default();
        *guard = Some(parsed.clone());
        parsed
    }

    fn save(&self, records: Vec<SavedTrackRecord>) -> Result<(), String> {
        let json = serde_json::to_vec(&records).map_err(|error| error.to_string())?;
        atomic_write(&self.index_path(), &json).map_err(|error| error.to_string())?;
        *self.records.lock().unwrap() = Some(records);
        Ok(())
    }

    pub fn list(&self) -> Vec<SavedTrackRecord> {
        self.load()
    }

    pub fn save_track(&self, input: SavedTrackWire) -> Result<Option<SavedTrackRecord>, String> {
        let extension = audio_extension_for_mime(&input.mime_type);
        let audio = decode_base64(&input.audio, MAX_AUDIO_BYTES);
        let (Some(extension), Some(audio)) = (extension, audio) else {
            return Ok(None);
        };
        let key = sha1_hex(&input.meta.track_id);
        let records = self.load();
        let previous = records.iter().find(|record| record.key == key).cloned();
        fs::create_dir_all(self.file_path(&["audio"])).map_err(|error| error.to_string())?;
        let audio_file = format!("{key}.{extension}");
        atomic_write(&self.file_path(&["audio", &audio_file]), &audio)
            .map_err(|error| error.to_string())?;
        if let Some(previous) = previous.as_ref() {
            if previous.audio_file != audio_file {
                remove_file(&self.file_path(&["audio", &previous.audio_file]));
            }
        }
        let mut cover_file = None;
        if let Some(cover) = input.cover.as_ref() {
            if let (Some(extension), Some(data)) = (
                image_extension_for_mime(&cover.mime_type),
                decode_base64(&cover.data, MAX_COVER_BYTES),
            ) {
                fs::create_dir_all(self.file_path(&["covers"]))
                    .map_err(|error| error.to_string())?;
                let file = format!("{key}.{extension}");
                atomic_write(&self.file_path(&["covers", &file]), &data)
                    .map_err(|error| error.to_string())?;
                cover_file = Some(file);
            }
        }
        if cover_file.is_none() {
            cover_file = previous
                .as_ref()
                .and_then(|record| record.cover_file.clone());
        }
        let mut lyrics = previous.as_ref().and_then(|record| record.lyrics.clone());
        match input.lyrics_state.as_deref() {
            Some("found") => {
                if let Some(value) = input.lyrics.as_ref() {
                    let raw = serde_json::to_vec(value).map_err(|error| error.to_string())?;
                    if raw.len() <= MAX_LYRICS_JSON_LENGTH {
                        fs::create_dir_all(self.file_path(&["lyrics"]))
                            .map_err(|error| error.to_string())?;
                        atomic_write(&self.lyrics_path(&key), &raw)
                            .map_err(|error| error.to_string())?;
                        lyrics = Some("found".to_string());
                    }
                }
            }
            Some("missing") => {
                lyrics = Some("missing".to_string());
            }
            _ => {}
        }
        let record = SavedTrackRecord {
            meta: input.meta,
            key: key.clone(),
            audio_file,
            mime_type: base_mime(&input.mime_type).replace("video/", "audio/"),
            cover_file,
            byte_size: audio.len() as u64,
            saved_at: previous
                .as_ref()
                .map(|record| record.saved_at)
                .unwrap_or_else(now_ms),
            lyrics,
        };
        let mut next: Vec<SavedTrackRecord> = records
            .into_iter()
            .filter(|entry| entry.key != key)
            .collect();
        next.push(record.clone());
        self.save(next)?;
        Ok(Some(record))
    }

    pub fn remove(&self, track_ids: Vec<String>) -> Result<usize, String> {
        let removing: std::collections::HashSet<String> = track_ids.into_iter().collect();
        let records = self.load();
        let gone: Vec<SavedTrackRecord> = records
            .iter()
            .filter(|record| removing.contains(&record.meta.track_id))
            .cloned()
            .collect();
        if gone.is_empty() {
            return Ok(0);
        }
        let count = gone.len();
        let kept: Vec<SavedTrackRecord> = records
            .into_iter()
            .filter(|record| !removing.contains(&record.meta.track_id))
            .collect();
        self.save(kept)?;
        for record in gone {
            remove_file(&self.file_path(&["audio", &record.audio_file]));
            if let Some(cover) = record.cover_file {
                remove_file(&self.file_path(&["covers", &cover]));
            }
            remove_file(&self.lyrics_path(&record.key));
        }
        Ok(count)
    }

    pub fn remove_all(&self) -> Result<usize, String> {
        let count = self.load().len();
        self.save(Vec::new())?;
        for folder in LIBRARY_FOLDERS {
            remove_dir(&self.file_path(&[folder]));
        }
        Ok(count)
    }

    pub fn usage(&self) -> SavedLibraryUsage {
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
        SavedLibraryUsage {
            count: records.len(),
            bytes,
            free_bytes: None,
        }
    }

    pub fn usage_of(&self, track_ids: Vec<String>) -> SavedTracksPartUsage {
        let wanted: std::collections::HashSet<String> = track_ids.into_iter().collect();
        let records: Vec<SavedTrackRecord> = self
            .load()
            .into_iter()
            .filter(|record| wanted.contains(&record.meta.track_id))
            .collect();
        let mut bytes = 0;
        for record in &records {
            let mut files = vec![
                self.file_path(&["audio", &record.audio_file]),
                self.lyrics_path(&record.key),
            ];
            if let Some(cover) = record.cover_file.as_ref() {
                files.push(self.file_path(&["covers", cover]));
            }
            for file in files {
                if let Ok(meta) = fs::metadata(file) {
                    bytes += meta.len();
                }
            }
        }
        SavedTracksPartUsage {
            count: records.len(),
            bytes,
        }
    }

    pub fn read_lyrics(&self, track_id: &str) -> Option<serde_json::Value> {
        let key = sha1_hex(track_id);
        let raw = fs::read_to_string(self.lyrics_path(&key)).ok()?;
        serde_json::from_str(&raw).ok()
    }

    pub fn set_lyrics(
        &self,
        track_id: &str,
        state: &str,
        lyrics: Option<serde_json::Value>,
    ) -> Result<bool, String> {
        let key = sha1_hex(track_id);
        let records = self.load();
        let Some(index) = records.iter().position(|record| record.key == key) else {
            return Ok(false);
        };
        if state == "found" {
            let Some(value) = lyrics else {
                return Ok(false);
            };
            let raw = serde_json::to_vec(&value).map_err(|error| error.to_string())?;
            if raw.len() > MAX_LYRICS_JSON_LENGTH {
                return Ok(false);
            }
            fs::create_dir_all(self.file_path(&["lyrics"])).map_err(|error| error.to_string())?;
            atomic_write(&self.lyrics_path(&key), &raw).map_err(|error| error.to_string())?;
        } else {
            remove_file(&self.lyrics_path(&key));
        }
        let mut next = records;
        next[index].lyrics = Some(state.to_string());
        self.save(next)?;
        Ok(true)
    }

    pub fn locate(&self, kind: &str, key: &str) -> Option<(PathBuf, Option<String>)> {
        if !valid_key(key) {
            return None;
        }
        let records = self.load();
        let record = records.iter().find(|record| record.key == key)?;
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
