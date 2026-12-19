use base64::Engine as _;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, AtomicIsize, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};

mod apple_music;
mod auth_session;
mod deeplink;
mod discord;
mod local_tracks;
mod migration;
mod netdiag;
mod overlay;
mod protocol;
mod safe_storage;
mod saved_tracks;
mod spotify;
mod storage;
mod tray;
mod updater;
mod youtube;

use local_tracks::{LocalImportResult, LocalLibrary, LocalLibraryUsage, LocalTrackRecord};
use saved_tracks::{
    SavedLibrary, SavedLibraryUsage, SavedTrackRecord, SavedTrackWire, SavedTracksPartUsage,
};

/// Electron's `app.setLoginItemSettings` writes the Run value with this name.
/// Reusing it keeps the user's "open at login" setting across the port.
#[cfg(target_os = "windows")]
const LOGIN_RUN_VALUE: &str = "electron.app.GearMusic";

pub struct LibraryState {
    pub local: Arc<LocalLibrary>,
    pub saved: Arc<SavedLibrary>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct WindowStatePayload {
    is_maximized: bool,
    is_full_screen: bool,
    is_visible: bool,
    is_focused: bool,
}

#[derive(Clone, Serialize, Deserialize)]
struct Bounds {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CacheStats {
    cache_size: u64,
    http_cache_size: u64,
    code_cache_size: u64,
    service_worker_size: u64,
    indexed_db_size: u64,
    local_storage_size: u64,
    blob_storage_size: u64,
    cache_path: String,
}

fn to_err(err: impl std::fmt::Display) -> String {
    err.to_string()
}

/// Tao caches the minimized flag and can keep reporting `false` after a
/// programmatic minimize. The HWND is cached once at startup because calling
/// `hwnd()` again while the window is minimized can block the monitor thread.
#[cfg(target_os = "windows")]
fn window_is_minimized(hwnd: Option<isize>, _window: &tauri::WebviewWindow) -> bool {
    #[link(name = "user32")]
    extern "system" {
        fn IsIconic(hwnd: *mut std::ffi::c_void) -> i32;
        fn GetAncestor(hwnd: *mut std::ffi::c_void, flags: u32) -> *mut std::ffi::c_void;
    }
    const GA_ROOT: u32 = 2;
    match hwnd {
        Some(hwnd) => unsafe {
            // `hwnd()` can be the webview child; IsIconic only means anything
            // for the top-level window that Windows actually minimizes.
            let hwnd = hwnd as *mut std::ffi::c_void;
            let root = GetAncestor(hwnd, GA_ROOT);
            let target = if root.is_null() { hwnd } else { root };
            IsIconic(target) != 0
        },
        None => _window.is_minimized().unwrap_or(false),
    }
}

#[cfg(not(target_os = "windows"))]
fn window_is_minimized(_hwnd: Option<isize>, window: &tauri::WebviewWindow) -> bool {
    window.is_minimized().unwrap_or(false)
}

/// Root for every file the app owns (local tracks, saved tracks, sessions,
/// overlay settings). It matches the Electron build's `userData` folder so an
/// existing install keeps its library instead of starting from scratch.
fn data_root<R: tauri::Runtime>(app: &AppHandle<R>) -> std::path::PathBuf {
    if let Ok(dir) = std::env::var("GEARMUSIC_PROFILE_DIR") {
        if !dir.trim().is_empty() {
            return std::path::PathBuf::from(dir);
        }
    }
    #[cfg(target_os = "windows")]
    {
        if let Some(appdata) = std::env::var_os("APPDATA") {
            return std::path::PathBuf::from(appdata).join("GearMusic");
        }
    }
    app.path()
        .app_data_dir()
        .unwrap_or_else(|_| std::path::PathBuf::from("."))
}

/// Cached main-window HWND (0 until setup). Reading `hwnd()` again while the
/// window is minimized can block the monitor thread.
static MAIN_HWND: AtomicIsize = AtomicIsize::new(0);

fn main_window_minimized(window: &WebviewWindow) -> bool {
    let hwnd = MAIN_HWND.load(Ordering::Relaxed);
    window_is_minimized((hwnd != 0).then_some(hwnd), window)
}

/// Tao's cached focus flag can stay false when the window was launched in the
/// foreground (no Focused event yet), so compare against Win32 directly.
#[cfg(target_os = "windows")]
fn main_window_focused(window: &WebviewWindow) -> bool {
    #[link(name = "user32")]
    extern "system" {
        fn GetForegroundWindow() -> *mut std::ffi::c_void;
        fn GetAncestor(hwnd: *mut std::ffi::c_void, flags: u32) -> *mut std::ffi::c_void;
    }
    let hwnd = MAIN_HWND.load(Ordering::Relaxed);
    if hwnd == 0 {
        return window.is_focused().unwrap_or(false);
    }
    const GA_ROOT: u32 = 2;
    let hwnd = hwnd as *mut std::ffi::c_void;
    unsafe {
        let fg = GetForegroundWindow();
        if fg.is_null() {
            return false;
        }
        let fg_root = GetAncestor(fg, GA_ROOT);
        let fg = if fg_root.is_null() { fg } else { fg_root };
        let own_root = GetAncestor(hwnd, GA_ROOT);
        let own = if own_root.is_null() { hwnd } else { own_root };
        fg == own
    }
}

#[cfg(not(target_os = "windows"))]
fn main_window_focused(window: &WebviewWindow) -> bool {
    window.is_focused().unwrap_or(false)
}

fn state_payload(window: &WebviewWindow) -> WindowStatePayload {
    let is_visible = !window_hidden()
        && window.is_visible().unwrap_or(true)
        && !main_window_minimized(window);
    WindowStatePayload {
        is_maximized: window.is_maximized().unwrap_or(false),
        is_full_screen: window.is_fullscreen().unwrap_or(false),
        is_visible,
        // WebView2 keeps document.hasFocus() true on minimize and when the app
        // is launched behind another window; the OS focus flag is the truth.
        is_focused: is_visible && main_window_focused(window),
    }
}

/// Tauri still considers the window visible when it is hidden through Win32
/// (see `tray::hide_main`), so track the tray state separately for the renderer.
static WINDOW_HIDDEN: AtomicBool = AtomicBool::new(false);

pub(crate) fn window_hidden() -> bool {
    WINDOW_HIDDEN.load(Ordering::SeqCst)
}

pub(crate) fn set_window_hidden(hidden: bool) {
    WINDOW_HIDDEN.store(hidden, Ordering::SeqCst);
}

/// WebView2 refuses a second environment for the same user-data folder when its
/// options differ (`ERROR_INVALID_STATE`), so every extra window must reuse the
/// main window's browser args from `tauri.conf.json`.
pub(crate) fn main_browser_args(app: &AppHandle) -> Option<String> {
    app.config()
        .app
        .windows
        .first()
        .and_then(|window| window.additional_browser_args.clone())
}

pub(crate) fn emit_state(window: &WebviewWindow) {
    let _ = window.emit("gearmusic://window-state", state_payload(window));
}

#[tauri::command]
fn window_state(window: WebviewWindow) -> WindowStatePayload {
    state_payload(&window)
}

/// Hands the one-time Electron localStorage dump to the renderer, then
/// removes it so the import only ever happens once.
#[tauri::command]
fn migration_take_localstorage(app: AppHandle) -> Option<String> {
    let path = crate::data_root(&app)
        .join("migration")
        .join("localstorage.json");
    let text = std::fs::read_to_string(&path).ok()?;
    let _ = std::fs::remove_file(&path);
    Some(text)
}

#[tauri::command]
fn window_minimize(window: WebviewWindow) -> Result<(), String> {
    // Tauri/Tao's minimize suspends the WebView2 controller on Windows and the
    // host IPC bridge does not come back on restore. A plain Win32 minimize
    // produces the same taskbar animation and keeps postMessage working.
    #[cfg(target_os = "windows")]
    {
        if let Ok(hwnd) = window.hwnd() {
            #[link(name = "user32")]
            extern "system" {
                fn PostMessageW(
                    hwnd: *mut std::ffi::c_void,
                    msg: u32,
                    wparam: usize,
                    lparam: isize,
                ) -> i32;
                fn GetAncestor(hwnd: *mut std::ffi::c_void, flags: u32) -> *mut std::ffi::c_void;
            }
            const WM_SYSCOMMAND: u32 = 0x0112;
            const SC_MINIMIZE: usize = 0xF020;
            const GA_ROOT: u32 = 2;
            unsafe {
                let root = GetAncestor(hwnd.0, GA_ROOT);
                let target = if root.is_null() { hwnd.0 } else { root };
                // Post instead of calling ShowWindow synchronously: minimizing
                // from the command's main-thread context suspends the WebView2
                // controller and kills the IPC bridge. Letting the window
                // procedure handle SC_MINIMIZE behaves like the taskbar button.
                PostMessageW(target, WM_SYSCOMMAND, SC_MINIMIZE, 0);
            }
            eprintln!("[ipc] window_minimize posted");
            return Ok(());
        }
    }
    window.minimize().map_err(to_err)
}

#[tauri::command]
fn window_toggle_maximize(window: WebviewWindow) -> Result<(), String> {
    eprintln!("[ipc] window_toggle_maximize");
    // Match the Electron build: the maximize control also leaves native
    // fullscreen. Without this the window gets stuck in fullscreen because
    // maximizing an already fullscreen window is a no-op.
    if window.is_fullscreen().unwrap_or(false) {
        window.set_fullscreen(false).map_err(to_err)
    } else if window.is_maximized().unwrap_or(false) {
        window.unmaximize().map_err(to_err)
    } else {
        window.maximize().map_err(to_err)
    }
}

#[tauri::command]
fn window_toggle_fullscreen(window: WebviewWindow) -> Result<(), String> {
    let next = !window.is_fullscreen().unwrap_or(false);
    window.set_fullscreen(next).map_err(to_err)
}

#[tauri::command]
fn window_set_fullscreen(window: WebviewWindow, fullscreen: bool) -> Result<(), String> {
    window.set_fullscreen(fullscreen).map_err(to_err)
}

#[tauri::command]
fn window_close(app: AppHandle, window: WebviewWindow) -> Result<(), String> {
    // Closing with the tray enabled keeps playback, the overlay and the
    // global shortcuts alive. The tray menu is the explicit way to quit.
    let state = app.state::<tray::TrayState>();
    if state.close_to_tray() && !state.is_quitting() {
        // Hiding the window from inside the IPC handler tears down WebView2's
        // message channel: the renderer stays alive but every later command
        // blocks forever. Let this reply reach the page first, then hide from
        // the event loop. A short delay is invisible behind the close
        // animation and is what keeps the tray round-trip functional.
        let app_for_hide = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(120));
            let target = app_for_hide.clone();
            let _ = app_for_hide.run_on_main_thread(move || tray::hide_main(&target));
        });
        return Ok(());
    }
    window.close().map_err(to_err)
}

#[tauri::command]
fn window_start_dragging(window: WebviewWindow) -> Result<(), String> {
    window.start_dragging().map_err(to_err)
}

#[tauri::command]
fn window_get_bounds(window: WebviewWindow) -> Option<Bounds> {
    let scale = window.scale_factor().ok()?;
    let position = window.outer_position().ok()?.to_logical::<f64>(scale);
    let size = window.outer_size().ok()?.to_logical::<f64>(scale);
    Some(Bounds {
        x: position.x,
        y: position.y,
        width: size.width,
        height: size.height,
    })
}

#[tauri::command]
fn window_set_bounds(window: WebviewWindow, bounds: Bounds) -> Result<(), String> {
    window
        .set_position(tauri::LogicalPosition::new(bounds.x, bounds.y))
        .map_err(to_err)?;
    window
        .set_size(tauri::LogicalSize::new(bounds.width, bounds.height))
        .map_err(to_err)?;
    Ok(())
}

#[tauri::command]
fn get_platform() -> String {
    match std::env::consts::OS {
        "windows" => "win32".to_string(),
        "macos" => "darwin".to_string(),
        other => other.to_string(),
    }
}

#[tauri::command]
fn get_app_version(app: AppHandle) -> String {
    app.package_info().version.to_string()
}

#[tauri::command]
fn set_app_icon(window: WebviewWindow, data_url: String) -> Result<(), String> {
    let payload = data_url
        .split_once(',')
        .map(|(_, encoded)| encoded)
        .unwrap_or(&data_url);
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(payload)
        .map_err(to_err)?;
    let image = tauri::image::Image::from_bytes(&bytes).map_err(to_err)?;
    window.set_icon(image).map_err(to_err)
}

fn open_in_file_manager(path: &std::path::Path) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("explorer")
            .arg(path)
            .creation_flags(0x08000000)
            .spawn()
            .map(|_| ())
            .map_err(to_err)
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(path)
            .spawn()
            .map(|_| ())
            .map_err(to_err)
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(path)
            .spawn()
            .map(|_| ())
            .map_err(to_err)
    }
}

pub(crate) fn open_url_in_browser(url: &str) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use windows::core::HSTRING;
        use windows::Win32::UI::Shell::ShellExecuteW;
        use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

        let operation = HSTRING::from("open");
        let target = HSTRING::from(url);
        let result = unsafe { ShellExecuteW(None, &operation, &target, None, None, SW_SHOWNORMAL) };
        if result.0 as isize <= 32 {
            return Err("failed to open the default browser".into());
        }
        Ok(())
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(url)
            .spawn()
            .map(|_| ())
            .map_err(to_err)
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(url)
            .spawn()
            .map(|_| ())
            .map_err(to_err)
    }
}

/// Open an http(s) URL in the user's default browser.
#[tauri::command]
fn open_external(url: String) -> Result<bool, String> {
    let url = url.trim();
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("unsupported url".into());
    }
    open_url_in_browser(url)?;
    Ok(true)
}

#[tauri::command]
fn open_downloads(app: AppHandle, custom_path: Option<String>) -> Result<bool, String> {
    let path = match custom_path {
        Some(path) if !path.trim().is_empty() => std::path::PathBuf::from(path),
        _ => app.path().download_dir().map_err(to_err)?,
    };
    let _ = std::fs::create_dir_all(&path);
    open_in_file_manager(&path)?;
    Ok(true)
}

#[tauri::command]
fn open_export_folder(app: AppHandle, custom_path: Option<String>) -> Result<bool, String> {
    open_downloads(app, custom_path)
}

fn cache_profile_dir(app: &AppHandle) -> std::path::PathBuf {
    #[cfg(target_os = "windows")]
    {
        if let Ok(local) = app.path().app_local_data_dir() {
            let profile = local.join("EBWebView").join("Default");
            if profile.exists() {
                return profile;
            }
        }
    }
    app.path()
        .app_cache_dir()
        .unwrap_or_else(|_| std::path::PathBuf::from("."))
}

fn directory_size(path: &std::path::Path) -> u64 {
    let mut total = 0u64;
    let Ok(entries) = std::fs::read_dir(path) else {
        return 0;
    };
    for entry in entries.flatten() {
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if meta.is_dir() {
            total = total.saturating_add(directory_size(&entry.path()));
        } else {
            total = total.saturating_add(meta.len());
        }
    }
    total
}

fn compute_cache_stats(app: &AppHandle) -> CacheStats {
    let profile = cache_profile_dir(app);
    let http_cache_size = directory_size(&profile.join("Cache"));
    let code_cache_size = directory_size(&profile.join("Code Cache"));
    let service_worker_size = directory_size(&profile.join("Service Worker"));
    let indexed_db_size = directory_size(&profile.join("IndexedDB"));
    let local_storage_size = directory_size(&profile.join("Local Storage"));
    let blob_storage_size = directory_size(&profile.join("blob_storage"));
    CacheStats {
        cache_size: http_cache_size.saturating_add(code_cache_size),
        http_cache_size,
        code_cache_size,
        service_worker_size,
        indexed_db_size,
        local_storage_size,
        blob_storage_size,
        cache_path: profile.to_string_lossy().to_string(),
    }
}

#[tauri::command]
fn open_cache_folder(app: AppHandle) -> Result<bool, String> {
    let path = cache_profile_dir(&app);
    let _ = std::fs::create_dir_all(&path);
    open_in_file_manager(&path)?;
    Ok(true)
}

#[tauri::command]
async fn get_cache_stats(app: AppHandle) -> CacheStats {
    let fallback_path = cache_profile_dir(&app).to_string_lossy().to_string();
    tauri::async_runtime::spawn_blocking(move || compute_cache_stats(&app))
        .await
        .unwrap_or_else(|_| CacheStats {
            cache_size: 0,
            http_cache_size: 0,
            code_cache_size: 0,
            service_worker_size: 0,
            indexed_db_size: 0,
            local_storage_size: 0,
            blob_storage_size: 0,
            cache_path: fallback_path,
        })
}

#[tauri::command]
async fn clear_cache(window: WebviewWindow, kind: String) -> bool {
    #[cfg(target_os = "windows")]
    {
        use webview2_com::ClearBrowsingDataCompletedHandler;
        use webview2_com::Microsoft::Web::WebView2::Win32::{
            ICoreWebView2Profile2, ICoreWebView2_13,
            COREWEBVIEW2_BROWSING_DATA_KINDS_CACHE_STORAGE,
            COREWEBVIEW2_BROWSING_DATA_KINDS_DISK_CACHE,
            COREWEBVIEW2_BROWSING_DATA_KINDS_INDEXED_DB,
            COREWEBVIEW2_BROWSING_DATA_KINDS_SERVICE_WORKERS,
        };
        use windows::core::Interface;

        let kinds = match kind.as_str() {
            "covers" => {
                COREWEBVIEW2_BROWSING_DATA_KINDS_SERVICE_WORKERS
                    | COREWEBVIEW2_BROWSING_DATA_KINDS_CACHE_STORAGE
            }
            "audio" => COREWEBVIEW2_BROWSING_DATA_KINDS_DISK_CACHE,
            "audio-all" => {
                COREWEBVIEW2_BROWSING_DATA_KINDS_INDEXED_DB
                    | COREWEBVIEW2_BROWSING_DATA_KINDS_DISK_CACHE
            }
            "http" => COREWEBVIEW2_BROWSING_DATA_KINDS_DISK_CACHE,
            _ => return false,
        };

        let (tx, rx) = std::sync::mpsc::channel();
        let dispatch = window.with_webview(move |webview| {
            let completed = tx.clone();
            let result = (|| -> windows::core::Result<()> {
                let controller = webview.controller();
                let core = unsafe { controller.CoreWebView2()? };
                let core13: ICoreWebView2_13 = core.cast()?;
                let profile = unsafe { core13.Profile()? };
                let profile2: ICoreWebView2Profile2 = profile.cast()?;
                let handler = ClearBrowsingDataCompletedHandler::create(Box::new(move |result| {
                    let _ = completed.send(result.is_ok());
                    Ok(())
                }));
                unsafe { profile2.ClearBrowsingData(kinds, &handler)? };
                Ok(())
            })();
            if result.is_err() {
                let _ = tx.send(false);
            }
        });
        if dispatch.is_err() {
            return false;
        }
        rx.recv_timeout(std::time::Duration::from_secs(30))
            .unwrap_or(false)
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (window, kind);
        false
    }
}

#[tauri::command]
fn get_launch_at_login() -> bool {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let output = std::process::Command::new("reg")
            .args([
                "query",
                "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run",
                "/v",
                LOGIN_RUN_VALUE,
            ])
            .creation_flags(0x08000000)
            .output();
        matches!(output, Ok(result) if result.status.success())
    }
    #[cfg(not(target_os = "windows"))]
    {
        false
    }
}

#[tauri::command]
fn set_launch_at_login(enabled: bool) -> bool {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let exe = std::env::current_exe()
            .map(|path| path.to_string_lossy().to_string())
            .unwrap_or_default();
        let status = if enabled {
            std::process::Command::new("reg")
                .args([
                    "add",
                    "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run",
                    "/v",
                    LOGIN_RUN_VALUE,
                    "/t",
                    "REG_SZ",
                    "/d",
                    &format!("\"{exe}\""),
                    "/f",
                ])
                .creation_flags(0x08000000)
                .status()
        } else {
            std::process::Command::new("reg")
                .args([
                    "delete",
                    "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run",
                    "/v",
                    LOGIN_RUN_VALUE,
                    "/f",
                ])
                .creation_flags(0x08000000)
                .status()
        };
        if enabled {
            matches!(status, Ok(result) if result.success())
        } else {
            true
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = enabled;
        false
    }
}

/// Migrates the startup entry written by the Electron build to this
/// executable, so enabling "open at login" in Electron does not keep launching
/// the old Electron binary. Dev builds and the `target` tree are left alone:
/// running a test binary must not hijack the user's startup entry.
fn sync_launch_at_login() {
    #[cfg(target_os = "windows")]
    {
        if cfg!(debug_assertions) || !get_launch_at_login() {
            return;
        }
        let exe = match std::env::current_exe() {
            Ok(path) => path.to_string_lossy().to_ascii_lowercase(),
            Err(_) => return,
        };
        if exe.contains("\\target\\") {
            return;
        }
        let _ = set_launch_at_login(true);
    }
}

#[tauri::command]
fn note_presence() {}

#[tauri::command]
fn set_room_controls(_controls: Option<serde_json::Value>) {}

async fn blocking<T, F>(task: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, String> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(task)
        .await
        .map_err(to_err)?
}

#[tauri::command]
async fn local_tracks_list(
    state: State<'_, LibraryState>,
) -> Result<Vec<LocalTrackRecord>, String> {
    let local = state.local.clone();
    blocking(move || Ok(local.list())).await
}

#[tauri::command]
async fn local_tracks_import(
    state: State<'_, LibraryState>,
    paths: Vec<String>,
) -> Result<LocalImportResult, String> {
    let local = state.local.clone();
    blocking(move || local.import_files(paths)).await
}

#[tauri::command]
async fn local_tracks_pick(
    state: State<'_, LibraryState>,
) -> Result<Option<LocalImportResult>, String> {
    let local = state.local.clone();
    blocking(move || {
        let picked = rfd::FileDialog::new()
            .add_filter("Audio", storage::AUDIO_EXTENSIONS)
            .pick_files();
        let Some(paths) = picked else {
            return Ok(None);
        };
        if paths.is_empty() {
            return Ok(None);
        }
        let paths = paths
            .into_iter()
            .map(|path| path.to_string_lossy().to_string())
            .collect();
        local.import_files(paths).map(Some)
    })
    .await
}

#[tauri::command]
async fn local_tracks_remove(
    state: State<'_, LibraryState>,
    ids: Vec<String>,
) -> Result<(), String> {
    let local = state.local.clone();
    blocking(move || local.remove(ids)).await
}

#[tauri::command]
async fn local_tracks_remove_all(state: State<'_, LibraryState>) -> Result<usize, String> {
    let local = state.local.clone();
    blocking(move || local.remove_all()).await
}

#[tauri::command]
async fn local_tracks_usage(state: State<'_, LibraryState>) -> Result<LocalLibraryUsage, String> {
    let local = state.local.clone();
    blocking(move || Ok(local.usage())).await
}

#[tauri::command]
async fn saved_tracks_list(
    state: State<'_, LibraryState>,
) -> Result<Vec<SavedTrackRecord>, String> {
    let saved = state.saved.clone();
    blocking(move || Ok(saved.list())).await
}

#[tauri::command]
async fn saved_tracks_save(
    state: State<'_, LibraryState>,
    input: SavedTrackWire,
) -> Result<Option<SavedTrackRecord>, String> {
    let saved = state.saved.clone();
    blocking(move || saved.save_track(input)).await
}

#[tauri::command]
async fn saved_tracks_remove(
    state: State<'_, LibraryState>,
    track_ids: Vec<String>,
) -> Result<usize, String> {
    let saved = state.saved.clone();
    blocking(move || saved.remove(track_ids)).await
}

#[tauri::command]
async fn saved_tracks_remove_all(state: State<'_, LibraryState>) -> Result<usize, String> {
    let saved = state.saved.clone();
    blocking(move || saved.remove_all()).await
}

#[tauri::command]
async fn saved_tracks_usage(state: State<'_, LibraryState>) -> Result<SavedLibraryUsage, String> {
    let saved = state.saved.clone();
    blocking(move || Ok(saved.usage())).await
}

#[tauri::command]
async fn saved_tracks_usage_of(
    state: State<'_, LibraryState>,
    track_ids: Vec<String>,
) -> Result<SavedTracksPartUsage, String> {
    let saved = state.saved.clone();
    blocking(move || Ok(saved.usage_of(track_ids))).await
}

#[tauri::command]
async fn saved_tracks_open_folder(state: State<'_, LibraryState>) -> Result<bool, String> {
    let root = state.saved.root().to_path_buf();
    let _ = std::fs::create_dir_all(&root);
    open_in_file_manager(&root)?;
    Ok(true)
}

#[tauri::command]
async fn saved_tracks_lyrics_get(
    state: State<'_, LibraryState>,
    track_id: String,
) -> Result<Option<serde_json::Value>, String> {
    let saved = state.saved.clone();
    blocking(move || Ok(saved.read_lyrics(&track_id))).await
}

#[tauri::command]
async fn saved_tracks_lyrics_set(
    state: State<'_, LibraryState>,
    track_id: String,
    state_name: String,
    lyrics: Option<serde_json::Value>,
) -> Result<bool, String> {
    let saved = state.saved.clone();
    blocking(move || saved.set_lyrics(&track_id, &state_name, lyrics)).await
}

/// Chromium's own right-click menu (Back, Reload, Save as, Print…) has no place
/// in the app: every menu GearMusic shows is drawn in React. Cancelling the DOM
/// event only reaches content the app itself renders, so also turn the menu off
/// at the controller level; it still covers cross-origin iframes such as the
/// sign-in check, and page `contextmenu` handlers keep firing.
#[cfg(target_os = "windows")]
fn disable_native_context_menu(window: &WebviewWindow) {
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Settings;

    let _ = window.with_webview(|webview| {
        let result = (|| -> windows::core::Result<()> {
            let core = unsafe { webview.controller().CoreWebView2()? };
            let settings: ICoreWebView2Settings = unsafe { core.Settings()? };
            unsafe { settings.SetAreDefaultContextMenusEnabled(false)? };
            Ok(())
        })();

        if let Err(error) = result {
            eprintln!("[webview] could not disable the native context menu: {error}");
        }
    });
}

pub fn run() {
    let startup_deeplink = deeplink::startup_target();
    let mut context = tauri::generate_context!();
    // Optional isolated profile, used to run a second GearMusic next to the first
    // one (separate account, local library and WebView2 data directory).
    if let Ok(dir) = std::env::var("GEARMUSIC_PROFILE_DIR") {
        if !dir.trim().is_empty() {
            context.config_mut().app.app_directories_override = Some(
                tauri::utils::config::AppDirectoriesOverride::Root(dir.into()),
            );
        }
    }
    let builder = tauri::Builder::default().manage(deeplink::DeeplinkState::new(startup_deeplink));
    // The default stays single-instance so deep links focus the running app.
    // `GEARMUSIC_ALLOW_MULTI=1` skips that lock for a second, isolated instance.
    let builder = if std::env::var_os("GEARMUSIC_ALLOW_MULTI").is_some() {
        builder
    } else {
        builder.plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            deeplink::handle_second_instance(app, &argv);
        }))
    };
    let builder = builder
        // The overlay is positioned and sized from `overlay-settings.json` on
        // every open. Letting the window-state plugin restore it beforehand
        // would re-apply stale flags (notably a decorated title bar saved by an
        // older build) before `show_overlay` runs. The main window keeps the
        // full saved state.
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .skip_initial_state("overlay")
                .build(),
        )
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .register_uri_scheme_protocol(migration::MIGRATION_SCHEME, migration::protocol);
    let builder = protocol::register(builder);
    builder
        .invoke_handler(tauri::generate_handler![
            window_state,
            migration_take_localstorage,
            migration::migration_idb_finish,
            window_minimize,
            window_toggle_maximize,
            window_toggle_fullscreen,
            window_set_fullscreen,
            window_close,
            window_start_dragging,
            tray::tray_get_settings,
            tray::tray_set_close_to_tray,
            tray::tray_set_labels,
            window_get_bounds,
            window_set_bounds,
            get_platform,
            get_app_version,
            set_app_icon,
            open_external,
            open_downloads,
            open_export_folder,
            open_cache_folder,
            get_cache_stats,
            clear_cache,
            get_launch_at_login,
            set_launch_at_login,
            note_presence,
            set_room_controls,
            local_tracks_list,
            local_tracks_import,
            local_tracks_pick,
            local_tracks_remove,
            local_tracks_remove_all,
            local_tracks_usage,
            saved_tracks_list,
            saved_tracks_save,
            saved_tracks_remove,
            saved_tracks_remove_all,
            saved_tracks_usage,
            saved_tracks_usage_of,
            saved_tracks_open_folder,
            saved_tracks_lyrics_get,
            saved_tracks_lyrics_set,
            deeplink::deeplink_take_pending,
            overlay::overlay_update_state,
            overlay::overlay_ready,
            overlay::overlay_send_action,
            overlay::overlay_toggle,
            overlay::overlay_is_open,
            overlay::overlay_close,
            overlay::overlay_pause_shortcuts,
            overlay::overlay_get_initial_state,
            overlay::overlay_get_size,
            overlay::overlay_resize_window,
            overlay::overlay_start_resize,
            overlay::overlay_get_theme,
            overlay::overlay_get_locked,
            overlay::overlay_set_locked,
            overlay::overlay_toggle_lock,
            overlay::overlay_update_settings,
            overlay::overlay_set_authenticated,
            overlay::shortcuts_get_status,
            discord::discord_update_state,
            discord::discord_update_settings,
            discord::discord_get_status,
            spotify::spotify_auth_get,
            spotify::spotify_auth_set,
            spotify::spotify_auth_sign_out,
            spotify::spotify_auth_sign_in,
            auth_session::auth_session_get,
            auth_session::auth_session_set,
            auth_session::auth_session_refresh,
            auth_session::youtube_auth_session_get,
            auth_session::youtube_auth_session_set,
            auth_session::signer_sync_time,
            auth_session::signer_get_time_offset,
            auth_session::signer_sign_request,
            auth_session::signer_sign_cover_url,
            apple_music::apple_music_get,
            apple_music::apple_music_set,
            apple_music::apple_music_sign_in,
            apple_music::apple_music_sign_out,
            netdiag::diagnose_network,
            netdiag::probe_network,
            youtube::youtube_worker_mint,
            youtube::youtube_worker_tv_session,
            youtube::youtube_worker_eval_player,
            youtube::youtube_worker_solve_n,
            updater::updater_check,
            updater::updater_download,
            updater::updater_quit_and_install,
        ])
        .setup(|app| {
            let data = data_root(app.handle());
            let _ = std::fs::create_dir_all(&data);
            sync_launch_at_login();
            app.manage(LibraryState {
                local: Arc::new(LocalLibrary::new(data.join("local-tracks"))),
                saved: Arc::new(SavedLibrary::new(data.join("saved-tracks"))),
            });
            app.manage(overlay::OverlayState::new(
                data.join("overlay-settings.json"),
            ));
            app.manage(tray::TrayState::new(data.join("tray-settings.json")));
            app.manage(discord::DiscordState::new());
            app.manage(youtube::YoutubeWorkerState::new());
            app.manage(spotify::SpotifyState::new(data.clone()));
            app.manage(auth_session::AuthSessionState::new(&data));
            app.manage(apple_music::AppleMusicState::new(&data));
            app.manage(updater::UpdaterState::new());
            if let Err(error) = tray::init(app.handle()) {
                eprintln!("[tray] could not create tray icon: {error}");
            }
            if !cfg!(debug_assertions) || std::env::var_os("GEARMUSIC_UPDATER_FORCE").is_some() {
                let handle = app.handle().clone();
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_secs(4));
                    updater::check_background(handle);
                });
            }
            if let Some(window) = app.get_webview_window("main") {
                let handle = window.clone();
                let app_handle = app.handle().clone();
                let minimized_flag = Arc::new(AtomicBool::new(false));
                let main_hwnd = window.hwnd().ok().map(|hwnd| hwnd.0 as isize);
                if let Some(hwnd) = main_hwnd {
                    MAIN_HWND.store(hwnd, Ordering::Relaxed);
                }
                window.on_window_event(move |event| match event {
                    tauri::WindowEvent::Resized(_) => {
                        // Tao's cached flag can still say "not minimized" right
                        // after a programmatic minimize; ask Win32 instead.
                        let minimized = window_is_minimized(main_hwnd, &handle);
                        overlay::debug_log(&format!(
                            "resize tao={} win32={minimized}",
                            handle.is_minimized().unwrap_or(false)
                        ));
                        if minimized {
                            minimized_flag.store(true, Ordering::SeqCst);
                            overlay::on_main_minimized(&app_handle);
                        } else if minimized_flag.swap(false, Ordering::SeqCst) {
                            // WebView2 suspends the webview while its window is
                            // minimized and does not resume the host IPC bridge
                            // when the window is restored. Showing the webview
                            // again resets the controller visibility so eval and
                            // postMessage keep working.
                            let webview: &tauri::Webview = handle.as_ref();
                            let _ = webview.show();
                        }
                        emit_state(&handle);
                    }
                    tauri::WindowEvent::Moved(_) => emit_state(&handle),
                    tauri::WindowEvent::ScaleFactorChanged { .. } => {
                        emit_state(&handle);
                    }
                    tauri::WindowEvent::Focused(focused) => {
                        overlay::debug_log(&format!(
                            "focus focused={focused} win32={}",
                            window_is_minimized(main_hwnd, &handle)
                        ));
                        if *focused {
                            if window_is_minimized(main_hwnd, &handle) {
                                // Focus can land late during startup while the
                                // window is already minimized; do not treat
                                // that as a restore.
                                minimized_flag.store(true, Ordering::SeqCst);
                            } else {
                                minimized_flag.store(false, Ordering::SeqCst);
                                overlay::on_main_restored(&app_handle);
                            }
                        } else if window_is_minimized(main_hwnd, &handle) {
                            minimized_flag.store(true, Ordering::SeqCst);
                        }
                        emit_state(&handle);
                    }
                    tauri::WindowEvent::Destroyed => {
                        // The hidden YouTube worker and the overlay are real
                        // windows, so they must be destroyed for the app to
                        // exit when the main window closes.
                        if let Some(worker) = app_handle.get_webview_window("youtube-worker") {
                            let _ = worker.destroy();
                        }
                        if let Some(overlay) = app_handle.get_webview_window("overlay") {
                            let _ = overlay.destroy();
                        }
                    }
                    tauri::WindowEvent::CloseRequested { api, .. } => {
                        let state = app_handle.state::<tray::TrayState>();
                        if state.close_to_tray() && !state.is_quitting() {
                            api.prevent_close();
                            tray::hide_main(&app_handle);
                        }
                    }
                    _ => {}
                });
                emit_state(&window);
                youtube::install_request_overrides(&window);
                #[cfg(target_os = "windows")]
                disable_native_context_menu(&window);

                // WebView2 suspends the webview while the window is minimized
                // and does not resume the host IPC bridge on restore. Tauri
                // does not always emit a resize/focus event when the window is
                // restored to the same size, so poll the minimized state and
                // re-show the webview on the transition back.
                let monitor = app.handle().clone();
                std::thread::spawn(move || {
                    let mut was_minimized = false;
                    let hwnd = monitor
                        .get_webview_window("main")
                        .and_then(|window| window.hwnd().ok())
                        .map(|hwnd| hwnd.0 as isize);
                    loop {
                        std::thread::sleep(std::time::Duration::from_millis(150));
                        let Some(window) = monitor.get_webview_window("main") else {
                            break;
                        };
                        // Tao's cached minimized state is unreliable after a
                        // programmatic minimize; ask Win32 directly instead.
                        let minimized = window_is_minimized(hwnd, &window);
                        if !was_minimized && minimized {
                            // Fallback for a minimize that produced no Resized
                            // event (or one Tao misreported).
                            overlay::debug_log("monitor saw minimize");
                            overlay::on_main_minimized(&monitor);
                            emit_state(&window);
                        }
                        if was_minimized && !minimized {
                            overlay::debug_log("monitor saw restore");
                            let webview: &tauri::Webview = window.as_ref();
                            let _ = webview.show();
                            emit_state(&window);
                            overlay::on_main_restored(&monitor);
                        }
                        was_minimized = minimized;
                    }
                });
            }
            overlay::register_initial_shortcuts(app.handle());
            Ok(())
        })
        .run(context)
        .expect("error while running GearMusic");
}
