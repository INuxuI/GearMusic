use crate::LibraryState;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::PathBuf;
use tauri::http::{header, Request, Response, StatusCode};
use tauri::{AppHandle, Manager, Runtime};

pub const SCHEME: &str = "gearmusic-local";

/// Tauri's custom protocol responder takes a fully buffered body, so every
/// response is bounded to keep a large local track or a `Range: bytes=0-`
/// request from allocating the whole file in RAM at once. Clients continue
/// with the next range using the `Content-Range` header.
const MAX_RESPONSE_BYTES: u64 = 16 * 1024 * 1024;

const PROD_ORIGINS: &[&str] = &[
    "http://tauri.localhost",
    "https://tauri.localhost",
    "tauri://localhost",
    "http://gearmusic-local.localhost",
    "https://gearmusic-local.localhost",
];

fn allowed_origin(origin: &str) -> bool {
    if PROD_ORIGINS.contains(&origin) {
        return true;
    }
    cfg!(debug_assertions) && matches!(origin, "http://localhost:5173" | "http://127.0.0.1:5173")
}

fn parse_range(value: Option<&str>, size: u64) -> Option<(u64, u64)> {
    let spec = value?.strip_prefix("bytes=")?;
    let (start, end) = spec.split_once('-')?;
    if start.is_empty() && end.is_empty() {
        return None;
    }
    let (start, end) = if start.is_empty() {
        let suffix: u64 = end.parse().ok()?;
        if suffix == 0 {
            return None;
        }
        (size.saturating_sub(suffix), size.saturating_sub(1))
    } else {
        let start: u64 = start.parse().ok()?;
        let end = if end.is_empty() {
            size.saturating_sub(1)
        } else {
            end.parse::<u64>().ok()?.min(size.saturating_sub(1))
        };
        (start, end)
    };
    if size == 0 || start > end || start >= size {
        return None;
    }
    Some((start, end))
}

fn capped_end(start: u64, end: u64) -> u64 {
    end.min(start.saturating_add(MAX_RESPONSE_BYTES - 1))
}

fn empty(
    status: StatusCode,
    origin: Option<&str>,
    extra: &[(&str, String)],
) -> Response<Vec<u8>> {
    let mut builder = Response::builder()
        .status(status)
        .header(header::ACCESS_CONTROL_ALLOW_HEADERS, "range")
        .header(
            header::ACCESS_CONTROL_EXPOSE_HEADERS,
            "content-range, content-length, accept-ranges",
        )
        .header(header::VARY, "Origin");
    if let Some(origin) = origin {
        builder = builder.header(header::ACCESS_CONTROL_ALLOW_ORIGIN, origin);
    }
    for (name, value) in extra {
        builder = builder.header(*name, value);
    }
    builder
        .body(Vec::new())
        .unwrap_or_else(|_| Response::new(Vec::new()))
}

fn locate<R: Runtime>(
    app: &AppHandle<R>,
    kind: &str,
    id: &str,
) -> Option<(PathBuf, Option<String>)> {
    let state = app.state::<LibraryState>();
    match kind {
        "audio" | "cover" => state.local.locate(kind, id),
        "saved-audio" => state.saved.locate("audio", id),
        "saved-cover" => state.saved.locate("cover", id),
        _ => None,
    }
}

fn respond<R: Runtime>(app: &AppHandle<R>, request: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    let origin = request
        .headers()
        .get(header::ORIGIN)
        .and_then(|value| value.to_str().ok())
        .filter(|value| allowed_origin(value));

    if request.method() == tauri::http::Method::OPTIONS {
        return empty(StatusCode::NO_CONTENT, origin, &[]);
    }
    let uri = request.uri();
    let path = uri.path().trim_start_matches('/');
    let mut segments = path.split('/').filter(|segment| !segment.is_empty());
    let first = segments.next().unwrap_or_default();
    let second = segments.next().unwrap_or_default();
    let (kind, id) = if second.is_empty() {
        (uri.host().unwrap_or_default(), first)
    } else {
        (first, second)
    };
    let Some((file_path, mime)) = locate(app, kind, id) else {
        return empty(StatusCode::NOT_FOUND, origin, &[]);
    };
    let mime = mime
        .or_else(|| {
            crate::storage::image_mime_for_extension(&crate::storage::file_extension(&file_path))
                .map(|value| value.to_string())
        })
        .unwrap_or_else(|| "application/octet-stream".to_string());
    let Ok(mut file) = File::open(&file_path) else {
        return empty(StatusCode::NOT_FOUND, origin, &[]);
    };
    let Ok(meta) = file.metadata() else {
        return empty(StatusCode::NOT_FOUND, origin, &[]);
    };
    let size = meta.len();
    let range_header = request
        .headers()
        .get(header::RANGE)
        .and_then(|value| value.to_str().ok());
    let range = parse_range(range_header, size);
    if range_header.is_some() && range.is_none() {
        return empty(
            StatusCode::RANGE_NOT_SATISFIABLE,
            origin,
            &[("content-range", format!("bytes */{size}"))],
        );
    }
    let (mut status, start, end) = match range {
        Some((start, end)) => (StatusCode::PARTIAL_CONTENT, start, capped_end(start, end)),
        None if size > 0 => (
            StatusCode::OK,
            0,
            capped_end(0, size.saturating_sub(1)),
        ),
        None => (StatusCode::OK, 0, 0),
    };
    let length = if size == 0 { 0 } else { end - start + 1 };
    let partial = size > 0 && (range_header.is_some() || end != size - 1);
    if partial {
        status = StatusCode::PARTIAL_CONTENT;
    }
    if request.method() != tauri::http::Method::HEAD {
        if length > 0 && file.seek(SeekFrom::Start(start)).is_err() {
            return empty(StatusCode::NOT_FOUND, origin, &[]);
        }
        let mut body = vec![0u8; length as usize];
        if length > 0 && file.read_exact(&mut body).is_err() {
            return empty(StatusCode::NOT_FOUND, origin, &[]);
        }
        let mut builder = Response::builder()
            .status(status)
            .header(header::CONTENT_TYPE, mime)
            .header(header::CONTENT_LENGTH, length.to_string())
            .header(header::ACCEPT_RANGES, "bytes")
            .header(header::CACHE_CONTROL, "no-cache")
            .header(header::ACCESS_CONTROL_ALLOW_HEADERS, "range")
            .header(
                header::ACCESS_CONTROL_EXPOSE_HEADERS,
                "content-range, content-length, accept-ranges",
            )
            .header(header::VARY, "Origin");
        if let Some(origin) = origin {
            builder = builder.header(header::ACCESS_CONTROL_ALLOW_ORIGIN, origin);
        }
        if partial {
            builder = builder.header(
                header::CONTENT_RANGE,
                format!("bytes {start}-{end}/{size}"),
            );
        }
        return builder
            .body(body)
            .unwrap_or_else(|_| empty(StatusCode::INTERNAL_SERVER_ERROR, origin, &[]));
    }

    let mut builder = Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, mime)
        .header(header::CONTENT_LENGTH, length.to_string())
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CACHE_CONTROL, "no-cache")
        .header(header::VARY, "Origin");
    if let Some(origin) = origin {
        builder = builder.header(header::ACCESS_CONTROL_ALLOW_ORIGIN, origin);
    }
    if partial {
        builder = builder.header(
            header::CONTENT_RANGE,
            format!("bytes {start}-{end}/{size}"),
        );
    }
    builder
        .body(Vec::new())
        .unwrap_or_else(|_| empty(StatusCode::INTERNAL_SERVER_ERROR, origin, &[]))
}

pub fn register<R: Runtime>(builder: tauri::Builder<R>) -> tauri::Builder<R> {
    builder.register_asynchronous_uri_scheme_protocol(SCHEME, |context, request, responder| {
        let app = context.app_handle().clone();
        tauri::async_runtime::spawn(async move {
            responder.respond(respond(&app, &request));
        });
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_valid_ranges() {
        assert_eq!(parse_range(None, 100), None);
        assert_eq!(parse_range(Some("bytes=0-"), 100), Some((0, 99)));
        assert_eq!(parse_range(Some("bytes=10-19"), 100), Some((10, 19)));
        assert_eq!(parse_range(Some("bytes=90-500"), 100), Some((90, 99)));
        assert_eq!(parse_range(Some("bytes=-10"), 100), Some((90, 99)));
        assert_eq!(parse_range(Some("bytes=-500"), 100), Some((0, 99)));
    }

    #[test]
    fn rejects_invalid_ranges() {
        assert_eq!(parse_range(Some("bytes=-0"), 100), None);
        assert_eq!(parse_range(Some("bytes=100-"), 100), None);
        assert_eq!(parse_range(Some("bytes=20-10"), 100), None);
        assert_eq!(parse_range(Some("bytes=0-1,3-4"), 100), None);
        assert_eq!(parse_range(Some("items=0-10"), 100), None);
        assert_eq!(parse_range(Some("bytes=0-"), 0), None);
    }

    #[test]
    fn caps_the_buffered_body() {
        assert_eq!(capped_end(0, 10), 10);
        assert_eq!(
            capped_end(0, u64::MAX),
            MAX_RESPONSE_BYTES - 1
        );
        assert_eq!(
            capped_end(MAX_RESPONSE_BYTES, MAX_RESPONSE_BYTES + 100),
            MAX_RESPONSE_BYTES + 100
        );
        assert_eq!(
            capped_end(MAX_RESPONSE_BYTES, MAX_RESPONSE_BYTES * 2 + 500),
            MAX_RESPONSE_BYTES * 2 - 1
        );
    }

    #[test]
    fn only_allows_app_origins() {
        assert!(allowed_origin("http://tauri.localhost"));
        assert!(allowed_origin("tauri://localhost"));
        assert!(!allowed_origin("https://evil.example"));
        assert!(!allowed_origin("null"));
        assert!(!allowed_origin("http://localhost:3000"));
        // Debug builds allow the Vite dev server; release builds must not.
        assert_eq!(
            allowed_origin("http://localhost:5173"),
            cfg!(debug_assertions)
        );
    }
}
