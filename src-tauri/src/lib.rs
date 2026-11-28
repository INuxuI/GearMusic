use base64::Engine as _;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};

mod deeplink;
mod discord;
mod local_tracks;
mod overlay;
mod protocol;
mod saved_tracks;
mod spotify;
mod storage;
mod updater;
mod youtube;

use local_tracks::{LocalImportResult, LocalLibrary, LocalLibraryUsage, LocalTrackRecord};
use saved_tracks::{
    SavedLibrary, SavedLibraryUsage, SavedTrackRecord, SavedTrackWire, SavedTracksPartUsage,
};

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

fn state_payload(window: &WebviewWindow) -> WindowStatePayload {
    WindowStatePayload {
        is_maximized: window.is_maximized().unwrap_or(false),
        is_full_screen: window.is_fullscreen().unwrap_or(false),
        is_visible: window.is_visible().unwrap_or(true) && !window.is_minimized().unwrap_or(false),
    }
}

fn emit_state(window: &WebviewWindow) {
    let _ = window.emit("liner://window-state", state_payload(window));
}

#[tauri::command]
fn window_state(window: WebviewWindow) -> WindowStatePayload {
    state_payload(&window)
}

#[tauri::command]
fn window_minimize(window: WebviewWindow) -> Result<(), String> {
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
fn window_close(window: WebviewWindow) -> Result<(), String> {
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

fn open_url_in_browser(url: &str) -> Result<(), String> {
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
                "Liner",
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
                    "Liner",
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
                    "Liner",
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

pub fn run() {
    let startup_deeplink = deeplink::startup_target();
    let mut context = tauri::generate_context!();
    // Optional isolated profile, used to run a second Liner next to the first
    // one (separate account, local library and WebView2 data directory).
    if let Ok(dir) = std::env::var("LINER_PROFILE_DIR") {
        if !dir.trim().is_empty() {
            context.config_mut().app.app_directories_override = Some(
                tauri::utils::config::AppDirectoriesOverride::Root(dir.into()),
            );
        }
    }
    let builder = tauri::Builder::default().manage(deeplink::DeeplinkState::new(startup_deeplink));
    // The default stays single-instance so deep links focus the running app.
    // `LINER_ALLOW_MULTI=1` skips that lock for a second, isolated instance.
    let builder = if std::env::var_os("LINER_ALLOW_MULTI").is_some() {
        builder
    } else {
        builder.plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            deeplink::handle_second_instance(app, &argv);
        }))
    };
    let builder = builder
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build());
    let builder = protocol::register(builder);
    builder
        .invoke_handler(tauri::generate_handler![
            window_state,
            window_minimize,
            window_toggle_maximize,
            window_toggle_fullscreen,
            window_set_fullscreen,
            window_close,
            window_start_dragging,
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
            youtube::youtube_worker_mint,
            youtube::youtube_worker_tv_session,
            youtube::youtube_worker_solve_n,
            updater::updater_check,
            updater::updater_download,
            updater::updater_quit_and_install,
        ])
        .setup(|app| {
            let data = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::path::PathBuf::from("."));
            let _ = std::fs::create_dir_all(&data);
            app.manage(LibraryState {
                local: Arc::new(LocalLibrary::new(data.join("local-tracks"))),
                saved: Arc::new(SavedLibrary::new(data.join("saved-tracks"))),
            });
            app.manage(overlay::OverlayState::new(
                data.join("overlay-settings.json"),
            ));
            app.manage(discord::DiscordState::new());
            app.manage(youtube::YoutubeWorkerState::new());
            app.manage(spotify::SpotifyState::new(
                data.join("auth").join("spotify-session.json"),
            ));
            app.manage(updater::UpdaterState::new());
            if !cfg!(debug_assertions) || std::env::var_os("LINER_UPDATER_FORCE").is_some() {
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
                window.on_window_event(move |event| match event {
                    tauri::WindowEvent::Resized(_) => {
                        let minimized = handle.is_minimized().unwrap_or(false);
                        eprintln!("[window] resized minimized={minimized}");
                        if minimized {
                            minimized_flag.store(true, Ordering::SeqCst);
                            overlay::on_main_minimized(&app_handle);
                        } else if minimized_flag.swap(false, Ordering::SeqCst) {
                            // WebView2 suspends the webview while its window is
                            // minimized and does not resume the host IPC bridge
                            // when the window is restored. Showing the webview
                            // again resets the controller visibility so eval and
                            // postMessage keep working.
                            eprintln!("[window] restored, re-showing webview");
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
                        eprintln!(
                            "[window] focused={focused} minimized={}",
                            handle.is_minimized().unwrap_or(false)
                        );
                        if *focused {
                            if minimized_flag.swap(false, Ordering::SeqCst) {
                                eprintln!("[window] focus after minimize, re-showing webview");
                                let webview: &tauri::Webview = handle.as_ref();
                                let _ = webview.show();
                            }
                            overlay::on_main_restored(&app_handle);
                        } else if handle.is_minimized().unwrap_or(false) {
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
                    _ => {}
                });
                emit_state(&window);
                youtube::install_request_overrides(&window);

                // WebView2 suspends the webview while the window is minimized
                // and does not resume the host IPC bridge on restore. Tauri
                // does not always emit a resize/focus event when the window is
                // restored to the same size, so poll the minimized state and
                // re-show the webview on the transition back.
                let monitor = app.handle().clone();
                eprintln!("[window] monitor started");
                std::thread::spawn(move || {
                    let mut was_minimized = false;
                    let mut ticks = 0u32;
                    loop {
                        std::thread::sleep(std::time::Duration::from_millis(250));
                        let Some(window) = monitor.get_webview_window("main") else {
                            eprintln!("[window] monitor lost main window");
                            break;
                        };
                        let minimized = window.is_minimized().unwrap_or(false);
                        ticks += 1;
                        if minimized != was_minimized {
                            eprintln!("[window] monitor minimized={minimized}");
                        } else if ticks % 40 == 0 {
                            eprintln!("[window] monitor tick minimized={minimized}");
                        }
                        if was_minimized && !minimized {
                            eprintln!("[window] polled restore, re-showing webview");
                            let webview: &tauri::Webview = window.as_ref();
                            let _ = webview.show();
                            emit_state(&window);
                        }
                        was_minimized = minimized;
                    }
                });
            }
            overlay::register_initial_shortcuts(app.handle());
            Ok(())
        })
        .run(context)
        .expect("error while running Liner");
}
