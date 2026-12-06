use crate::LibraryState;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::PathBuf;
use tauri::http::{header, Request, Response, StatusCode};
use tauri::{AppHandle, Manager, Runtime};

pub const SCHEME: &str = "gearmusic-local";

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

fn empty(status: StatusCode) -> Response<Vec<u8>> {
    Response::builder()
        .status(status)
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(header::ACCESS_CONTROL_ALLOW_HEADERS, "range")
        .header(
            header::ACCESS_CONTROL_EXPOSE_HEADERS,
            "content-range, content-length, accept-ranges",
        )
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
    if request.method() == tauri::http::Method::OPTIONS {
        return empty(StatusCode::NO_CONTENT);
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
        return empty(StatusCode::NOT_FOUND);
    };
    let mime = mime
        .or_else(|| {
            crate::storage::image_mime_for_extension(&crate::storage::file_extension(&file_path))
                .map(|value| value.to_string())
        })
        .unwrap_or_else(|| "application/octet-stream".to_string());
    let Ok(mut file) = File::open(&file_path) else {
        return empty(StatusCode::NOT_FOUND);
    };
    let Ok(meta) = file.metadata() else {
        return empty(StatusCode::NOT_FOUND);
    };
    let size = meta.len();
    let range_header = request
        .headers()
        .get(header::RANGE)
        .and_then(|value| value.to_str().ok());
    let range = parse_range(range_header, size);
    let (status, start, length) = match range {
        Some((start, end)) => (StatusCode::PARTIAL_CONTENT, start, end - start + 1),
        None => (StatusCode::OK, 0, size),
    };
    if file.seek(SeekFrom::Start(start)).is_err() {
        return empty(StatusCode::NOT_FOUND);
    }
    let mut body = vec![0u8; length as usize];
    if file.read_exact(&mut body).is_err() {
        return empty(StatusCode::NOT_FOUND);
    }
    let mut builder = Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, mime)
        .header(header::CONTENT_LENGTH, length.to_string())
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CACHE_CONTROL, "no-cache")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(header::ACCESS_CONTROL_ALLOW_HEADERS, "range")
        .header(
            header::ACCESS_CONTROL_EXPOSE_HEADERS,
            "content-range, content-length, accept-ranges",
        );
    if let Some((start, end)) = range {
        builder = builder.header(header::CONTENT_RANGE, format!("bytes {start}-{end}/{size}"));
    }
    builder
        .body(body)
        .unwrap_or_else(|_| empty(StatusCode::INTERNAL_SERVER_ERROR))
}

pub fn register<R: Runtime>(builder: tauri::Builder<R>) -> tauri::Builder<R> {
    builder.register_asynchronous_uri_scheme_protocol(SCHEME, |context, request, responder| {
        let app = context.app_handle().clone();
        tauri::async_runtime::spawn(async move {
            responder.respond(respond(&app, &request));
        });
    })
}
