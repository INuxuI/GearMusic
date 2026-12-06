//! One-time import of the Electron IndexedDB cache.
//!
//! Electron and WebView2 keep IndexedDB in separate Chromium profiles, so the
//! lyrics/track cache and the offline audio blobs would otherwise be lost when
//! the user moves to the Tauri build. A one-time Electron harness dumps the
//! records to `<userData>/migration/idb`; the renderer fetches them through the
//! `gm-migration` protocol (raw IPC responses are blocked by the webview's
//! disabled-origin setup), writes them into its database and then removes the
//! dump.

use std::path::{Path, PathBuf};
use tauri::http::{header, Response, StatusCode};
use tauri::{AppHandle, Runtime, UriSchemeContext};

pub const MIGRATION_SCHEME: &str = "gm-migration";

fn migration_root<R: Runtime>(app: &AppHandle<R>) -> PathBuf {
    crate::data_root(app).join("migration").join("idb")
}

fn safe_blob_path(root: &Path, file: &str) -> Option<PathBuf> {
    if file.is_empty()
        || file.contains('/')
        || file.contains('\\')
        || file.contains("..")
        || !file.ends_with(".bin")
    {
        return None;
    }
    Some(root.join("blobs").join(file))
}

fn text_response(status: StatusCode, body: &str) -> Response<Vec<u8>> {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(header::CACHE_CONTROL, "no-store")
        .body(body.as_bytes().to_vec())
        .unwrap_or_else(|_| Response::new(Vec::new()))
}

pub fn protocol<R: Runtime>(
    ctx: UriSchemeContext<'_, R>,
    request: tauri::http::Request<Vec<u8>>,
) -> Response<Vec<u8>> {
    let root = migration_root(ctx.app_handle());
    let path = request.uri().path().trim_start_matches('/');

    if path == "manifest.json" {
        return match std::fs::read(root.join("manifest.json")) {
            Ok(bytes) => Response::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                .header(header::CACHE_CONTROL, "no-store")
                .body(bytes)
                .unwrap_or_else(|_| Response::new(Vec::new())),
            Err(_) => text_response(StatusCode::NOT_FOUND, "not found"),
        };
    }

    if let Some(file) = path.strip_prefix("blobs/") {
        return match safe_blob_path(&root, file).and_then(|path| std::fs::read(path).ok()) {
            Some(bytes) => Response::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, "application/octet-stream")
                .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                .header(header::CACHE_CONTROL, "no-store")
                .body(bytes)
                .unwrap_or_else(|_| Response::new(Vec::new())),
            None => text_response(StatusCode::NOT_FOUND, "not found"),
        };
    }

    text_response(StatusCode::NOT_FOUND, "not found")
}

#[tauri::command]
pub fn migration_idb_finish(app: AppHandle) {
    let root = migration_root(&app);
    let _ = std::fs::remove_dir_all(root);
}
