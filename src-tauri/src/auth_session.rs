//! Native storage for the GearMusic account and YouTube OAuth sessions.
//!
//! The renderer keeps no authority over these tokens: it asks the Rust side to
//! read/write the encrypted files and to refresh the GearMusic access token, which
//! is the behaviour the Electron main process had. Keeping the refresh native
//! also means a rotated refresh token survives a window reload and is shared
//! between the main window and the overlay.

use base64::Engine as _;
use serde::Serialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, State};

use crate::safe_storage;

const REFRESH_PATH: &str = "/v1/auth/refresh";
const REFRESH_TIMEOUT_MS: u64 = 15_000;
const REFRESH_ATTEMPTS: usize = 2;
const DEAD_REFRESH_CODES: [&str; 2] = ["INVALID_REFRESH_TOKEN", "REFRESH_SESSION_EXPIRED"];

static SERVER_OFFSET_MS: OnceLock<Mutex<i64>> = OnceLock::new();

fn offset_state() -> &'static Mutex<i64> {
    SERVER_OFFSET_MS.get_or_init(|| Mutex::new(0))
}

pub fn server_offset_ms() -> i64 {
    *offset_state()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn set_server_offset(offset: i64) {
    *offset_state()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner()) = offset;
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
    ["accessToken", "refreshToken"].iter().all(|key| {
        object
            .get(*key)
            .and_then(Value::as_str)
            .map(|token| !token.is_empty())
            .unwrap_or(false)
    })
}

fn read_session(root: &Path, path: &Path) -> Option<Value> {
    let raw = std::fs::read_to_string(path).ok()?;
    let envelope: Value = serde_json::from_str(&raw).ok()?;
    let encoded = envelope.get("data")?.as_str()?;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(encoded)
        .ok()?;
    let plain = if envelope
        .get("encrypted")
        .and_then(Value::as_bool)
        .unwrap_or(false)
    {
        safe_storage::decrypt(root, &bytes).ok()?
    } else {
        String::from_utf8(bytes).ok()?
    };
    let value: Value = serde_json::from_str(&plain).ok()?;
    is_session(&value).then_some(value)
}

fn write_session(root: &Path, path: &Path, next: Option<&Value>) -> Result<(), String> {
    let Some(value) = next else {
        let _ = std::fs::remove_file(path);
        return Ok(());
    };
    let plain = serde_json::to_string(value).map_err(|err| err.to_string())?;
    let (data, encrypted) = match safe_storage::encrypt(root, &plain) {
        Ok(bytes) => (bytes, true),
        Err(err) => {
            eprintln!("[auth] safeStorage unavailable, storing plaintext: {err}");
            (plain.into_bytes(), false)
        }
    };
    let envelope = json!({
        "version": 1,
        "encrypted": encrypted,
        "data": base64::engine::general_purpose::STANDARD.encode(data),
    });
    let text = serde_json::to_vec(&envelope).map_err(|err| err.to_string())?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|err| err.to_string())?;
    }
    let temp = path.with_extension(format!("{}.tmp", std::process::id()));
    std::fs::write(&temp, &text).map_err(|err| err.to_string())?;
    if std::fs::rename(&temp, path).is_err() {
        // Rewrite from memory: re-reading the temp file here could fail and
        // used to replace the existing session with an empty file.
        std::fs::write(path, &text).map_err(|err| err.to_string())?;
        let _ = std::fs::remove_file(&temp);
    }
    Ok(())
}

pub struct SessionFile {
    root: PathBuf,
    path: PathBuf,
    session: Mutex<Option<Value>>,
}

impl SessionFile {
    pub fn new(root: PathBuf, path: PathBuf) -> Self {
        let session = read_session(&root, &path);
        Self {
            root,
            path,
            session: Mutex::new(session),
        }
    }

    pub fn get(&self) -> Option<Value> {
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

pub struct AuthSessionState {
    pub main: std::sync::Arc<SessionFile>,
    pub youtube: std::sync::Arc<SessionFile>,
}

impl AuthSessionState {
    pub fn new(root: &Path) -> Self {
        let auth = root.join("auth");
        let main = std::sync::Arc::new(SessionFile::new(
            root.to_path_buf(),
            auth.join("session.json"),
        ));
        let youtube = std::sync::Arc::new(SessionFile::new(
            root.to_path_buf(),
            auth.join("youtube-session.json"),
        ));
        eprintln!(
            "[auth] stored sessions main={} youtube={}",
            main.get().is_some(),
            youtube.get().is_some()
        );
        Self { main, youtube }
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthRefreshResult {
    outcome: String,
    session: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    reason: Option<String>,
}

fn transient(session: Option<Value>, reason: impl Into<String>) -> AuthRefreshResult {
    AuthRefreshResult {
        outcome: "transient".into(),
        session,
        reason: Some(reason.into()),
    }
}

const TRUSTED_API_HOSTS: [&str; 3] = [
    "api.tryliner.fun",
    "beta.tryliner.fun",
    "staging.tryliner.fun",
];

fn trusted_api_base(raw: &str) -> Option<String> {
    let url = reqwest::Url::parse(raw).ok()?;
    if !url.username().is_empty() || url.password().is_some() {
        return None;
    }
    if url.path() != "/" || url.query().is_some() || url.fragment().is_some() {
        return None;
    }
    let host = url.host_str()?.to_ascii_lowercase();
    let loopback = host == "localhost" || host == "127.0.0.1" || host == "[::1]";
    let trusted = if loopback {
        cfg!(debug_assertions) && matches!(url.scheme(), "http" | "https")
    } else {
        url.scheme() == "https"
            && url.port().is_none()
            && TRUSTED_API_HOSTS.contains(&host.as_str())
    };
    trusted.then(|| raw.trim_end_matches('/').to_string())
}

fn signed_headers(method: &str, path: &str, body: &str) -> Option<(String, String, String)> {
    let timestamp = (now_ms() as i64 + server_offset_ms()).max(0) as u64 / 1000;
    let mut nonce_bytes = [0u8; 8];
    getrandom::fill(&mut nonce_bytes).ok()?;
    let nonce = nonce_bytes
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect::<String>();
    let body_hash = {
        let mut hasher = Sha256::new();
        hasher.update(body.as_bytes());
        hasher
            .finalize()
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect::<String>()
    };
    let canonical = format!("{method}\n{path}\n{timestamp}\n{nonce}\n{body_hash}");
    let signature = gearmusic_signer::sign_api_base64url(canonical.as_bytes()).ok()?;
    Some((signature, timestamp.to_string(), nonce))
}

fn read_error_code(response: reqwest::blocking::Response) -> String {
    response
        .json::<Value>()
        .ok()
        .and_then(|value| {
            value
                .get("code")
                .and_then(Value::as_str)
                .map(str::to_string)
        })
        .unwrap_or_default()
}

fn merge_session(current: &Value, next: &Value) -> Option<Value> {
    let mut merged = current.as_object()?.clone();
    if let Some(object) = next.as_object() {
        for (key, value) in object {
            merged.insert(key.clone(), value.clone());
        }
    }
    let user_missing = merged.get("user").map(Value::is_null).unwrap_or(true);
    if user_missing {
        if let Some(user) = current.get("user") {
            merged.insert("user".into(), user.clone());
        }
    }
    let value = Value::Object(merged);
    is_session(&value).then_some(value)
}

fn run_refresh(
    app: &AppHandle,
    store: &SessionFile,
    api_base_url: &str,
    used_refresh_token: Option<&str>,
) -> AuthRefreshResult {
    let Some(current) = store.get() else {
        return AuthRefreshResult {
            outcome: "no_session".into(),
            session: None,
            reason: None,
        };
    };
    let current_token = current
        .get("refreshToken")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();
    if let Some(used) = used_refresh_token {
        if used != current_token {
            return AuthRefreshResult {
                outcome: "rotated".into(),
                session: Some(current),
                reason: None,
            };
        }
    }
    let Some(base) = trusted_api_base(api_base_url) else {
        return transient(Some(current), "untrusted api base url");
    };
    let client = match reqwest::blocking::Client::builder()
        .timeout(Duration::from_millis(REFRESH_TIMEOUT_MS))
        .build()
    {
        Ok(client) => client,
        Err(err) => return transient(Some(current), err.to_string()),
    };

    let mut reason = String::new();
    for attempt in 0..REFRESH_ATTEMPTS {
        let body = json!({ "refreshToken": current_token }).to_string();
        let mut request = client
            .post(format!("{base}{REFRESH_PATH}"))
            .header("Content-Type", "application/json")
            .body(body.clone());
        if let Some((signature, timestamp, nonce)) = signed_headers("POST", REFRESH_PATH, &body) {
            request = request
                .header("x-liner-signature", signature)
                .header("x-liner-timestamp", timestamp)
                .header("x-liner-nonce", nonce);
        }

        let response = match request.send() {
            Ok(response) => response,
            Err(err) => return transient(store.get(), err.to_string()),
        };
        if let Some(date) = response
            .headers()
            .get("date")
            .and_then(|value| value.to_str().ok())
        {
            if let Ok(parsed) = httpdate_parse_ms(date) {
                set_server_offset(parsed - now_ms() as i64);
            }
        }

        if response.status().is_success() {
            let next: Value = match response.json() {
                Ok(value) => value,
                Err(err) => return transient(store.get(), err.to_string()),
            };
            // Another window may have refreshed the token while this request
            // was in flight: never overwrite the newer session.
            if let Some(stored) = store.get() {
                if stored
                    .get("refreshToken")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    != current_token
                {
                    return AuthRefreshResult {
                        outcome: "rotated".into(),
                        session: Some(stored),
                        reason: None,
                    };
                }
            }
            let Some(merged) = merge_session(&current, &next) else {
                return transient(store.get(), "malformed refresh response");
            };
            if let Err(err) = store.commit(Some(merged.clone())) {
                return transient(store.get(), err);
            }
            let _ = app.emit("gearmusic://auth-session-changed", Some(merged.clone()));
            return AuthRefreshResult {
                outcome: "refreshed".into(),
                session: Some(merged),
                reason: None,
            };
        }

        let status = response.status().as_u16();
        let code = read_error_code(response);
        reason = [status.to_string(), code.clone()]
            .into_iter()
            .filter(|part| !part.is_empty())
            .collect::<Vec<_>>()
            .join(" ");
        if status != 401 && status != 403 {
            break;
        }
        if DEAD_REFRESH_CODES.contains(&code.as_str()) {
            if store
                .get()
                .and_then(|stored| stored.get("refreshToken").cloned())
                .and_then(|token| token.as_str().map(str::to_string))
                .as_deref()
                == Some(current_token.as_str())
            {
                let _ = store.commit(None);
            }
            let stored = store.get();
            let outcome = if stored.is_some() {
                "rotated"
            } else {
                "signed_out"
            };
            let _ = app.emit("gearmusic://auth-session-changed", stored.clone());
            return AuthRefreshResult {
                outcome: outcome.into(),
                session: stored,
                reason: Some(reason),
            };
        }
        if attempt + 1 == REFRESH_ATTEMPTS {
            break;
        }
    }
    transient(store.get(), reason)
}

fn httpdate_parse_ms(value: &str) -> Result<i64, ()> {
    // RFC 7231 IMF-fixdate, e.g. `Wed, 02 Dec 2026 21:07:00 GMT`.
    let cleaned = value.trim();
    let without_weekday = cleaned
        .split_once(", ")
        .map(|(_, rest)| rest)
        .unwrap_or(cleaned);
    let mut parts = without_weekday.split_whitespace();
    let day: i64 = parts.next().ok_or(())?.parse().map_err(|_| ())?;
    let month = match parts.next().ok_or(())? {
        "Jan" => 1,
        "Feb" => 2,
        "Mar" => 3,
        "Apr" => 4,
        "May" => 5,
        "Jun" => 6,
        "Jul" => 7,
        "Aug" => 8,
        "Sep" => 9,
        "Oct" => 10,
        "Nov" => 11,
        "Dec" => 12,
        _ => return Err(()),
    };
    let year: i64 = parts.next().ok_or(())?.parse().map_err(|_| ())?;
    let time = parts.next().ok_or(())?;
    let mut clock = time.split(':');
    let hour: i64 = clock.next().ok_or(())?.parse().map_err(|_| ())?;
    let minute: i64 = clock.next().ok_or(())?.parse().map_err(|_| ())?;
    let second: i64 = clock.next().ok_or(())?.parse().map_err(|_| ())?;
    // days since Unix epoch (Howard Hinnant's algorithm)
    let year_from_1970 = year - 1970;
    let leap = |y: i64| (y % 4 == 0 && y % 100 != 0) || y % 400 == 0;
    let mut days = year_from_1970 * 365 + (year_from_1970 + 3).div_euclid(4)
        - (year_from_1970 + 99).div_euclid(100)
        + (year_from_1970 + 399).div_euclid(400);
    let month_days = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    for m in 1..month {
        days += month_days[(m - 1) as usize];
        if m == 2 && leap(year) {
            days += 1;
        }
    }
    days += day - 1;
    Ok(((days * 86_400 + hour * 3_600 + minute * 60 + second) * 1000) as i64)
}

#[tauri::command]
pub fn auth_session_get(state: State<'_, AuthSessionState>) -> Option<Value> {
    state.main.get()
}

#[tauri::command]
pub fn auth_session_set(
    app: AppHandle,
    state: State<'_, AuthSessionState>,
    next: Option<Value>,
) -> Result<Option<Value>, String> {
    let stored = state.main.commit(next)?;
    let _ = app.emit("gearmusic://auth-session-changed", stored.clone());
    Ok(stored)
}

#[tauri::command]
pub fn youtube_auth_session_get(state: State<'_, AuthSessionState>) -> Option<Value> {
    state.youtube.get()
}

#[tauri::command]
pub fn youtube_auth_session_set(
    state: State<'_, AuthSessionState>,
    next: Option<Value>,
) -> Result<Option<Value>, String> {
    state.youtube.commit(next)
}

#[tauri::command]
pub async fn auth_session_refresh(
    app: AppHandle,
    state: State<'_, AuthSessionState>,
    api_base_url: String,
    refresh_token: Option<String>,
) -> Result<AuthRefreshResult, String> {
    let store = state.main.clone();
    tauri::async_runtime::spawn_blocking(move || {
        run_refresh(&app, &store, &api_base_url, refresh_token.as_deref())
    })
    .await
    .map_err(|err| err.to_string())
}

#[tauri::command]
pub fn signer_sync_time(value: Value) -> i64 {
    let server_ms = match value {
        Value::Number(number) => number.as_f64(),
        Value::String(text) => httpdate_parse_ms(&text).ok().map(|ms| ms as f64),
        _ => None,
    };
    if let Some(server_ms) = server_ms {
        if server_ms > 0.0 {
            set_server_offset(server_ms as i64 - now_ms() as i64);
        }
    }
    server_offset_ms()
}

#[tauri::command]
pub fn signer_get_time_offset() -> i64 {
    server_offset_ms()
}

#[tauri::command]
pub fn signer_sign_request(
    method: String,
    path: String,
    body: Option<String>,
    timestamp: Option<u64>,
) -> Result<Value, String> {
    let method = method.trim().to_uppercase();
    let path = path.trim();
    let body = body.unwrap_or_default();
    let timestamp = timestamp.unwrap_or_else(|| {
        ((now_ms() as i64 + server_offset_ms()).max(0) as u64) / 1000
    });
    let mut nonce_bytes = [0u8; 8];
    getrandom::fill(&mut nonce_bytes).map_err(|err| err.to_string())?;
    let nonce = nonce_bytes
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect::<String>();
    let body_hash = gearmusic_signer::sha256_hex(body.as_bytes());
    let canonical = format!("{method}\n{path}\n{timestamp}\n{nonce}\n{body_hash}");
    let signature = gearmusic_signer::sign_api_base64url(canonical.as_bytes())?;
    Ok(json!({ "signature": signature, "timestamp": timestamp, "nonce": nonce }))
}

#[tauri::command]
pub fn signer_sign_cover_url(payload: String) -> Result<String, String> {
    gearmusic_signer::sign_cover_base64url(payload.as_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn trusted_api_base_allows_only_known_hosts() {
        for host in ["api.tryliner.fun", "beta.tryliner.fun", "staging.tryliner.fun"] {
            assert_eq!(
                trusted_api_base(&format!("https://{host}/")),
                Some(format!("https://{host}")),
                "{host}"
            );
        }
        for url in [
            "https://evil.example.com",
            "https://evil.tryliner.fun",
            "https://api.tryliner.fun/path",
            "https://api.tryliner.fun/?x=1",
            "https://api.tryliner.fun/#frag",
            "https://user:pass@api.tryliner.fun",
            "https://api.tryliner.fun:8443",
        ] {
            assert_eq!(trusted_api_base(url), None, "{url}");
        }
        let loopback = if cfg!(debug_assertions) {
            Some("http://127.0.0.1:1337".to_string())
        } else {
            None
        };
        assert_eq!(trusted_api_base("http://127.0.0.1:1337"), loopback);
        assert_eq!(
            trusted_api_base("https://127.0.0.1:1337"),
            if cfg!(debug_assertions) {
                Some("https://127.0.0.1:1337".to_string())
            } else {
                None
            }
        );
    }

    #[test]
    fn signer_commands_match_the_canonical_hmac() {
        let signed = signer_sign_request(
            " post ".into(),
            " /v1/auth/refresh ".into(),
            Some("body".into()),
            Some(1_700_000_000),
        )
        .expect("sign request");
        assert_eq!(signed["timestamp"], 1_700_000_000u64);
        let nonce = signed["nonce"].as_str().expect("nonce");
        assert_eq!(nonce.len(), 16);
        let canonical = format!(
            "POST\n/v1/auth/refresh\n1700000000\n{nonce}\n{}",
            gearmusic_signer::sha256_hex(b"body")
        );
        assert_eq!(
            signed["signature"].as_str().expect("signature"),
            gearmusic_signer::sign_api_base64url(canonical.as_bytes()).expect("expected")
        );
        assert_eq!(
            signer_sign_cover_url("abc".into()).expect("sign cover"),
            gearmusic_signer::sign_cover_base64url(b"abc").expect("expected")
        );
    }

    #[test]
    fn write_session_overwrites_an_existing_file() {
        let dir = std::env::temp_dir().join(format!("gearmusic-auth-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("temp dir");
        let path = dir.join("session.json");

        write_session(
            &dir,
            &path,
            Some(&serde_json::json!({ "accessToken": "first", "refreshToken": "refresh" })),
        )
        .expect("first write");
        write_session(
            &dir,
            &path,
            Some(&serde_json::json!({ "accessToken": "second", "refreshToken": "refresh" })),
        )
        .expect("overwrite");

        let stored = read_session(&dir, &path).expect("session readable");
        assert_eq!(stored["accessToken"], "second");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
