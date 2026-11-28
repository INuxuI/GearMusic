use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

const OVERLAY_LABEL: &str = "overlay";
const MAIN_LABEL: &str = "main";
const OVERLAY_TITLE: &str = "Liner Overlay";
const OVERLAY_MARGIN: f64 = 20.0;
const MIN_WIDTH: f64 = 200.0;
const MIN_HEIGHT: f64 = 56.0;
const MAX_WIDTH: f64 = 800.0;
const MAX_HEIGHT: f64 = 160.0;
const SEEK_STEP_MS: i64 = 5_000;
const USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) @liner/client/0.2.12 Chrome/158.0.0.0 Electron/44.9.3 Safari/537.36";

pub const MEDIA_ACTIONS: [&str; 9] = [
    "playPause",
    "nextTrack",
    "prevTrack",
    "seekForward",
    "seekBackward",
    "volumeUp",
    "volumeDown",
    "toggleMute",
    "showMainWindow",
];

fn default_true() -> bool {
    true
}

fn default_position() -> String {
    "top-center".to_string()
}

fn default_shortcut() -> String {
    "Alt+Shift+O".to_string()
}

fn default_like_shortcut() -> String {
    "Alt+Shift+L".to_string()
}

fn default_lock_shortcut() -> String {
    "Alt+Shift+K".to_string()
}

fn default_width() -> f64 {
    320.0
}

fn default_height() -> f64 {
    56.0
}

fn default_theme() -> String {
    "cover".to_string()
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OverlaySettings {
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default = "default_position")]
    pub position: String,
    #[serde(default = "default_shortcut")]
    pub shortcut: String,
    #[serde(default = "default_like_shortcut")]
    pub like_shortcut: String,
    #[serde(default = "default_lock_shortcut")]
    pub lock_shortcut: String,
    #[serde(default)]
    pub media_shortcuts: HashMap<String, String>,
    #[serde(default = "default_true")]
    pub volume_hold_repeats: bool,
    #[serde(default = "default_true")]
    pub auto_show_on_minimize: bool,
    #[serde(default = "default_true")]
    pub always_on_top: bool,
    #[serde(default = "default_width")]
    pub width: f64,
    #[serde(default = "default_height")]
    pub height: f64,
    #[serde(default = "default_theme")]
    pub theme: String,
}

impl Default for OverlaySettings {
    fn default() -> Self {
        Self {
            enabled: true,
            position: default_position(),
            shortcut: default_shortcut(),
            like_shortcut: default_like_shortcut(),
            lock_shortcut: default_lock_shortcut(),
            media_shortcuts: HashMap::new(),
            volume_hold_repeats: true,
            auto_show_on_minimize: true,
            always_on_top: true,
            width: default_width(),
            height: default_height(),
            theme: default_theme(),
        }
    }
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct OverlaySettingsPatch {
    enabled: Option<bool>,
    position: Option<String>,
    shortcut: Option<String>,
    like_shortcut: Option<String>,
    lock_shortcut: Option<String>,
    media_shortcuts: Option<HashMap<String, String>>,
    volume_hold_repeats: Option<bool>,
    auto_show_on_minimize: Option<bool>,
    always_on_top: Option<bool>,
    width: Option<f64>,
    height: Option<f64>,
    theme: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OverlaySize {
    width: f64,
    height: f64,
}

pub struct OverlayInner {
    pub settings: OverlaySettings,
    pub locked: bool,
    pub authenticated: bool,
    pub latest_state: Option<Value>,
    pub visible: bool,
    pub manual_open: bool,
    pub shortcuts_paused: bool,
    pub status: HashMap<String, String>,
    pub settings_path: PathBuf,
}

pub struct OverlayState {
    pub inner: Mutex<OverlayInner>,
}

impl OverlayState {
    pub fn new(settings_path: PathBuf) -> Self {
        let settings = load_settings(&settings_path);
        Self {
            inner: Mutex::new(OverlayInner {
                settings,
                locked: false,
                authenticated: false,
                latest_state: None,
                visible: false,
                manual_open: false,
                shortcuts_paused: false,
                status: HashMap::new(),
                settings_path,
            }),
        }
    }
}

fn load_settings(path: &PathBuf) -> OverlaySettings {
    let Ok(raw) = fs::read_to_string(path) else {
        return OverlaySettings::default();
    };
    let mut settings: OverlaySettings = serde_json::from_str(&raw).unwrap_or_default();
    settings.width = settings.width.clamp(MIN_WIDTH, MAX_WIDTH);
    settings.height = settings.height.clamp(MIN_HEIGHT, MAX_HEIGHT);
    if !matches!(
        settings.position.as_str(),
        "top-left" | "top-center" | "top-right"
    ) {
        settings.position = default_position();
    }
    if !matches!(
        settings.theme.as_str(),
        "classic" | "cover" | "glass" | "minimal" | "neon"
    ) {
        settings.theme = default_theme();
    }
    settings
}

fn save_settings(state: &OverlayState) {
    let (path, payload) = {
        let inner = state.inner.lock().unwrap();
        (inner.settings_path.clone(), inner.settings.clone())
    };
    if let Ok(raw) = serde_json::to_string_pretty(&payload) {
        if let Some(parent) = path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let _ = fs::write(path, raw);
    }
}

fn emit_main(app: &AppHandle, event: &str, payload: impl Serialize + Clone) {
    let _ = app.emit_to(MAIN_LABEL, event, payload);
}

fn emit_overlay(app: &AppHandle, event: &str, payload: impl Serialize + Clone) {
    let _ = app.emit_to(OVERLAY_LABEL, event, payload);
}

fn main_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window(MAIN_LABEL)
}

fn overlay_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window(OVERLAY_LABEL)
}

fn focus_main_window(app: &AppHandle) {
    if let Some(window) = main_window(app) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn normalized_size(width: f64, height: f64) -> (f64, f64) {
    (
        width.clamp(MIN_WIDTH, MAX_WIDTH).round(),
        height.clamp(MIN_HEIGHT, MAX_HEIGHT).round(),
    )
}

/// Bottom-left work-area anchored placement, matching the Electron manager.
fn overlay_bounds(app: &AppHandle, width: f64, position: &str) -> (f64, f64) {
    let monitor = main_window(app)
        .and_then(|window| window.current_monitor().ok().flatten())
        .or_else(|| overlay_window(app).and_then(|window| window.current_monitor().ok().flatten()))
        .or_else(|| app.primary_monitor().ok().flatten());
    let Some(monitor) = monitor else {
        return (OVERLAY_MARGIN, OVERLAY_MARGIN);
    };
    let scale = monitor.scale_factor();
    let origin = monitor.position().to_logical::<f64>(scale);
    let size = monitor.size().to_logical::<f64>(scale);
    let x = match position {
        "top-left" => origin.x + OVERLAY_MARGIN,
        "top-right" => origin.x + size.width - width - OVERLAY_MARGIN,
        _ => origin.x + (size.width - width) / 2.0,
    };
    (x.round(), (origin.y + OVERLAY_MARGIN).round())
}

fn apply_bounds(window: &WebviewWindow, x: f64, y: f64, width: f64, height: f64) {
    let _ = window.set_size(tauri::LogicalSize::new(width, height));
    let _ = window.set_position(tauri::LogicalPosition::new(x, y));
}

fn apply_always_on_top(window: &WebviewWindow, always_on_top: bool) {
    let _ = window.set_always_on_top(always_on_top);
}

/// Show the overlay without stealing focus from the window the user is in,
/// matching Electron's `showInactive()`.
fn show_inactive(window: &WebviewWindow) {
    #[cfg(windows)]
    {
        use windows::Win32::UI::WindowsAndMessaging::{ShowWindow, SW_SHOWNOACTIVATE};
        if let Ok(hwnd) = window.hwnd() {
            unsafe {
                let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
            }
            return;
        }
    }
    let _ = window.show();
}

/// Keep the overlay out of the taskbar and Alt-Tab switcher.
#[cfg(windows)]
fn mark_tool_window(window: &WebviewWindow) {
    use windows::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, SetWindowLongPtrW, GWL_EXSTYLE, WS_EX_APPWINDOW, WS_EX_TOOLWINDOW,
    };
    if let Ok(hwnd) = window.hwnd() {
        unsafe {
            let style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            let style = (style | WS_EX_TOOLWINDOW.0 as isize) & !(WS_EX_APPWINDOW.0 as isize);
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, style);
        }
    }
}

#[cfg(windows)]
fn foreground_window() -> Option<windows::Win32::Foundation::HWND> {
    use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;
    let hwnd = unsafe { GetForegroundWindow() };
    if hwnd.0.is_null() {
        None
    } else {
        Some(hwnd)
    }
}

/// Creating the first WebView2 controller can steal the foreground window.
/// Put it back where it was so toggling the overlay never interrupts the user.
#[cfg(windows)]
fn restore_foreground(previous: Option<windows::Win32::Foundation::HWND>) {
    use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, SetForegroundWindow};
    let Some(previous) = previous else {
        return;
    };
    if unsafe { GetForegroundWindow() } != previous {
        unsafe {
            let _ = SetForegroundWindow(previous);
        }
    }
}

fn apply_lock(window: &WebviewWindow, locked: bool) {
    let _ = window.set_ignore_cursor_events(locked);
    let _ = window.set_focusable(!locked);
}

fn create_overlay_window(app: &AppHandle) -> Option<WebviewWindow> {
    let (enabled, authenticated, width, height, position, always_on_top, locked) = {
        let state = app.state::<OverlayState>();
        let inner = state.inner.lock().unwrap();
        (
            inner.settings.enabled,
            inner.authenticated,
            inner.settings.width,
            inner.settings.height,
            inner.settings.position.clone(),
            inner.settings.always_on_top,
            inner.locked,
        )
    };
    if !enabled || !authenticated {
        return None;
    }

    let (x, y) = overlay_bounds(app, width, &position);
    let app_ready = app.clone();
    let builder = WebviewWindowBuilder::new(
        app,
        OVERLAY_LABEL,
        WebviewUrl::App("index.html".into()),
    )
    .title(OVERLAY_TITLE)
    .inner_size(width, height)
    .min_inner_size(MIN_WIDTH, MIN_HEIGHT)
    .max_inner_size(MAX_WIDTH, MAX_HEIGHT)
    .position(x, y)
    .decorations(false)
    .transparent(true)
    .background_color(tauri::window::Color(0, 0, 0, 0))
    .resizable(true)
    .always_on_top(always_on_top)
    .skip_taskbar(true)
    .shadow(false)
    .focused(false)
    .visible(false)
    .user_agent(USER_AGENT)
    .additional_browser_args(
        "--disable-web-security --disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection",
    )
    // main.tsx picks the overlay bundle from the hash before React mounts
    .initialization_script("try{history.replaceState(null,'','#/overlay')}catch(e){}")
    .on_page_load(move |window, payload| {
        if payload.event() != tauri::webview::PageLoadEvent::Finished {
            return;
        }
        let state = app_ready.state::<OverlayState>();
        let (latest, locked, theme, visible) = {
            let inner = state.inner.lock().unwrap();
            (
                inner.latest_state.clone(),
                inner.locked,
                inner.settings.theme.clone(),
                inner.visible,
            )
        };
        if let Some(latest) = latest {
            let _ = window.emit("liner://overlay-state", latest);
        }
        let _ = window.emit("liner://overlay-lock-state", locked);
        let _ = window.emit("liner://overlay-theme-changed", theme);
        let _ = window.emit("liner://overlay-visibility", visible);
    });

    let window = match builder.build() {
        Ok(window) => window,
        Err(error) => {
            eprintln!("[overlay] cannot create window: {error}");
            return None;
        }
    };

    #[cfg(windows)]
    mark_tool_window(&window);

    apply_always_on_top(&window, always_on_top);
    apply_lock(&window, locked);

    let app_ready_events = app.clone();
    let app_handle = app.clone();
    window.on_window_event(move |event| {
        if let tauri::WindowEvent::Resized(size) = event {
            if size.width == 0 || size.height == 0 {
                return;
            }
            let state = app_handle.state::<OverlayState>();
            let scale = app_handle
                .get_webview_window(OVERLAY_LABEL)
                .and_then(|window| window.scale_factor().ok())
                .unwrap_or(1.0);
            let logical = size.to_logical::<f64>(scale);
            let mut inner = state.inner.lock().unwrap();
            if !inner.visible {
                return;
            }
            let (width, height) = normalized_size(logical.width, logical.height);
            if (inner.settings.width - width).abs() < 0.5
                && (inner.settings.height - height).abs() < 0.5
            {
                return;
            }
            inner.settings.width = width;
            inner.settings.height = height;
            drop(inner);
            emit_overlay(
                &app_handle,
                "liner://overlay-size-changed",
                json!({ "width": width, "height": height }),
            );
            save_settings(&app_handle.state::<OverlayState>());
        }
    });

    let _ = app_ready_events;
    Some(window)
}

fn ensure_overlay_window(app: &AppHandle) -> Option<WebviewWindow> {
    if let Some(window) = overlay_window(app) {
        return Some(window);
    }
    create_overlay_window(app)
}

fn show_overlay(app: &AppHandle, force: bool) -> bool {
    let state = app.state::<OverlayState>();
    let (enabled, authenticated, has_track, width, height, position, always_on_top, locked) = {
        let inner = state.inner.lock().unwrap();
        let has_track = inner
            .latest_state
            .as_ref()
            .map(|value| {
                !value
                    .get("track")
                    .map(|track| track.is_null())
                    .unwrap_or(false)
            })
            .unwrap_or(false);
        (
            inner.settings.enabled,
            inner.authenticated,
            has_track,
            inner.settings.width,
            inner.settings.height,
            inner.settings.position.clone(),
            inner.settings.always_on_top,
            inner.locked,
        )
    };
    if !enabled || !authenticated {
        return false;
    }
    if !force && !has_track {
        return false;
    }

    #[cfg(windows)]
    let previous_foreground = foreground_window();

    let Some(window) = ensure_overlay_window(app) else {
        return false;
    };

    let (x, y) = overlay_bounds(app, width, &position);
    apply_bounds(&window, x, y, width, height);
    apply_always_on_top(&window, always_on_top);
    apply_lock(&window, locked);

    {
        let mut inner = state.inner.lock().unwrap();
        inner.visible = true;
        inner.manual_open = force || inner.manual_open;
    }

    let latest = state.inner.lock().unwrap().latest_state.clone();
    if let Some(latest) = latest {
        emit_overlay(app, "liner://overlay-state", latest);
    }
    emit_overlay(app, "liner://overlay-visibility", true);
    #[cfg(windows)]
    mark_tool_window(&window);
    show_inactive(&window);

    #[cfg(windows)]
    restore_foreground(previous_foreground);

    true
}

fn close_overlay(app: &AppHandle) {
    {
        let state = app.state::<OverlayState>();
        let mut inner = state.inner.lock().unwrap();
        inner.visible = false;
        inner.manual_open = false;
    }
    emit_overlay(app, "liner://overlay-visibility", false);
    if let Some(window) = overlay_window(app) {
        let _ = window.hide();
    }
}

fn toggle_overlay(app: &AppHandle) -> bool {
    let state = app.state::<OverlayState>();
    let (enabled, authenticated, visible) = {
        let inner = state.inner.lock().unwrap();
        (inner.settings.enabled, inner.authenticated, inner.visible)
    };
    if !enabled || !authenticated {
        close_overlay(app);
        return false;
    }
    if visible {
        close_overlay(app);
        return false;
    }
    show_overlay(app, true)
}

fn parse_shortcut(raw: &str) -> Option<Shortcut> {
    let raw = raw.trim();
    if raw.is_empty() {
        return None;
    }
    let mut modifiers: Vec<&str> = Vec::new();
    let mut key = String::new();
    for part in raw
        .split('+')
        .map(str::trim)
        .filter(|part| !part.is_empty())
    {
        match part.to_ascii_lowercase().as_str() {
            "control" | "ctrl" | "commandorcontrol" => modifiers.push("Control"),
            "alt" | "option" => modifiers.push("Alt"),
            "shift" => modifiers.push("Shift"),
            "command" | "cmd" | "meta" | "super" => modifiers.push("Super"),
            other => key = map_key(other),
        }
    }
    if key.is_empty() {
        return None;
    }
    let mut accelerator = modifiers.join("+");
    if !accelerator.is_empty() {
        accelerator.push('+');
    }
    accelerator.push_str(&key);
    accelerator.parse::<Shortcut>().ok()
}

fn map_key(raw: &str) -> String {
    let lower = raw.to_ascii_lowercase();
    if lower.len() == 1 {
        let ch = lower.chars().next().unwrap();
        if ch.is_ascii_alphabetic() {
            return format!("Key{}", ch.to_ascii_uppercase());
        }
        if ch.is_ascii_digit() {
            return format!("Digit{ch}");
        }
        return match ch {
            '`' => "Backquote".to_string(),
            '-' => "Minus".to_string(),
            '=' => "Equal".to_string(),
            '[' => "BracketLeft".to_string(),
            ']' => "BracketRight".to_string(),
            ';' => "Semicolon".to_string(),
            '\'' => "Quote".to_string(),
            ',' => "Comma".to_string(),
            '.' => "Period".to_string(),
            '/' => "Slash".to_string(),
            '\\' => "Backslash".to_string(),
            other => other.to_string(),
        };
    }
    match lower.as_str() {
        "space" => "Space".to_string(),
        "plus" => "NumpadAdd".to_string(),
        "return" | "enter" => "Enter".to_string(),
        "up" => "ArrowUp".to_string(),
        "down" => "ArrowDown".to_string(),
        "left" => "ArrowLeft".to_string(),
        "right" => "ArrowRight".to_string(),
        "escape" | "esc" => "Escape".to_string(),
        "mediaplaypause" => "MediaPlayPause".to_string(),
        "mediastop" => "MediaStop".to_string(),
        "medianexttrack" => "MediaTrackNext".to_string(),
        "mediaprevioustrack" => "MediaTrackPrevious".to_string(),
        "volumemute" => "AudioVolumeMute".to_string(),
        "volumeup" => "AudioVolumeUp".to_string(),
        "volumedown" => "AudioVolumeDown".to_string(),
        other => other.to_ascii_uppercase(),
    }
}

fn handle_shortcut(app: &AppHandle, action: &str) {
    let state = app.state::<OverlayState>();
    let (authenticated, enabled, paused) = {
        let inner = state.inner.lock().unwrap();
        (
            inner.authenticated,
            inner.settings.enabled,
            inner.shortcuts_paused,
        )
    };
    if paused {
        return;
    }
    match action {
        "toggleOverlay" => {
            if authenticated && enabled {
                toggle_overlay(&app);
            }
        }
        "quickLikeSong" => {
            if authenticated {
                emit_main(
                    app,
                    "liner://overlay-action",
                    json!({
                        "type": "like",
                        "payload": { "fromGlobalShortcut": true },
                        "fromGlobalShortcut": true
                    }),
                );
            }
        }
        "lockOverlay" => {
            let locked = toggle_lock(app);
            let _ = locked;
        }
        "showMainWindow" => focus_main_window(app),
        "playPause" => send_media_action(app, "togglePlay", Value::Null),
        "nextTrack" => send_media_action(app, "next", Value::Null),
        "prevTrack" => send_media_action(app, "prev", Value::Null),
        "seekForward" => send_media_action(app, "seekBy", json!({ "deltaMs": SEEK_STEP_MS })),
        "seekBackward" => send_media_action(app, "seekBy", json!({ "deltaMs": -SEEK_STEP_MS })),
        "volumeUp" => send_media_action(app, "volumeUp", Value::Null),
        "volumeDown" => send_media_action(app, "volumeDown", Value::Null),
        "toggleMute" => send_media_action(app, "toggleMute", Value::Null),
        _ => {}
    }
}

fn send_media_action(app: &AppHandle, kind: &str, payload: Value) {
    if !app
        .state::<OverlayState>()
        .inner
        .lock()
        .unwrap()
        .authenticated
    {
        return;
    }
    let action = if payload.is_null() {
        json!({ "type": kind })
    } else {
        json!({ "type": kind, "payload": payload })
    };
    emit_main(app, "liner://overlay-action", action);
}

fn register_shortcuts(app: &AppHandle) {
    let state = app.state::<OverlayState>();
    let (bindings, paused) = {
        let inner = state.inner.lock().unwrap();
        let mut bindings: Vec<(String, String)> = Vec::new();
        if !inner.settings.shortcut.trim().is_empty() {
            bindings.push(("toggleOverlay".into(), inner.settings.shortcut.clone()));
        }
        if !inner.settings.like_shortcut.trim().is_empty() {
            bindings.push(("quickLikeSong".into(), inner.settings.like_shortcut.clone()));
        }
        if !inner.settings.lock_shortcut.trim().is_empty() {
            bindings.push(("lockOverlay".into(), inner.settings.lock_shortcut.clone()));
        }
        for action in MEDIA_ACTIONS {
            if let Some(binding) = inner.settings.media_shortcuts.get(action) {
                if !binding.trim().is_empty() {
                    bindings.push((action.to_string(), binding.clone()));
                }
            }
        }
        (bindings, inner.shortcuts_paused)
    };

    let manager = app.global_shortcut();
    let _ = manager.unregister_all();
    if paused {
        return;
    }

    let mut statuses: Vec<(String, String)> = Vec::new();
    for (action, accelerator) in bindings {
        let Some(shortcut) = parse_shortcut(&accelerator) else {
            statuses.push((action, "invalid".to_string()));
            continue;
        };
        let action_id = action.clone();
        match manager.on_shortcut(shortcut, move |app, _shortcut, event| {
            if event.state == ShortcutState::Pressed {
                handle_shortcut(app, &action_id);
            }
        }) {
            Ok(()) => statuses.push((action, "ok".to_string())),
            Err(_) => statuses.push((action, "taken".to_string())),
        }
    }

    {
        let mut inner = state.inner.lock().unwrap();
        for (action, status) in &statuses {
            inner.status.insert(action.clone(), status.clone());
        }
        let snapshot = inner.status.clone();
        drop(inner);
        emit_main(app, "liner://shortcuts-status", snapshot);
    }
}

fn toggle_lock(app: &AppHandle) -> bool {
    let state = app.state::<OverlayState>();
    let locked = {
        let mut inner = state.inner.lock().unwrap();
        inner.locked = !inner.locked;
        inner.locked
    };
    if let Some(window) = overlay_window(app) {
        apply_lock(&window, locked);
    }
    emit_overlay(app, "liner://overlay-lock-state", locked);
    locked
}

fn apply_settings(app: &AppHandle, patch: OverlaySettingsPatch) {
    let state = app.state::<OverlayState>();
    let mut should_register = false;
    let mut should_close = false;
    let mut destroy = false;
    let mut bounds_changed = false;
    let mut theme_changed: Option<String> = None;
    let mut always_on_top: Option<bool> = None;
    let mut size_changed = false;

    {
        let mut inner = state.inner.lock().unwrap();
        let settings = &mut inner.settings;

        if let Some(enabled) = patch.enabled {
            if settings.enabled != enabled {
                settings.enabled = enabled;
                if enabled {
                    should_register = true;
                } else {
                    should_close = true;
                    destroy = true;
                }
            }
        }
        if let Some(position) = patch.position {
            if matches!(position.as_str(), "top-left" | "top-center" | "top-right")
                && settings.position != position
            {
                settings.position = position;
                bounds_changed = true;
            }
        }
        if let Some(shortcut) = patch.shortcut {
            let shortcut = shortcut.trim().to_string();
            if !shortcut.is_empty() && settings.shortcut != shortcut {
                settings.shortcut = shortcut;
                should_register = true;
            }
        }
        if let Some(shortcut) = patch.like_shortcut {
            let shortcut = shortcut.trim().to_string();
            if !shortcut.is_empty() && settings.like_shortcut != shortcut {
                settings.like_shortcut = shortcut;
                should_register = true;
            }
        }
        if let Some(shortcut) = patch.lock_shortcut {
            let shortcut = shortcut.trim().to_string();
            if !shortcut.is_empty() && settings.lock_shortcut != shortcut {
                settings.lock_shortcut = shortcut;
                should_register = true;
            }
        }
        if let Some(media) = patch.media_shortcuts {
            let mut sanitized = HashMap::new();
            for action in MEDIA_ACTIONS {
                if let Some(binding) = media.get(action) {
                    if !binding.trim().is_empty() {
                        sanitized.insert(action.to_string(), binding.trim().to_string());
                    }
                }
            }
            if settings.media_shortcuts != sanitized {
                settings.media_shortcuts = sanitized;
                should_register = true;
            }
        }
        if let Some(value) = patch.volume_hold_repeats {
            settings.volume_hold_repeats = value;
        }
        if let Some(value) = patch.auto_show_on_minimize {
            settings.auto_show_on_minimize = value;
        }
        if let Some(value) = patch.always_on_top {
            settings.always_on_top = value;
            always_on_top = Some(value);
        }
        if let Some(width) = patch.width {
            if width.is_finite() {
                let width = width.clamp(MIN_WIDTH, MAX_WIDTH).round();
                if (settings.width - width).abs() > 0.5 {
                    settings.width = width;
                    bounds_changed = true;
                    size_changed = true;
                }
            }
        }
        if let Some(height) = patch.height {
            if height.is_finite() {
                let height = height.clamp(MIN_HEIGHT, MAX_HEIGHT).round();
                if (settings.height - height).abs() > 0.5 {
                    settings.height = height;
                    bounds_changed = true;
                    size_changed = true;
                }
            }
        }
        if let Some(theme) = patch.theme {
            if matches!(
                theme.as_str(),
                "classic" | "cover" | "glass" | "minimal" | "neon"
            ) && settings.theme != theme
            {
                settings.theme = theme.clone();
                theme_changed = Some(theme);
            }
        }
    }

    if should_close {
        close_overlay(app);
    }
    if destroy {
        if let Some(window) = overlay_window(app) {
            let _ = window.destroy();
        }
    }
    if should_register {
        register_shortcuts(app);
    }
    if let Some(theme) = theme_changed {
        emit_overlay(app, "liner://overlay-theme-changed", theme);
    }
    if let Some(value) = always_on_top {
        if let Some(window) = overlay_window(app) {
            apply_always_on_top(&window, value);
        }
    }
    if bounds_changed {
        let (width, height, position, visible) = {
            let inner = state.inner.lock().unwrap();
            (
                inner.settings.width,
                inner.settings.height,
                inner.settings.position.clone(),
                inner.visible,
            )
        };
        if size_changed {
            emit_overlay(
                app,
                "liner://overlay-size-changed",
                json!({ "width": width, "height": height }),
            );
        }
        if visible {
            if let Some(window) = overlay_window(app) {
                let (x, y) = overlay_bounds(app, width, &position);
                apply_bounds(&window, x, y, width, height);
            }
        }
    }

    save_settings(&state);
}

fn on_main<T: Send + 'static>(
    app: AppHandle,
    f: impl FnOnce(&AppHandle) -> T + Send + 'static,
) -> Option<T> {
    let (tx, rx) = std::sync::mpsc::channel();
    let handle = app.clone();
    if app
        .run_on_main_thread(move || {
            let _ = tx.send(f(&handle));
        })
        .is_err()
    {
        return None;
    }
    rx.recv().ok()
}

#[tauri::command]
pub async fn overlay_update_state(app: AppHandle, state: Value) -> bool {
    on_main(app, move |app| {
        let overlay = app.state::<OverlayState>();
        let (authenticated, visible, manual_open) = {
            let mut inner = overlay.inner.lock().unwrap();
            if !inner.authenticated {
                return false;
            }
            inner.latest_state = Some(state.clone());
            (true, inner.visible, inner.manual_open)
        };
        if !authenticated {
            return false;
        }
        let has_track = state
            .get("track")
            .map(|track| !track.is_null())
            .unwrap_or(false);
        if !has_track {
            if !manual_open && visible {
                close_overlay(app);
            }
            return false;
        }
        if visible {
            emit_overlay(app, "liner://overlay-state", state);
        }
        true
    })
    .unwrap_or(false)
}

#[tauri::command]
pub fn overlay_ready(app: AppHandle) -> bool {
    let overlay = app.state::<OverlayState>();
    let (latest, locked, theme, visible) = {
        let inner = overlay.inner.lock().unwrap();
        (
            inner.latest_state.clone(),
            inner.locked,
            inner.settings.theme.clone(),
            inner.visible,
        )
    };
    if let Some(latest) = latest {
        emit_overlay(&app, "liner://overlay-state", latest);
    }
    emit_overlay(&app, "liner://overlay-lock-state", locked);
    emit_overlay(&app, "liner://overlay-theme-changed", theme);
    emit_overlay(&app, "liner://overlay-visibility", visible);
    true
}

#[tauri::command]
pub async fn overlay_send_action(app: AppHandle, action: Value) {
    on_main(app, move |app| {
        match action.get("type").and_then(Value::as_str) {
            Some("closeOverlay") => close_overlay(app),
            Some("focusMainWindow") => focus_main_window(app),
            _ => emit_main(app, "liner://overlay-action", action),
        }
    });
}

#[tauri::command]
pub async fn overlay_toggle(app: AppHandle) -> bool {
    // Creating a WebView window from inside `run_on_main_thread` deadlocks the
    // main thread. Tauri dispatches window operations to the main thread
    // itself, so the command can call this directly from the async runtime.
    toggle_overlay(&app)
}

#[tauri::command]
pub fn overlay_is_open(app: AppHandle) -> bool {
    app.state::<OverlayState>().inner.lock().unwrap().visible
}

#[tauri::command]
pub async fn overlay_close(app: AppHandle) {
    on_main(app, |app| close_overlay(app));
}

#[tauri::command]
pub fn overlay_pause_shortcuts(app: AppHandle, paused: bool) {
    {
        let state = app.state::<OverlayState>();
        let mut inner = state.inner.lock().unwrap();
        if inner.shortcuts_paused == paused {
            return;
        }
        inner.shortcuts_paused = paused;
    }
    if paused {
        let _ = app.global_shortcut().unregister_all();
        let state = app.state::<OverlayState>();
        let mut inner = state.inner.lock().unwrap();
        inner.status.clear();
        let snapshot = inner.status.clone();
        drop(inner);
        emit_main(&app, "liner://shortcuts-status", snapshot);
    } else {
        register_shortcuts(&app);
    }
}

#[tauri::command]
pub fn overlay_get_initial_state(app: AppHandle) -> Option<Value> {
    let state = app.state::<OverlayState>();
    let inner = state.inner.lock().unwrap();
    if !inner.authenticated {
        return None;
    }
    inner.latest_state.clone()
}

#[tauri::command]
pub fn overlay_get_size(app: AppHandle) -> OverlaySize {
    let state = app.state::<OverlayState>();
    let inner = state.inner.lock().unwrap();
    OverlaySize {
        width: inner.settings.width,
        height: inner.settings.height,
    }
}

#[tauri::command]
pub async fn overlay_resize_window(app: AppHandle, width: f64, height: f64) {
    on_main(app, move |app| {
        let state = app.state::<OverlayState>();
        let (width, height) = normalized_size(width, height);
        {
            let mut inner = state.inner.lock().unwrap();
            inner.settings.width = width;
            inner.settings.height = height;
        }
        if let Some(window) = overlay_window(app) {
            let position = {
                let inner = state.inner.lock().unwrap();
                inner.settings.position.clone()
            };
            let (x, y) = overlay_bounds(app, width, &position);
            apply_bounds(&window, x, y, width, height);
        }
        emit_overlay(
            app,
            "liner://overlay-size-changed",
            json!({ "width": width, "height": height }),
        );
        save_settings(&state);
    });
}

#[tauri::command]
pub fn overlay_get_theme(app: AppHandle) -> String {
    app.state::<OverlayState>()
        .inner
        .lock()
        .unwrap()
        .settings
        .theme
        .clone()
}

#[tauri::command]
pub fn overlay_get_locked(app: AppHandle) -> bool {
    app.state::<OverlayState>().inner.lock().unwrap().locked
}

#[tauri::command]
pub async fn overlay_set_locked(app: AppHandle, locked: bool) -> bool {
    on_main(app, move |app| {
        let state = app.state::<OverlayState>();
        {
            let mut inner = state.inner.lock().unwrap();
            inner.locked = locked;
        }
        if let Some(window) = overlay_window(app) {
            apply_lock(&window, locked);
        }
        emit_overlay(app, "liner://overlay-lock-state", locked);
        locked
    })
    .unwrap_or(false)
}

#[tauri::command]
pub async fn overlay_toggle_lock(app: AppHandle) -> bool {
    on_main(app, |app| toggle_lock(app)).unwrap_or(false)
}

#[tauri::command]
pub async fn overlay_update_settings(app: AppHandle, settings: OverlaySettingsPatch) {
    on_main(app, move |app| apply_settings(app, settings));
}

#[tauri::command]
pub fn overlay_set_authenticated(app: AppHandle, authenticated: bool) {
    let state = app.state::<OverlayState>();
    let was;
    {
        let mut inner = state.inner.lock().unwrap();
        was = inner.authenticated;
        inner.authenticated = authenticated;
    }
    if !authenticated {
        close_overlay(&app);
        if let Some(window) = overlay_window(&app) {
            let _ = window.destroy();
        }
    } else if !was {
        register_shortcuts(&app);
    }
}

#[tauri::command]
pub fn shortcuts_get_status(app: AppHandle) -> HashMap<String, String> {
    app.state::<OverlayState>()
        .inner
        .lock()
        .unwrap()
        .status
        .clone()
}

/// Called from the main window event loop: the window got minimized.
pub fn on_main_minimized(app: &AppHandle) {
    let state = app.state::<OverlayState>();
    let (authenticated, enabled, auto_show) = {
        let inner = state.inner.lock().unwrap();
        (
            inner.authenticated,
            inner.settings.enabled,
            inner.settings.auto_show_on_minimize,
        )
    };
    if authenticated && enabled && auto_show {
        show_overlay(app, false);
    }
}

/// Restore/close cleanup when the main window comes back.
pub fn on_main_restored(app: &AppHandle) {
    let state = app.state::<OverlayState>();
    if let Some(window) = overlay_window(app) {
        let always_on_top = state.inner.lock().unwrap().settings.always_on_top;
        apply_always_on_top(&window, always_on_top);
    }
}

pub fn register_initial_shortcuts(app: &AppHandle) {
    register_shortcuts(app);
}
