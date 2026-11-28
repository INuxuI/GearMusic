use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::fs::{File, OpenOptions};
use std::io::{Read, Write};
use std::os::windows::io::AsRawHandle;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use windows::Win32::Foundation::HANDLE;
use windows::Win32::System::Pipes::PeekNamedPipe;

const APPLICATION_ID: &str = "1561339119617974362";
const ARRPC_USERNAME: &str = "arrpc";
const RECONNECT_INTERVAL: Duration = Duration::from_secs(15);
const SYNC_DEBOUNCE: Duration = Duration::from_secs(1);
const MIN_SYNC_INTERVAL: Duration = Duration::from_secs(4);
const MAX_IMAGE_URL_LENGTH: usize = 256;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscordSettings {
    pub enabled: bool,
    pub status_display_type: String,
    pub show_artwork: bool,
    pub show_artist_small_image: bool,
    pub show_time: bool,
    pub show_paused: bool,
    pub show_button: bool,
    pub show_download_button: bool,
}

impl Default for DiscordSettings {
    fn default() -> Self {
        Self {
            enabled: true,
            status_display_type: "artist".to_string(),
            show_artwork: true,
            show_artist_small_image: true,
            show_time: true,
            show_paused: true,
            show_button: true,
            show_download_button: true,
        }
    }
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscordStatus {
    pub connected: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub username: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub avatar_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub via_arrpc: Option<bool>,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TrackInfo {
    id: Option<String>,
    title: Option<String>,
    artist: Option<String>,
    album: Option<String>,
    cover_url: Option<String>,
    duration_ms: Option<f64>,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct StatePayload {
    status: Option<String>,
    track: Option<TrackInfo>,
    position_ms: Option<f64>,
    duration_ms: Option<f64>,
    artist_image_url: Option<String>,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SettingsPatch {
    enabled: Option<bool>,
    status_display_type: Option<String>,
    show_artwork: Option<bool>,
    show_artist_small_image: Option<bool>,
    show_time: Option<bool>,
    show_paused: Option<bool>,
    show_button: Option<bool>,
    show_download_button: Option<bool>,
}

enum Command {
    State(Value),
    Settings(Value),
    Shutdown,
}

enum ReaderEvent {
    Ready(u64, Value),
    Pong(u64, Value),
    Closed(u64),
}

enum Event {
    Command(Command),
    Reader(ReaderEvent),
}

struct Connection {
    file: File,
    stop: Arc<AtomicBool>,
}

struct Inner {
    tx: Sender<Event>,
    settings: DiscordSettings,
    payload: Option<StatePayload>,
    received_at: Option<Instant>,
    connected: bool,
    connection: Option<Connection>,
    generation: u64,
    nonce: u64,
    next_reconnect: Instant,
    pending_sync: Option<Instant>,
    last_sync: Option<Instant>,
    status: DiscordStatus,
}

impl Inner {
    fn new(tx: Sender<Event>) -> Self {
        Self {
            tx,
            settings: DiscordSettings::default(),
            payload: None,
            received_at: None,
            connected: false,
            connection: None,
            generation: 0,
            nonce: 0,
            next_reconnect: Instant::now(),
            pending_sync: None,
            last_sync: None,
            status: DiscordStatus::default(),
        }
    }

    fn handle_command(&mut self, command: Command) {
        match command {
            Command::State(value) => {
                if let Ok(payload) = serde_json::from_value::<StatePayload>(value) {
                    self.payload = Some(payload);
                    self.received_at = Some(Instant::now());
                }
                if self.settings.enabled {
                    if self.connected {
                        self.schedule_sync();
                    } else {
                        self.try_connect();
                    }
                }
            }
            Command::Settings(value) => {
                let Ok(patch) = serde_json::from_value::<SettingsPatch>(value) else {
                    return;
                };
                let was_enabled = self.settings.enabled;
                self.apply_patch(patch);
                if self.settings.enabled != was_enabled {
                    if self.settings.enabled {
                        if self.connected {
                            self.schedule_sync_now();
                        } else {
                            self.try_connect();
                        }
                    } else {
                        self.clear_activity();
                        self.pending_sync = None;
                    }
                } else if self.settings.enabled && self.connected {
                    self.schedule_sync();
                }
            }
            Command::Shutdown => {
                self.clear_activity();
                self.disconnect();
                self.connected = false;
                self.status = DiscordStatus::default();
            }
        }
    }

    fn apply_patch(&mut self, patch: SettingsPatch) {
        if let Some(value) = patch.enabled {
            self.settings.enabled = value;
        }
        if let Some(value) = patch.status_display_type {
            if matches!(
                value.as_str(),
                "artist" | "title" | "artist_title" | "title_artist" | "app"
            ) {
                self.settings.status_display_type = value;
            }
        }
        if let Some(value) = patch.show_artwork {
            self.settings.show_artwork = value;
        }
        if let Some(value) = patch.show_artist_small_image {
            self.settings.show_artist_small_image = value;
        }
        if let Some(value) = patch.show_time {
            self.settings.show_time = value;
        }
        if let Some(value) = patch.show_paused {
            self.settings.show_paused = value;
        }
        if let Some(value) = patch.show_button {
            self.settings.show_button = value;
        }
        if let Some(value) = patch.show_download_button {
            self.settings.show_download_button = value;
        }
    }

    fn handle_reader(&mut self, event: ReaderEvent) {
        match event {
            ReaderEvent::Ready(generation, user) => {
                if generation != self.generation {
                    return;
                }
                self.connected = true;
                self.status = status_from_user(&user);
                self.schedule_sync_now();
            }
            ReaderEvent::Pong(generation, data) => {
                if generation != self.generation {
                    return;
                }
                if let Some(connection) = self.connection.as_mut() {
                    let _ = write_frame(&mut connection.file, 4, &data);
                }
            }
            ReaderEvent::Closed(generation) => {
                if generation != self.generation {
                    return;
                }
                self.connected = false;
                self.disconnect();
                self.status = DiscordStatus::default();
                self.pending_sync = None;
                self.next_reconnect = Instant::now() + RECONNECT_INTERVAL;
            }
        }
    }

    fn tick(&mut self) {
        let now = Instant::now();
        if self.settings.enabled && !self.connected && now >= self.next_reconnect {
            self.try_connect();
        }
        if let Some(at) = self.pending_sync {
            if now >= at {
                self.pending_sync = None;
                self.sync_activity();
            }
        }
    }

    fn try_connect(&mut self) {
        if self.connection.is_some() {
            return;
        }
        self.generation = self.generation.wrapping_add(1);
        let generation = self.generation;
        let Some(mut file) = open_pipe() else {
            self.next_reconnect = Instant::now() + RECONNECT_INTERVAL;
            return;
        };
        let handshake = json!({ "v": 1, "client_id": APPLICATION_ID });
        if write_frame(&mut file, 0, &handshake).is_err() {
            self.next_reconnect = Instant::now() + RECONNECT_INTERVAL;
            return;
        }
        let Ok(mut reader) = file.try_clone() else {
            self.next_reconnect = Instant::now() + RECONNECT_INTERVAL;
            return;
        };
        let stop = Arc::new(AtomicBool::new(false));
        let reader_stop = Arc::clone(&stop);
        let tx = self.tx.clone();
        let _ = std::thread::Builder::new()
            .name("liner-discord-reader".into())
            .spawn(move || reader_loop(&mut reader, generation, tx, reader_stop));
        self.connection = Some(Connection { file, stop });
        self.next_reconnect = Instant::now() + RECONNECT_INTERVAL;
    }

    fn disconnect(&mut self) {
        if let Some(connection) = self.connection.take() {
            connection.stop.store(true, Ordering::Relaxed);
        }
    }

    fn schedule_sync(&mut self) {
        let wait = match self.last_sync {
            Some(last) => {
                let elapsed = last.elapsed();
                if elapsed >= MIN_SYNC_INTERVAL {
                    SYNC_DEBOUNCE
                } else {
                    (MIN_SYNC_INTERVAL - elapsed).max(SYNC_DEBOUNCE)
                }
            }
            None => SYNC_DEBOUNCE,
        };
        self.pending_sync = Some(Instant::now() + wait);
    }

    fn schedule_sync_now(&mut self) {
        self.pending_sync = Some(Instant::now());
    }

    fn sync_activity(&mut self) {
        if !self.connected || !self.settings.enabled {
            return;
        }
        let activity = self.build_activity();
        self.send_activity(activity);
        self.last_sync = Some(Instant::now());
    }

    fn build_activity(&self) -> Option<Value> {
        let payload = self.payload.as_ref()?;
        let track = payload.track.as_ref()?;
        let status = payload.status.as_deref().unwrap_or("idle");
        if status == "idle" || status == "error" {
            return None;
        }
        let is_playing = status == "playing";
        let is_paused = status == "paused";
        if is_paused && !self.settings.show_paused {
            return None;
        }

        let title = sanitize(track.title.as_deref())?;
        let artist = sanitize(track.artist.as_deref()).unwrap_or_else(|| "Unknown Artist".into());
        let duration = payload
            .duration_ms
            .or(track.duration_ms)
            .unwrap_or(0.0)
            .max(0.0);

        let (activity_name, details, state, display_type) =
            match self.settings.status_display_type.as_str() {
                "title" => (
                    title.clone(),
                    if is_paused {
                        format!("{title} (Paused)")
                    } else {
                        title.clone()
                    },
                    artist.clone(),
                    2,
                ),
                "app" => (
                    "Liner".to_string(),
                    title.clone(),
                    if is_paused {
                        format!("{artist} (Paused)")
                    } else {
                        artist.clone()
                    },
                    0,
                ),
                "artist_title" => {
                    let combined = format!("{artist} - {title}");
                    (
                        combined.clone(),
                        title.clone(),
                        if is_paused {
                            format!("{combined} (Paused)")
                        } else {
                            combined
                        },
                        1,
                    )
                }
                "title_artist" => {
                    let combined = format!("{title} - {artist}");
                    (
                        combined.clone(),
                        if is_paused {
                            format!("{combined} (Paused)")
                        } else {
                            combined
                        },
                        artist.clone(),
                        2,
                    )
                }
                _ => (
                    artist.clone(),
                    title.clone(),
                    if is_paused {
                        format!("{artist} (Paused)")
                    } else {
                        artist.clone()
                    },
                    1,
                ),
            };

        let mut activity = Map::new();
        activity.insert(
            "name".into(),
            Value::String(sanitize(Some(&activity_name)).unwrap_or_else(|| "Liner".into())),
        );
        activity.insert("type".into(), json!(2));
        if let Some(value) = sanitize(Some(&details)) {
            activity.insert("details".into(), Value::String(value));
        }
        if let Some(value) = sanitize(Some(&state)) {
            activity.insert("state".into(), Value::String(value));
        }
        activity.insert("status_display_type".into(), json!(display_type));
        activity.insert("statusDisplayType".into(), json!(display_type));

        if is_playing && self.settings.show_time && duration > 0.0 {
            let elapsed = self
                .received_at
                .map(|at| at.elapsed().as_millis() as f64)
                .unwrap_or(0.0);
            let position = (payload.position_ms.unwrap_or(0.0) + elapsed).clamp(0.0, duration);
            let now = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|value| value.as_millis() as u64)
                .unwrap_or(0);
            let start = now.saturating_sub(position as u64);
            let end = start.saturating_add(duration as u64);
            activity.insert("timestamps".into(), json!({ "start": start, "end": end }));
        }

        let mut assets = Map::new();
        if self.settings.show_artwork {
            if let Some(image) = discord_image(track.cover_url.as_deref()) {
                assets.insert("large_image".into(), Value::String(image));
                if let Some(text) = sanitize(track.album.as_deref().or(track.title.as_deref())) {
                    assets.insert("large_text".into(), Value::String(text));
                }
            }
        }
        if self.settings.show_artist_small_image {
            if let Some(image) = discord_image(payload.artist_image_url.as_deref()) {
                assets.insert("small_image".into(), Value::String(image));
                if let Some(text) = sanitize(track.artist.as_deref()) {
                    assets.insert("small_text".into(), Value::String(text));
                }
            }
        }
        if !assets.is_empty() {
            activity.insert("assets".into(), Value::Object(assets));
        }

        let mut buttons = Vec::new();
        if self.settings.show_button {
            if let Some(id) = track.id.as_deref().filter(|id| !id.is_empty()) {
                buttons.push(json!({
                    "label": "Listen on Liner",
                    "url": format!("https://link.tryliner.fun/track?id={}", encode_uri(id)),
                }));
            }
        }
        if self.settings.show_download_button {
            buttons.push(json!({
                "label": "Download Liner",
                "url": "https://tryliner.fun",
            }));
        }
        if !buttons.is_empty() {
            activity.insert("buttons".into(), Value::Array(buttons));
        }

        Some(Value::Object(activity))
    }

    fn send_activity(&mut self, activity: Option<Value>) {
        let Some(connection) = self.connection.as_mut() else {
            return;
        };
        self.nonce = self.nonce.wrapping_add(1);
        let payload = json!({
            "cmd": "SET_ACTIVITY",
            "args": {
                "pid": std::process::id(),
                "activity": activity,
            },
            "nonce": self.nonce.to_string(),
        });
        let result = write_frame(&mut connection.file, 1, &payload);
        if result.is_err() {
            self.connected = false;
            self.disconnect();
            self.status = DiscordStatus::default();
            self.next_reconnect = Instant::now() + RECONNECT_INTERVAL;
        }
    }

    fn clear_activity(&mut self) {
        if self.connected {
            self.send_activity(None);
        }
    }

    fn status_snapshot(&self) -> DiscordStatus {
        let mut status = self.status.clone();
        status.connected = self.connected && self.settings.enabled;
        if !status.connected {
            status.username = None;
            status.avatar_url = None;
            status.via_arrpc = None;
        }
        status
    }
}

pub struct DiscordManager {
    tx: Sender<Event>,
    status: Arc<Mutex<DiscordStatus>>,
}

impl DiscordManager {
    pub fn new() -> Self {
        let (tx, rx) = mpsc::channel();
        let status = Arc::new(Mutex::new(DiscordStatus::default()));
        let shared = Arc::clone(&status);
        let worker_tx = tx.clone();
        let _ = std::thread::Builder::new()
            .name("liner-discord".into())
            .spawn(move || run(rx, worker_tx, shared));
        Self { tx, status }
    }

    pub fn update_state(&self, value: Value) {
        let _ = self.tx.send(Event::Command(Command::State(value)));
    }

    pub fn update_settings(&self, value: Value) {
        let _ = self.tx.send(Event::Command(Command::Settings(value)));
    }

    pub fn status(&self) -> DiscordStatus {
        self.status.lock().unwrap().clone()
    }
}

impl Drop for DiscordManager {
    fn drop(&mut self) {
        let _ = self.tx.send(Event::Command(Command::Shutdown));
    }
}

pub struct DiscordState {
    pub manager: DiscordManager,
}

impl DiscordState {
    pub fn new() -> Self {
        Self {
            manager: DiscordManager::new(),
        }
    }
}

fn run(rx: Receiver<Event>, tx: Sender<Event>, status: Arc<Mutex<DiscordStatus>>) {
    let mut inner = Inner::new(tx);
    loop {
        match rx.recv_timeout(Duration::from_millis(100)) {
            Ok(Event::Command(command)) => inner.handle_command(command),
            Ok(Event::Reader(event)) => inner.handle_reader(event),
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => break,
        }
        inner.tick();
        let snapshot = inner.status_snapshot();
        if let Ok(mut shared) = status.lock() {
            *shared = snapshot;
        }
    }
}

enum PipeWait {
    Ready,
    Closed,
}

fn wait_for_bytes(file: &File, needed: u32, stop: &AtomicBool) -> PipeWait {
    let handle = HANDLE(file.as_raw_handle());
    loop {
        if stop.load(Ordering::Relaxed) {
            return PipeWait::Closed;
        }
        let mut available = 0u32;
        let peek = unsafe { PeekNamedPipe(handle, None, 0, None, Some(&mut available), None) };
        if peek.is_err() {
            return PipeWait::Closed;
        }
        if available >= needed {
            return PipeWait::Ready;
        }
        std::thread::sleep(Duration::from_millis(20));
    }
}

fn reader_loop(file: &mut File, generation: u64, tx: Sender<Event>, stop: Arc<AtomicBool>) {
    loop {
        if matches!(wait_for_bytes(file, 8, &stop), PipeWait::Closed) {
            break;
        }
        let mut header = [0u8; 8];
        if file.read_exact(&mut header).is_err() {
            break;
        }
        let opcode = u32::from_le_bytes([header[0], header[1], header[2], header[3]]);
        let length = u32::from_le_bytes([header[4], header[5], header[6], header[7]]) as usize;
        if length > 1_048_576 {
            break;
        }
        let mut body = vec![0u8; length];
        if length > 0 {
            if matches!(wait_for_bytes(file, length as u32, &stop), PipeWait::Closed) {
                break;
            }
            if file.read_exact(&mut body).is_err() {
                break;
            }
        }
        let Ok(value) = serde_json::from_slice::<Value>(&body) else {
            continue;
        };
        match opcode {
            1 => {
                let event = value
                    .get("evt")
                    .or_else(|| value.get("t"))
                    .and_then(Value::as_str);
                if event == Some("READY") {
                    let user = value
                        .get("data")
                        .and_then(|data| data.get("user"))
                        .cloned()
                        .unwrap_or(Value::Null);
                    if tx
                        .send(Event::Reader(ReaderEvent::Ready(generation, user)))
                        .is_err()
                    {
                        break;
                    }
                }
            }
            3 => {
                let data = value.get("data").cloned().unwrap_or(Value::Null);
                if tx
                    .send(Event::Reader(ReaderEvent::Pong(generation, data)))
                    .is_err()
                {
                    break;
                }
            }
            _ => {}
        }
    }
    let _ = tx.send(Event::Reader(ReaderEvent::Closed(generation)));
}

fn write_frame(file: &mut File, opcode: u32, payload: &Value) -> std::io::Result<()> {
    let body = serde_json::to_vec(payload).unwrap_or_else(|_| b"{}".to_vec());
    let mut frame = Vec::with_capacity(body.len() + 8);
    frame.extend_from_slice(&opcode.to_le_bytes());
    frame.extend_from_slice(&(body.len() as u32).to_le_bytes());
    frame.extend_from_slice(&body);
    file.write_all(&frame)?;
    file.flush()
}

fn open_pipe() -> Option<File> {
    for index in 0..10 {
        for prefix in [r"\\.\pipe", r"\\?\pipe"] {
            let path = format!("{prefix}\\discord-ipc-{index}");
            if let Ok(file) = OpenOptions::new().read(true).write(true).open(&path) {
                return Some(file);
            }
        }
    }
    None
}

fn status_from_user(user: &Value) -> DiscordStatus {
    let username = user
        .get("username")
        .and_then(Value::as_str)
        .unwrap_or_default();
    if username == ARRPC_USERNAME {
        return DiscordStatus {
            connected: true,
            via_arrpc: Some(true),
            ..Default::default()
        };
    }
    let id = user.get("id").and_then(Value::as_str).unwrap_or_default();
    let avatar = user
        .get("avatar")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let avatar_url = if !avatar.is_empty() && !id.is_empty() {
        let extension = if avatar.starts_with("a_") {
            "gif"
        } else {
            "png"
        };
        Some(format!(
            "https://cdn.discordapp.com/avatars/{id}/{avatar}.{extension}?size=128"
        ))
    } else {
        None
    };
    DiscordStatus {
        connected: true,
        username: (!username.is_empty()).then(|| username.to_string()),
        avatar_url,
        via_arrpc: None,
    }
}

fn sanitize(text: Option<&str>) -> Option<String> {
    let trimmed = text?.trim();
    if trimmed.is_empty() {
        return None;
    }
    let mut value: String = trimmed.chars().take(128).collect();
    if value.chars().count() == 1 {
        value.push(' ');
    }
    Some(value)
}

fn discord_image(url: Option<&str>) -> Option<String> {
    let url = url?;
    if url.len() > MAX_IMAGE_URL_LENGTH || !url.starts_with("https://") {
        return None;
    }
    Some(url.to_string())
}

fn encode_uri(value: &str) -> String {
    let mut encoded = String::new();
    for byte in value.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                encoded.push(byte as char)
            }
            _ => encoded.push_str(&format!("%{byte:02X}")),
        }
    }
    encoded
}

#[tauri::command]
pub fn discord_update_state(state: tauri::State<'_, DiscordState>, payload: Value) {
    state.manager.update_state(payload);
}

#[tauri::command]
pub fn discord_update_settings(state: tauri::State<'_, DiscordState>, settings: Value) {
    state.manager.update_settings(settings);
}

#[tauri::command]
pub fn discord_get_status(state: tauri::State<'_, DiscordState>) -> DiscordStatus {
    state.manager.status()
}
