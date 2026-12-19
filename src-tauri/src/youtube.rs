use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::Value;
use tauri::{AppHandle, Manager, WebviewWindow};
use tokio::sync::{oneshot, Notify};
use webview2_com::Microsoft::Web::WebView2::Win32::{
    ICoreWebView2, COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
};
use webview2_com::{take_pwstr, WebMessageReceivedEventHandler, WebResourceRequestedEventHandler};
use windows::core::{HSTRING, PWSTR};

const APP_USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) @liner/client/0.2.12 Chrome/158.0.0.0 Electron/44.9.3 Safari/537.36";
const WORKER_LABEL: &str = "youtube-worker";
const WORKER_URL: &str = "https://www.youtube.com/robots.txt";
const WORKER_READY_TIMEOUT: Duration = Duration::from_secs(30);
const WORKER_REQUEST_TIMEOUT: Duration = Duration::from_secs(120);

/// Shared state between the Tauri commands and the WebView2 message callback.
struct WorkerShared {
    ready: AtomicBool,
    ready_notify: Notify,
    pending: Mutex<HashMap<u64, oneshot::Sender<Result<Value, String>>>>,
}

struct Worker {
    window: WebviewWindow,
    shared: Arc<WorkerShared>,
    next_id: AtomicU64,
}

pub struct YoutubeWorkerState {
    worker: tokio::sync::Mutex<Option<Arc<Worker>>>,
}

impl YoutubeWorkerState {
    pub fn new() -> Self {
        Self {
            worker: tokio::sync::Mutex::new(None),
        }
    }
}

impl Default for YoutubeWorkerState {
    fn default() -> Self {
        Self::new()
    }
}

/// Returns the hidden worker bundle embedded in the app assets, or the file
/// produced by `pnpm build:worker` when running against the dev server.
fn worker_script(app: &AppHandle) -> Result<String, String> {
    if let Some(asset) = app.asset_resolver().get("youtube-worker.js".into()) {
        return String::from_utf8(asset.bytes)
            .map_err(|error| format!("YouTube worker bundle is not UTF-8: {error}"));
    }
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("dist")
        .join("youtube-worker.js");
    std::fs::read_to_string(&path).map_err(|error| {
        format!(
            "YouTube worker bundle is missing ({}): {error}. Run pnpm build:worker.",
            path.display()
        )
    })
}

async fn run_on_main<T, F>(app: &AppHandle, f: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce(&AppHandle) -> T + Send + 'static,
{
    let (tx, rx) = oneshot::channel();
    let handle = app.clone();
    app.run_on_main_thread(move || {
        let _ = tx.send(f(&handle));
    })
    .map_err(|error| format!("YouTube worker main-thread dispatch failed: {error}"))?;
    rx.await
        .map_err(|_| "YouTube worker main-thread dispatch was cancelled".to_string())
}

fn add_resource_overrides(core: &ICoreWebView2) {
    let handler = WebResourceRequestedEventHandler::create(Box::new(move |_sender, args| unsafe {
        if let Some(args) = args {
            let request = args.Request()?;
            let headers = request.Headers()?;

            let mut ua_raw = PWSTR::null();
            let user_agent = if headers
                .GetHeader(&HSTRING::from("x-liner-user-agent"), &mut ua_raw)
                .is_ok()
            {
                Some(take_pwstr(ua_raw))
            } else {
                None
            };

            if let Some(user_agent) = user_agent.filter(|value| !value.is_empty()) {
                headers.SetHeader(
                    &HSTRING::from("User-Agent"),
                    &HSTRING::from(user_agent.as_str()),
                )?;
                let _ = headers.RemoveHeader(&HSTRING::from("x-liner-user-agent"));
            }
        }
        Ok(())
    }));
    let mut token = 0i64;
    unsafe {
        for filter in [
            "https://*.youtube.com/*",
            "https://youtube.com/*",
            "https://*.googlevideo.com/*",
            "https://music.apple.com/*",
            "https://amp-api.music.apple.com/*",
        ] {
            let _ = core.AddWebResourceRequestedFilter(
                &HSTRING::from(filter),
                COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
            );
        }
        let _ = core.add_WebResourceRequested(&handler, &mut token);
    }
}

/// Electron swapped the user agent for renderer requests in the main process.
/// WebView2 does the same for the visible app.
pub fn install_request_overrides(window: &WebviewWindow) {
    let _ = window.with_webview(|webview| {
        let controller = webview.controller();
        if let Ok(core) = unsafe { controller.CoreWebView2() } {
            add_resource_overrides(&core);
        }
    });
}

fn install_worker_hooks(window: &WebviewWindow, shared: Arc<WorkerShared>) {
    let _ = window.with_webview(move |webview| {
        let controller = webview.controller();
        let core = match unsafe { controller.CoreWebView2() } {
            Ok(core) => core,
            Err(_) => return,
        };

        let message_handler =
            WebMessageReceivedEventHandler::create(Box::new(move |sender, args| {
                unsafe {
                    if let Some(args) = args {
                        let mut raw = PWSTR::null();
                        if args.TryGetWebMessageAsString(&mut raw).is_ok() {
                            let text = take_pwstr(raw);
                            handle_worker_message(&shared, &text, sender);
                        }
                    }
                }
                Ok(())
            }));
        let mut message_token = 0i64;
        unsafe {
            let _ = core.add_WebMessageReceived(&message_handler, &mut message_token);
        }

        // The TV endpoints are fetched from this page, but they must be sent
        // with the Cobalt user agent. Fetch cannot set User-Agent directly, so
        // the worker marks those requests with x-liner-user-agent and the
        // header is swapped here. Same-origin requests need no origin rewrite.
        add_resource_overrides(&core);
    });
}

fn handle_worker_message(
    shared: &WorkerShared,
    text: &str,
    sender: Option<webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2>,
) {
    let value: Value = match serde_json::from_str(text) {
        Ok(value) => value,
        Err(_) => return,
    };

    if value.get("type").and_then(Value::as_str) == Some("ready") {
        shared.ready.store(true, Ordering::Release);
        shared.ready_notify.notify_one();
        if let Some(sender) = sender {
            unsafe {
                let _ = sender.PostWebMessageAsJson(&HSTRING::from("{\"type\":\"ack\"}"));
            }
        }
        return;
    }

    let Some(id) = value.get("id").and_then(Value::as_u64) else {
        return;
    };
    let Some(sender) = shared
        .pending
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .remove(&id)
    else {
        return;
    };
    let ok = value.get("ok").and_then(Value::as_bool).unwrap_or(false);
    let result = if ok {
        Ok(value.get("value").cloned().unwrap_or(Value::Null))
    } else {
        Err(value
            .get("error")
            .and_then(Value::as_str)
            .unwrap_or("YouTube worker failed")
            .to_string())
    };
    let _ = sender.send(result);
}

async fn wait_ready(shared: &WorkerShared) -> Result<(), String> {
    if shared.ready.load(Ordering::Acquire) {
        return Ok(());
    }
    let notified = shared.ready_notify.notified();
    match tokio::time::timeout(WORKER_READY_TIMEOUT, notified).await {
        Ok(()) => Ok(()),
        Err(_) => Err("YouTube worker did not load youtube.com in time".into()),
    }
}

async fn post_json(window: &WebviewWindow, message: &Value) -> Result<(), String> {
    let text = serde_json::to_string(message)
        .map_err(|error| format!("YouTube worker message failed: {error}"))?;
    let (tx, rx) = oneshot::channel();
    window
        .with_webview(move |webview| {
            let result = (|| -> windows::core::Result<()> {
                let core = unsafe { webview.controller().CoreWebView2()? };
                unsafe {
                    core.PostWebMessageAsJson(&HSTRING::from(text.as_str()))?;
                }
                Ok(())
            })();
            let _ = tx.send(result.map_err(|error| error.to_string()));
        })
        .map_err(|error| format!("YouTube worker unavailable: {error}"))?;
    match tokio::time::timeout(Duration::from_secs(10), rx).await {
        Ok(Ok(Ok(()))) => Ok(()),
        Ok(Ok(Err(error))) => Err(format!("YouTube worker message failed: {error}")),
        Ok(Err(_)) => Err("YouTube worker message channel closed".into()),
        Err(_) => Err("YouTube worker did not accept the message".into()),
    }
}

async fn create_worker(app: &AppHandle) -> Result<Worker, String> {
    let script = worker_script(app)?;
    let shared = Arc::new(WorkerShared {
        ready: AtomicBool::new(false),
        ready_notify: Notify::new(),
        pending: Mutex::new(HashMap::new()),
    });
    let handler_shared = shared.clone();

    let window = run_on_main(app, move |app| {
        let url = WORKER_URL
            .parse()
            .map_err(|error| format!("invalid YouTube worker URL: {error}"))?;
        let mut builder =
            tauri::WebviewWindowBuilder::new(app, WORKER_LABEL, tauri::WebviewUrl::External(url))
                .title("GearMusic YouTube")
                .visible(false)
                .skip_taskbar(true)
                .user_agent(APP_USER_AGENT)
                .initialization_script(script);
        if let Some(args) = crate::main_browser_args(app) {
            builder = builder.additional_browser_args(&args);
        }
        let window = builder
            .build()
            .map_err(|error| format!("YouTube worker window failed: {error}"))?;
        // WebView2 can show the host window while it creates the controller even
        // when the builder asked for a hidden window. Hide it again explicitly
        // so this worker never appears on screen or in the taskbar.
        let _ = window.set_skip_taskbar(true);
        let _ = window.hide();
        install_worker_hooks(&window, handler_shared);
        Ok::<WebviewWindow, String>(window)
    })
    .await??;

    if let Err(error) = wait_ready(&shared).await {
        let _ = window.destroy();
        return Err(error);
    }

    Ok(Worker {
        window,
        shared,
        next_id: AtomicU64::new(1),
    })
}

async fn worker(app: &AppHandle) -> Result<Arc<Worker>, String> {
    let state = app.state::<YoutubeWorkerState>();
    let mut guard = state.worker.lock().await;
    if let Some(worker) = guard.as_ref() {
        return Ok(worker.clone());
    }
    let worker = Arc::new(create_worker(app).await?);
    *guard = Some(worker.clone());
    Ok(worker)
}

async fn request(worker: &Worker, method: &str, payload: Value) -> Result<Value, String> {
    wait_ready(&worker.shared).await?;

    let id = worker.next_id.fetch_add(1, Ordering::Relaxed);
    let (tx, rx) = oneshot::channel();
    worker
        .shared
        .pending
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .insert(id, tx);

    let message = serde_json::json!({
        "id": id,
        "method": method,
        "payload": payload,
    });
    if let Err(error) = post_json(&worker.window, &message).await {
        worker
            .shared
            .pending
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .remove(&id);
        return Err(error);
    }

    match tokio::time::timeout(WORKER_REQUEST_TIMEOUT, rx).await {
        Ok(Ok(result)) => result,
        Ok(Err(_)) => Err("YouTube worker stopped responding".into()),
        Err(_) => {
            worker
                .shared
                .pending
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner())
                .remove(&id);
            Err(format!("YouTube worker timed out during {method}"))
        }
    }
}

#[tauri::command]
pub async fn youtube_worker_mint(app: AppHandle, identifier: String) -> Result<Value, String> {
    let worker = worker(&app).await?;
    request(
        &worker,
        "mint",
        serde_json::json!({ "identifier": identifier }),
    )
    .await
}

#[tauri::command]
pub async fn youtube_worker_tv_session(app: AppHandle) -> Result<Value, String> {
    let worker = worker(&app).await?;
    request(&worker, "tv-session", serde_json::json!({})).await
}

#[tauri::command]
pub async fn youtube_worker_eval_player(
    app: AppHandle,
    output: String,
    n: Option<String>,
    sp: Option<String>,
    sig: Option<String>,
) -> Result<Value, String> {
    let worker = worker(&app).await?;
    request(
        &worker,
        "eval-player",
        serde_json::json!({ "output": output, "n": n, "sp": sp, "sig": sig }),
    )
    .await
}

#[tauri::command]
pub async fn youtube_worker_solve_n(
    app: AppHandle,
    player_id: String,
    values: Vec<String>,
) -> Result<Value, String> {
    let worker = worker(&app).await?;
    request(
        &worker,
        "solve-n",
        serde_json::json!({ "playerId": player_id, "values": values }),
    )
    .await
}
