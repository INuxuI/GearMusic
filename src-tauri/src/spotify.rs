use base64::Engine as _;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant};

const REDIRECT_PORT: u16 = 43175;
const REDIRECT_URI: &str = "http://127.0.0.1:43175/callback";
const SCOPES: &str = "playlist-read-private playlist-read-collaborative";
const SIGN_IN_TIMEOUT: Duration = Duration::from_secs(5 * 60);

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpotifySession {
    pub access_token: String,
    pub refresh_token: String,
    pub expires_at: f64,
    pub client_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scope: Option<String>,
}

impl SpotifySession {
    fn is_valid(&self) -> bool {
        !self.access_token.is_empty()
            && !self.refresh_token.is_empty()
            && !self.client_id.is_empty()
            && self.expires_at.is_finite()
    }
}

pub struct SpotifyState {
    path: PathBuf,
    session: Mutex<Option<SpotifySession>>,
}

impl SpotifyState {
    pub fn new(path: PathBuf) -> Self {
        let session = read_session(&path);
        Self {
            path,
            session: Mutex::new(session),
        }
    }

    fn save(&self, session: Option<SpotifySession>) {
        write_session(&self.path, session.as_ref());
        *self.session.lock().unwrap() = session;
    }
}

fn read_session(path: &PathBuf) -> Option<SpotifySession> {
    let text = std::fs::read_to_string(path).ok()?;
    let session = serde_json::from_str::<SpotifySession>(&text).ok()?;
    session.is_valid().then_some(session)
}

fn write_session(path: &PathBuf, session: Option<&SpotifySession>) {
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    match session {
        Some(session) => {
            if let Ok(text) = serde_json::to_vec_pretty(session) {
                let _ = std::fs::write(path, text);
            }
        }
        None => {
            let _ = std::fs::remove_file(path);
        }
    }
}

#[tauri::command]
pub fn spotify_auth_get(state: tauri::State<'_, SpotifyState>) -> Option<SpotifySession> {
    state.session.lock().unwrap().clone()
}

#[tauri::command]
pub fn spotify_auth_set(
    state: tauri::State<'_, SpotifyState>,
    next: Option<Value>,
) -> Option<SpotifySession> {
    let session = next
        .and_then(|value| serde_json::from_value::<SpotifySession>(value).ok())
        .filter(SpotifySession::is_valid);
    state.save(session.clone());
    session
}

#[tauri::command]
pub fn spotify_auth_sign_out(state: tauri::State<'_, SpotifyState>) -> bool {
    state.save(None);
    true
}

#[tauri::command]
pub async fn spotify_auth_sign_in(
    state: tauri::State<'_, SpotifyState>,
    client_id: String,
) -> Result<SpotifySession, String> {
    let client_id = client_id.trim().to_string();
    if client_id.is_empty() {
        return Err("A Spotify Client ID is required.".to_string());
    }
    let path = state.path.clone();
    let session = tauri::async_runtime::spawn_blocking(move || authorize(&client_id))
        .await
        .map_err(|err| err.to_string())??;
    write_session(&path, Some(&session));
    *state.session.lock().unwrap() = Some(session.clone());
    Ok(session)
}

fn authorize(client_id: &str) -> Result<SpotifySession, String> {
    let verifier = random_token(32)?;
    let state = random_token(16)?;
    let challenge = base64_url(&Sha256::digest(verifier.as_bytes()));

    let listener = TcpListener::bind(("127.0.0.1", REDIRECT_PORT))
        .map_err(|err| format!("Spotify callback port unavailable: {err}"))?;
    listener
        .set_nonblocking(true)
        .map_err(|err| err.to_string())?;

    let authorize_url = format!(
        "https://accounts.spotify.com/authorize?client_id={}&response_type=code&redirect_uri={}&scope={}&state={}&code_challenge_method=S256&code_challenge={}",
        encode_uri(client_id),
        encode_uri(REDIRECT_URI),
        encode_uri(SCOPES),
        encode_uri(&state),
        encode_uri(&challenge),
    );
    open_browser(&authorize_url)?;

    let deadline = Instant::now() + SIGN_IN_TIMEOUT;
    let mut code: Option<String> = None;
    while Instant::now() < deadline {
        match listener.accept() {
            Ok((mut stream, _)) => {
                if let Some(result) = handle_callback(&mut stream, &state) {
                    code = Some(result?);
                    break;
                }
            }
            Err(err) if err.kind() == std::io::ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(50));
            }
            Err(err) => return Err(err.to_string()),
        }
    }
    let code = code.ok_or_else(|| "Spotify sign-in timed out. Please try again.".to_string())?;

    let client = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|err| err.to_string())?;
    let body = format!(
        "grant_type=authorization_code&code={}&redirect_uri={}&client_id={}&code_verifier={}",
        encode_uri(&code),
        encode_uri(REDIRECT_URI),
        encode_uri(client_id),
        encode_uri(&verifier),
    );
    let response = client
        .post("https://accounts.spotify.com/api/token")
        .header("content-type", "application/x-www-form-urlencoded")
        .body(body)
        .send()
        .map_err(|err| err.to_string())?;
    let status = response.status();
    let data = response
        .json::<Value>()
        .unwrap_or_else(|_| Value::Object(Default::default()));
    let access_token = data.get("access_token").and_then(Value::as_str);
    let refresh_token = data.get("refresh_token").and_then(Value::as_str);
    if !status.is_success() || access_token.is_none() || refresh_token.is_none() {
        let error = data
            .get("error_description")
            .and_then(Value::as_str)
            .or_else(|| data.get("error").and_then(Value::as_str))
            .map(str::to_string)
            .unwrap_or_else(|| format!("HTTP {}", status.as_u16()));
        return Err(format!("Spotify authorization failed: {error}"));
    }
    let expires_in = data
        .get("expires_in")
        .and_then(Value::as_f64)
        .unwrap_or(3600.0);
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|value| value.as_millis() as f64)
        .unwrap_or(0.0);
    Ok(SpotifySession {
        access_token: access_token.unwrap_or_default().to_string(),
        refresh_token: refresh_token.unwrap_or_default().to_string(),
        expires_at: now + expires_in * 1000.0,
        client_id: client_id.to_string(),
        scope: data
            .get("scope")
            .and_then(Value::as_str)
            .map(str::to_string),
    })
}

fn handle_callback(stream: &mut TcpStream, expected_state: &str) -> Option<Result<String, String>> {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let mut buffer = Vec::new();
    let mut chunk = [0u8; 2048];
    while buffer.len() < 16_384 {
        match stream.read(&mut chunk) {
            Ok(0) => break,
            Ok(read) => {
                buffer.extend_from_slice(&chunk[..read]);
                if buffer.windows(4).any(|window| window == b"\r\n\r\n") {
                    break;
                }
            }
            Err(_) => break,
        }
    }
    let request = String::from_utf8_lossy(&buffer);
    let target = request
        .lines()
        .next()
        .and_then(|line| line.split_whitespace().nth(1))
        .unwrap_or("/");
    let (path, query) = target.split_once('?').unwrap_or((target, ""));
    if path != "/callback" {
        let body = "Not found";
        let response = format!(
            "HTTP/1.1 404 Not Found\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            body.len(),
            body
        );
        let _ = stream.write_all(response.as_bytes());
        return None;
    }

    let body = "<!doctype html><html><body style='font-family:sans-serif;background:#121212;color:#fff;display:grid;place-items:center;height:100vh;margin:0'><div><h1>Connecté à Spotify</h1><p>Tu peux fermer cette page et revenir sur GearMusic.</p></div></body></html>";
    let response = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        body.len(),
        body
    );
    let _ = stream.write_all(response.as_bytes());

    let params = parse_query(query);
    if let Some(error) = params.iter().find(|(key, _)| key == "error") {
        return Some(Err(format!("Spotify sign-in was refused: {}", error.1)));
    }
    if params
        .iter()
        .find(|(key, _)| key == "state")
        .map(|(_, value)| value.as_str())
        != Some(expected_state)
    {
        return Some(Err(
            "Spotify sign-in check failed, please retry.".to_string()
        ));
    }
    match params.into_iter().find(|(key, _)| key == "code") {
        Some((_, code)) => Some(Ok(code)),
        None => Some(Err("Spotify sign-in returned no code.".to_string())),
    }
}

fn parse_query(query: &str) -> Vec<(String, String)> {
    query
        .split('&')
        .filter(|part| !part.is_empty())
        .filter_map(|part| {
            let (key, value) = part.split_once('=').unwrap_or((part, ""));
            Some((decode_uri(key), decode_uri(value)))
        })
        .collect()
}

fn random_token(bytes: usize) -> Result<String, String> {
    let mut buffer = vec![0u8; bytes];
    getrandom::fill(&mut buffer).map_err(|err| err.to_string())?;
    Ok(base64_url(&buffer))
}

fn base64_url(bytes: &[u8]) -> String {
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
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

fn decode_uri(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut decoded = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        match bytes[index] {
            b'+' => {
                decoded.push(b' ');
                index += 1;
            }
            b'%' if index + 2 < bytes.len() => {
                let hex = std::str::from_utf8(&bytes[index + 1..index + 3]).unwrap_or("");
                if let Ok(byte) = u8::from_str_radix(hex, 16) {
                    decoded.push(byte);
                    index += 3;
                } else {
                    decoded.push(bytes[index]);
                    index += 1;
                }
            }
            byte => {
                decoded.push(byte);
                index += 1;
            }
        }
    }
    String::from_utf8_lossy(&decoded).to_string()
}

fn open_browser(url: &str) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("cmd")
            .args(["/C", "start", "", url])
            .creation_flags(0x08000000)
            .spawn()
            .map(|_| ())
            .map_err(|err| err.to_string())
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(url)
            .spawn()
            .map(|_| ())
            .map_err(|err| err.to_string())
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(url)
            .spawn()
            .map(|_| ())
            .map_err(|err| err.to_string())
    }
}
