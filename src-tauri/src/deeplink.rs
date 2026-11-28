//! `liner://` deep links, mirroring the Electron main process.
//!
//! Share links bounce from link.tryliner.fun to `liner://<type>?id=<token>`.
//! The allowlist is intentionally strict: fixed entity types and opaque catalog
//! tokens only, exactly like the link server and the Electron parser.

use serde::Serialize;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State, Url};

const DEEPLINK_SCHEME: &str = "liner";
pub const DEEPLINK_EVENT: &str = "liner://deeplink";

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeeplinkTarget {
    #[serde(rename = "type")]
    kind: String,
    id: String,
}

#[derive(Default)]
struct Inner {
    ready: bool,
    pending: Option<DeeplinkTarget>,
}

#[derive(Default)]
pub struct DeeplinkState {
    inner: Mutex<Inner>,
}

impl DeeplinkState {
    pub fn new(pending: Option<DeeplinkTarget>) -> Self {
        Self {
            inner: Mutex::new(Inner {
                ready: false,
                pending,
            }),
        }
    }
}

fn is_safe_char(value: char) -> bool {
    value.is_ascii_alphanumeric() || value == '_' || value == '-'
}

fn is_safe_token(value: &str) -> bool {
    !value.is_empty() && value.chars().all(is_safe_char)
}

fn is_artist_id(value: &str) -> bool {
    let chars: Vec<char> = value.chars().collect();
    let len = chars.len();
    if len == 0 || len > 160 {
        return false;
    }
    if chars
        .iter()
        .any(|value| value.is_control() || *value == '/' || *value == '\\')
    {
        return false;
    }
    let all_safe = chars.iter().all(|value| is_safe_char(*value));
    if all_safe && len <= 22 {
        return true;
    }
    if len == 24 && value.starts_with("UC") && chars[2..].iter().all(|value| is_safe_char(*value)) {
        return true;
    }
    // Display-name fallback: bounded, free of control characters and slashes,
    // and must contain at least one non-token character.
    !all_safe
}

fn is_album_id(value: &str) -> bool {
    value.starts_with("MPRE")
        && value.len() >= 8
        && value.len() <= 68
        && value[4..].chars().count() >= 4
        && value[4..].chars().all(is_safe_char)
}

fn is_playlist_id(value: &str) -> bool {
    value.len() >= 8 && value.len() <= 64 && is_safe_token(value)
}

fn is_track_id(value: &str) -> bool {
    value.len() == 11 && is_safe_token(value)
}

pub fn parse_deeplink(raw: &str) -> Option<DeeplinkTarget> {
    let url = Url::parse(raw).ok()?;
    if url.scheme() != DEEPLINK_SCHEME {
        return None;
    }
    let kind = url.host_str()?.to_ascii_lowercase();
    let ids: Vec<String> = url
        .query_pairs()
        .filter(|(key, _)| key == "id")
        .map(|(_, value)| value.into_owned())
        .collect();
    // Exactly one id parameter, extras rejected so ?id=a&id=b cannot pick one.
    if ids.len() != 1 {
        return None;
    }
    let id = &ids[0];
    let valid = match kind.as_str() {
        "artist" => is_artist_id(id),
        "album" => is_album_id(id),
        "playlist" => is_playlist_id(id),
        "track" => is_track_id(id),
        _ => false,
    };
    if !valid {
        return None;
    }
    Some(DeeplinkTarget {
        kind,
        id: id.clone(),
    })
}

pub fn find_deeplink_arg<I: IntoIterator<Item = String>>(args: I) -> Option<String> {
    args.into_iter().find(|arg| arg.starts_with("liner://"))
}

fn store(app: &AppHandle, target: DeeplinkTarget) {
    let state = app.state::<DeeplinkState>();
    let mut inner = state.inner.lock().unwrap();
    inner.pending = Some(target);
}

pub fn deliver(app: &AppHandle, target: DeeplinkTarget) {
    let state = app.state::<DeeplinkState>();
    let ready = {
        let mut inner = state.inner.lock().unwrap();
        if inner.ready {
            true
        } else {
            inner.pending = Some(target.clone());
            false
        }
    };
    if ready {
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.emit(DEEPLINK_EVENT, &target);
            return;
        }
        store(app, target);
    }
}

/// Cold-start link arrives before the window exists: parse it before the app
/// builder creates the config window, so the renderer's first
/// `deeplink_take_pending` cannot race the setup hook.
pub fn startup_target() -> Option<DeeplinkTarget> {
    find_deeplink_arg(std::env::args()).and_then(|raw| parse_deeplink(&raw))
}

/// A second `liner.exe` launch handed its argv over through the single-instance
/// plugin. Focus the running window and deliver the link to its renderer.
pub fn handle_second_instance(app: &AppHandle, argv: &[String]) {
    if let Some(window) = app.get_webview_window("main") {
        if window.is_minimized().unwrap_or(false) {
            let _ = window.unminimize();
        }
        let _ = window.show();
        let _ = window.set_focus();
    }
    if let Some(target) =
        find_deeplink_arg(argv.iter().cloned()).and_then(|raw| parse_deeplink(&raw))
    {
        deliver(app, target);
    }
}

#[tauri::command]
pub fn deeplink_take_pending(state: State<'_, DeeplinkState>) -> Option<DeeplinkTarget> {
    let mut inner = state.inner.lock().unwrap();
    inner.ready = true;
    inner.pending.take()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_valid_targets() {
        assert_eq!(
            parse_deeplink("liner://track?id=f3DoKx_R1_s").map(|target| (target.kind, target.id)),
            Some(("track".into(), "f3DoKx_R1_s".into()))
        );
        assert_eq!(
            parse_deeplink("liner://album?id=MPREb_xCxkOKReFZv").map(|target| target.kind),
            Some("album".into())
        );
        assert_eq!(
            parse_deeplink("liner://playlist?id=PL1234567890").map(|target| target.kind),
            Some("playlist".into())
        );
        assert_eq!(
            parse_deeplink("liner://artist?id=UCabcdefghijklmnopqrstuv").map(|target| target.kind),
            Some("artist".into())
        );
        assert_eq!(
            parse_deeplink("liner://artist?id=Some%20Artist").map(|target| target.id),
            Some("Some Artist".into())
        );
    }

    #[test]
    fn rejects_invalid_targets() {
        assert!(parse_deeplink("https://track?id=f3DoKx_R1_s").is_none());
        assert!(parse_deeplink("liner://unknown?id=f3DoKx_R1_s").is_none());
        assert!(parse_deeplink("liner://track?id=short").is_none());
        assert!(parse_deeplink("liner://track?id=f3DoKx_R1_s&id=aaaaaaaaaaa").is_none());
        assert!(parse_deeplink("liner://album?id=MPRE").is_none());
        assert!(parse_deeplink("liner://artist?id=../../evil").is_none());
        assert!(parse_deeplink("liner://playlist?id=short").is_none());
    }

    #[test]
    fn finds_argument_anywhere() {
        let args = vec![
            "liner.exe".to_string(),
            "--flag".to_string(),
            "liner://track?id=f3DoKx_R1_s".to_string(),
        ];
        assert_eq!(
            find_deeplink_arg(args).as_deref(),
            Some("liner://track?id=f3DoKx_R1_s")
        );
    }
}
