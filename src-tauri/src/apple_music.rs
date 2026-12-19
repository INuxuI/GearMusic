//! Apple Music sign-in.
//!
//! The Electron build opened `music.apple.com/login` in a dedicated partition
//! and polled its cookies for `media-user-token`. The Tauri port does the same
//! with a webview that has its own data directory, so the user can complete the
//! Apple login (including 2FA) in-app and the token can be reused by the API.

use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};

use crate::safe_storage;

const LOGIN_URL: &str = "https://music.apple.com/login";
const COOKIE_URL: &str = "https://music.apple.com/";
const WINDOW_LABEL: &str = "apple-music-auth";
const SIGN_IN_TIMEOUT: Duration = Duration::from_secs(5 * 60);
const COOKIE_POLL: Duration = Duration::from_millis(800);

pub struct AppleMusicState {
    root: PathBuf,
    path: PathBuf,
    session: Mutex<Option<Value>>,
    signing_in: AtomicBool,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0)
}

fn is_session(value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    object
        .get("mediaUserToken")
        .and_then(Value::as_str)
        .map(|token| !token.is_empty())
        .unwrap_or(false)
        && object.get("connectedAt").and_then(Value::as_f64).is_some()
}

fn read_session(root: &Path, path: &Path) -> Option<Value> {
    let bytes = std::fs::read(path).ok()?;
    let plain = safe_storage::decrypt(root, &bytes).ok()?;
    let value: Value = serde_json::from_str(&plain).ok()?;
    is_session(&value).then_some(value)
}

fn write_session(root: &Path, path: &Path, next: Option<&Value>) -> Result<(), String> {
    if next.is_none() {
        let _ = std::fs::remove_file(path);
        return Ok(());
    }
    let plain = serde_json::to_string(next.unwrap()).map_err(|err| err.to_string())?;
    safe_storage::write_encrypted_file(root, path, &plain)
}

impl AppleMusicState {
    pub fn new(root: &Path) -> Self {
        let path = root.join("auth").join("apple-music-session.json");
        let session = read_session(root, &path);
        eprintln!("[auth] Apple Music session loaded={}", session.is_some());
        Self {
            root: root.to_path_buf(),
            path,
            session: Mutex::new(session),
            signing_in: AtomicBool::new(false),
        }
    }

    fn profile_dir(&self) -> PathBuf {
        self.root.join("apple-music-profile")
    }

    fn get(&self) -> Option<Value> {
        self.session
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone()
    }

    fn commit(&self, next: Option<Value>) -> Result<Option<Value>, String> {
        let valid = next.filter(|value| is_session(value));
        write_session(&self.root, &self.path, valid.as_ref())?;
        *self
            .session
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner()) = valid.clone();
        Ok(valid)
    }
}

fn decode_cookie(value: &str) -> String {
    let trimmed = value.trim().trim_matches('"');
    let bytes = trimmed.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' && index + 2 < bytes.len() {
            if let (Some(hi), Some(lo)) = (hex_value(bytes[index + 1]), hex_value(bytes[index + 2]))
            {
                out.push(hi * 16 + lo);
                index += 3;
                continue;
            }
        }
        out.push(bytes[index]);
        index += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn hex_value(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}

fn close_auth_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(WINDOW_LABEL) {
        let _ = window.close();
    }
}

#[tauri::command]
pub fn apple_music_get(state: State<'_, AppleMusicState>) -> Option<Value> {
    state.get()
}

#[tauri::command]
pub fn apple_music_set(
    app: AppHandle,
    state: State<'_, AppleMusicState>,
    next: Option<Value>,
) -> Result<Option<Value>, String> {
    let stored = state.commit(next)?;
    let _ = app.emit("gearmusic://apple-music-changed", stored.clone());
    Ok(stored)
}

#[tauri::command]
pub async fn apple_music_sign_in(
    app: AppHandle,
    state: State<'_, AppleMusicState>,
) -> Result<Value, String> {
    if state.signing_in.swap(true, Ordering::SeqCst) {
        return Err("Apple Music sign-in is already open.".into());
    }
    struct Guard<'a>(&'a AtomicBool);
    impl Drop for Guard<'_> {
        fn drop(&mut self) {
            self.0.store(false, Ordering::SeqCst);
        }
    }
    let _guard = Guard(&state.signing_in);

    close_auth_window(&app);
    let profile = state.profile_dir();
    std::fs::create_dir_all(&profile).map_err(|err| err.to_string())?;

    let url = reqwest::Url::parse(LOGIN_URL).map_err(|err| err.to_string())?;
    let app_for_window = app.clone();
    let window = tauri::async_runtime::spawn_blocking(move || {
        WebviewWindowBuilder::new(&app_for_window, WINDOW_LABEL, WebviewUrl::External(url))
            .title("Apple Music")
            .inner_size(520.0, 760.0)
            .min_inner_size(420.0, 600.0)
            .center()
            .data_directory(profile)
            .user_agent(
                "Mozilla/5.0 (Macintosh; Intel Mac OS X 13_3_1) AppleWebKit/605.1.15 \
             (KHTML, like Gecko) Version/16.4 Safari/605.1.15",
            )
            .build()
    })
    .await
    .map_err(|err| err.to_string())?
    .map_err(|err| err.to_string())?;

    let deadline = Instant::now() + SIGN_IN_TIMEOUT;
    loop {
        if app.get_webview_window(WINDOW_LABEL).is_none() {
            return Err("Apple Music sign-in window was closed.".into());
        }
        if Instant::now() > deadline {
            close_auth_window(&app);
            return Err("Apple Music sign-in timed out. Please try again.".into());
        }

        let probe = window.clone();
        let cookies = tauri::async_runtime::spawn_blocking(move || {
            let url = reqwest::Url::parse(COOKIE_URL).ok()?;
            probe.cookies_for_url(url).ok()
        })
        .await
        .map_err(|err| err.to_string())?
        .unwrap_or_default();

        let token = cookies
            .iter()
            .filter(|cookie| cookie.name() == "media-user-token")
            .filter(|cookie| {
                cookie
                    .domain()
                    .map(|domain| domain.ends_with("music.apple.com"))
                    .unwrap_or(false)
            })
            .find_map(|cookie| {
                let token = decode_cookie(cookie.value());
                (!token.is_empty()).then_some(token)
            });
        if let Some(token) = token {
            let session = json!({ "mediaUserToken": token, "connectedAt": now_ms() });
            state.commit(Some(session.clone()))?;
            close_auth_window(&app);
            let _ = app.emit("gearmusic://apple-music-changed", Some(session.clone()));
            return Ok(session);
        }
        tokio::time::sleep(COOKIE_POLL).await;
    }
}

#[tauri::command]
pub async fn apple_music_sign_out(
    app: AppHandle,
    state: State<'_, AppleMusicState>,
) -> Result<bool, String> {
    state.commit(None)?;
    let profile = state.profile_dir();
    if let Some(window) = app.get_webview_window(WINDOW_LABEL) {
        let w = window.clone();
        let _ = tauri::async_runtime::spawn_blocking(move || w.clear_all_browsing_data()).await;
        let _ = window.close();
    } else {
        let _ = std::fs::remove_dir_all(profile);
    }
    let _ = app.emit("gearmusic://apple-music-changed", Value::Null);
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_root(name: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!(
            "gearmusic-apple-{name}-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).expect("temp root");
        root
    }

    #[test]
    fn session_file_is_encrypted_and_roundtrips() {
        let root = temp_root("roundtrip");
        let path = root.join("auth").join("apple-music-session.json");
        let session = json!({ "mediaUserToken": "apple-secret", "connectedAt": 1_700_000_000_000u64 });
        write_session(&root, &path, Some(&session)).expect("write");
        let raw = std::fs::read(&path).expect("raw file");
        assert!(!String::from_utf8_lossy(&raw).contains("apple-secret"));
        let stored = read_session(&root, &path).expect("stored");
        assert_eq!(stored["mediaUserToken"], "apple-secret");
        write_session(&root, &path, None).expect("clear");
        assert!(!path.exists());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn rejects_incomplete_sessions() {
        let root = temp_root("invalid");
        let path = root.join("auth").join("apple-music-session.json");
        let invalid = json!({ "mediaUserToken": "", "connectedAt": 1 });
        write_session(&root, &path, Some(&invalid)).expect("write");
        assert!(read_session(&root, &path).is_none());
        let missing_connected = json!({ "mediaUserToken": "token" });
        write_session(&root, &path, Some(&missing_connected)).expect("write");
        assert!(read_session(&root, &path).is_none());
        let _ = std::fs::remove_dir_all(&root);
    }
}
