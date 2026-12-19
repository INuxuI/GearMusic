use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

const OVERLAY_LABEL: &str = "overlay";
const MAIN_LABEL: &str = "main";
const OVERLAY_TITLE: &str = "GearMusic Overlay";
const OVERLAY_MARGIN: f64 = 20.0;
const MIN_WIDTH: f64 = 200.0;
const MIN_HEIGHT: f64 = 56.0;
const MAX_WIDTH: f64 = 800.0;
const MAX_HEIGHT: f64 = 420.0;
const SEEK_STEP_MS: i64 = 5_000;

/// Opt-in overlay diagnostics. Set `GEARMUSIC_OVERLAY_DEBUG=1` to append
/// timestamped lines to `%TEMP%\gearmusic-overlay.log`. Off by default, so a
/// normal run performs no extra I/O.
pub(crate) fn debug_log(message: &str) {
    if std::env::var_os("GEARMUSIC_OVERLAY_DEBUG").is_none() {
        return;
    }
    let elapsed = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or(0);
    let path = std::env::temp_dir().join("gearmusic-overlay.log");
    if let Ok(mut file) = fs::OpenOptions::new().create(true).append(true).open(path) {
        let _ = writeln!(file, "{elapsed} {message}");
    }
}

/// `CalculateNativeWinOcclusion` and `--disable-backgrounding-occluded-windows`
/// in the main window's `additionalBrowserArgs` keep Chromium from suspending the
/// overlay renderer while the window is hidden or covered. A suspended renderer
/// can hand a stale white surface back to the compositor on the first move/resize
/// after the overlay reappears.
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
    /// Real window position in logical pixels, recorded after a user drag. When
    /// present, it wins over the `position` anchor so moving the overlay then
    /// disabling/re-enabling it restores the exact spot.
    #[serde(default)]
    pub x: Option<f64>,
    #[serde(default)]
    pub y: Option<f64>,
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
            x: None,
            y: None,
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
    /// True when the overlay was opened automatically by the
    /// "show on minimize" setting. Restoring the main window closes it again,
    /// like Electron's `wasAutoOpened` flag.
    pub auto_opened: bool,
    /// True once the overlay renderer reported that its first frame is
    /// mounted. Until then the window stays hidden so the user never sees
    /// WebView2's white startup surface.
    pub content_ready: bool,
    /// A show request arrived before the renderer was ready. It is revealed as
    /// soon as `overlay_ready` (or the page-load fallback) fires.
    pub pending_show: bool,
    /// The main window was minimized while the Apple Music session was still
    /// being validated. `on_main_minimized` cannot show the overlay yet, so the
    /// warm-up path honors this request once the window exists.
    pub pending_auto_show: bool,
    pub shortcuts_paused: bool,
    pub status: HashMap<String, String>,
    pub settings_path: PathBuf,
}

pub struct OverlayState {
    pub inner: Mutex<OverlayInner>,
    /// Bumped every time a new overlay window is created. Background timers
    /// use it to ignore a window that was destroyed and rebuilt meanwhile.
    pub window_generation: AtomicU64,
    /// Guards window creation. Two warm-up timers can wake at the same time and
    /// both see no overlay before Tauri registers the first window; without
    /// this guard they build two native windows with the same label and leave
    /// an orphan hidden window behind.
    pub creating: AtomicBool,
    /// A show request arrived while another thread was creating the window.
    /// A background retry reveals it as soon as the window exists.
    pub show_retry_pending: AtomicBool,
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
                auto_opened: false,
                content_ready: false,
                pending_show: false,
                pending_auto_show: false,
                shortcuts_paused: false,
                status: HashMap::new(),
                settings_path,
            }),
            window_generation: AtomicU64::new(0),
            creating: AtomicBool::new(false),
            show_retry_pending: AtomicBool::new(false),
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
    match (settings.x, settings.y) {
        (Some(x), Some(y)) if x.is_finite() && y.is_finite() => {}
        _ => {
            settings.x = None;
            settings.y = None;
        }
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
        let inner = state
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        (inner.settings_path.clone(), inner.settings.clone())
    };
    if let Ok(raw) = serde_json::to_string_pretty(&payload) {
        if let Some(parent) = path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let _ = fs::write(path, raw);
    }
}

struct PositionSaveState {
    generation: u64,
    pending: bool,
}

static POSITION_SAVE: Mutex<PositionSaveState> = Mutex::new(PositionSaveState {
    generation: 0,
    pending: false,
});

/// A drag emits one `Moved` event per pixel. The in-memory position updates
/// immediately; the settings file is written once the window settles so a drag
/// does not hammer the disk.
fn schedule_position_save(app: &AppHandle) {
    let start_worker = {
        let mut state = POSITION_SAVE
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        state.generation = state.generation.wrapping_add(1);
        if state.pending {
            false
        } else {
            state.pending = true;
            true
        }
    };
    if !start_worker {
        return;
    }

    let app = app.clone();
    std::thread::spawn(move || loop {
        let generation = POSITION_SAVE
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .generation;
        std::thread::sleep(Duration::from_millis(350));
        let finished = {
            let mut state = POSITION_SAVE
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            if state.generation == generation {
                state.pending = false;
                true
            } else {
                false
            }
        };
        if finished {
            save_settings(&app.state::<OverlayState>());
            break;
        }
    });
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
    crate::tray::show_main(app);
}

fn normalized_size(width: f64, height: f64) -> (f64, f64) {
    (
        width.clamp(MIN_WIDTH, MAX_WIDTH).round(),
        height.clamp(MIN_HEIGHT, MAX_HEIGHT).round(),
    )
}

/// True when enough of the saved rectangle is still on an attached monitor.
/// A position left over from a disconnected display is ignored and the anchor
/// recomputes a visible spot instead.
fn saved_position_is_visible(app: &AppHandle, x: f64, y: f64, width: f64, height: f64) -> bool {
    let monitors = match app.available_monitors() {
        Ok(monitors) if !monitors.is_empty() => monitors,
        _ => return true,
    };
    const MIN_VISIBLE: f64 = 24.0;
    monitors.iter().any(|monitor| {
        let scale = monitor.scale_factor();
        let origin = monitor.position().to_logical::<f64>(scale);
        let size = monitor.size().to_logical::<f64>(scale);
        x + width - MIN_VISIBLE > origin.x
            && x + MIN_VISIBLE < origin.x + size.width
            && y + height - MIN_VISIBLE > origin.y
            && y + MIN_VISIBLE < origin.y + size.height
    })
}

/// Bottom-left work-area anchored placement, matching the Electron manager.
/// A position saved from an earlier drag takes precedence while it is still
/// visible on an attached monitor.
fn overlay_bounds(
    app: &AppHandle,
    width: f64,
    height: f64,
    position: &str,
    saved_x: Option<f64>,
    saved_y: Option<f64>,
) -> (f64, f64) {
    if let (Some(x), Some(y)) = (saved_x, saved_y) {
        if saved_position_is_visible(app, x, y, width, height) {
            return (x.round(), y.round());
        }
    }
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

/// `apply_bounds` moves the window programmatically (show, reveal, preset
/// change). `Moved` fires for those too, and they must not overwrite the
/// position the user dragged to.
static POSITION_APPLY_UNTIL: Mutex<Option<Instant>> = Mutex::new(None);

fn position_apply_suppressed() -> bool {
    POSITION_APPLY_UNTIL
        .lock()
        .map(|until| until.map(|until| Instant::now() < until).unwrap_or(false))
        .unwrap_or(false)
}

fn apply_bounds(window: &WebviewWindow, x: f64, y: f64, width: f64, height: f64) {
    if let Ok(mut until) = POSITION_APPLY_UNTIL.lock() {
        *until = Some(Instant::now() + Duration::from_millis(600));
    }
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
        if let Some(hwnd) = overlay_root_hwnd(window) {
            #[link(name = "user32")]
            extern "system" {
                fn ShowWindow(hwnd: *mut std::ffi::c_void, cmd: i32) -> i32;
            }
            const SW_SHOWNOACTIVATE: i32 = 4;
            unsafe {
                ShowWindow(hwnd, SW_SHOWNOACTIVATE);
            }
            return;
        }
    }
    let _ = window.show();
}

/// Resolve the top-level window. `WebviewWindow::hwnd()` can point at the
/// WebView2 child; hiding or showing that child does not change the window the
/// user actually sees.
#[cfg(windows)]
fn overlay_root_hwnd(window: &WebviewWindow) -> Option<*mut std::ffi::c_void> {
    #[link(name = "user32")]
    extern "system" {
        fn GetAncestor(hwnd: *mut std::ffi::c_void, flags: u32) -> *mut std::ffi::c_void;
    }
    const GA_ROOT: u32 = 2;
    let hwnd = window.hwnd().ok()?;
    let root = unsafe { GetAncestor(hwnd.0, GA_ROOT) };
    Some(if root.is_null() { hwnd.0 } else { root })
}

/// Keep the overlay out of the taskbar and Alt-Tab switcher.
///
/// `WS_EX_NOACTIVATE` is permanent: clicking the overlay must not promote it
/// to the foreground window, otherwise Windows starts showing its thumbnail in
/// the GearMusic taskbar flyout ("GearMusic Overlay"). The lock only toggles
/// click-through on top of these styles.
#[cfg(windows)]
fn mark_tool_window(window: &WebviewWindow) {
    use windows::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, SetWindowLongPtrW, GWL_EXSTYLE, WS_EX_APPWINDOW, WS_EX_NOACTIVATE,
        WS_EX_TOOLWINDOW,
    };
    if let Ok(hwnd) = window.hwnd() {
        unsafe {
            let style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            let style = (style | WS_EX_TOOLWINDOW.0 as isize | WS_EX_NOACTIVATE.0 as isize)
                & !(WS_EX_APPWINDOW.0 as isize);
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, style);
        }
    }
    remove_from_taskbar(window);
}

/// Explicitly delete the overlay tab from the shell taskbar list. A tool
/// window is normally excluded already, but Windows still groups it with the
/// main GearMusic window when the main window is hidden to the tray; deleting
/// the tab removes the "GearMusic Overlay" thumbnail from that flyout.
#[cfg(windows)]
fn remove_from_taskbar(window: &WebviewWindow) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_INPROC_SERVER,
        COINIT_APARTMENTTHREADED,
    };
    use windows::Win32::UI::Shell::{ITaskbarList, TaskbarList};

    let Some(raw) = overlay_root_hwnd(window) else {
        return;
    };
    unsafe {
        let initialized = CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok();
        if let Ok(list) =
            CoCreateInstance::<_, ITaskbarList>(&TaskbarList, None, CLSCTX_INPROC_SERVER)
        {
            let _ = list.HrInit();
            let _ = list.DeleteTab(HWND(raw));
        }
        if initialized {
            CoUninitialize();
        }
    }
}

/// Tao always creates windows with `WS_CAPTION` in the base style, even with
/// `decorations(false)`. Windows then paints the minimize/maximize/close
/// buttons over the transparent overlay. Remove the caption and system-menu
/// bits after creation so the overlay is truly frameless; `WS_THICKFRAME` is
/// kept for native edge resizing.
#[cfg(windows)]
fn strip_overlay_caption(window: &WebviewWindow) {
    use windows::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, SetWindowLongPtrW, SetWindowPos, GWL_STYLE, SWP_FRAMECHANGED,
        SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, WS_CAPTION, WS_MAXIMIZEBOX,
        WS_MINIMIZEBOX, WS_SYSMENU,
    };
    let Ok(hwnd) = window.hwnd() else {
        return;
    };
    unsafe {
        let remove = (WS_CAPTION.0 | WS_SYSMENU.0 | WS_MINIMIZEBOX.0 | WS_MAXIMIZEBOX.0) as isize;
        let style = GetWindowLongPtrW(hwnd, GWL_STYLE);
        SetWindowLongPtrW(hwnd, GWL_STYLE, style & !remove);
        let _ = SetWindowPos(
            hwnd,
            None,
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
        );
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
    #[cfg(windows)]
    {
        use windows::Win32::Foundation::{COLORREF, HWND};
        use windows::Win32::UI::WindowsAndMessaging::{
            GetWindowLongPtrW, SetLayeredWindowAttributes, SetWindowLongPtrW, SetWindowPos,
            GWL_EXSTYLE, LWA_ALPHA, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
            SWP_NOZORDER, WS_EX_LAYERED, WS_EX_TRANSPARENT,
        };

        let Some(raw) = overlay_root_hwnd(window) else {
            return;
        };
        let hwnd = HWND(raw);
        // Tao's `set_ignore_cursor_events` adds WS_EX_LAYERED without calling
        // SetLayeredWindowAttributes. Windows then treats the window as fully
        // transparent, which is why locking used to make the overlay vanish.
        // Apply the styles ourselves and keep alpha at 255 so only the mouse
        // input passes through. `WS_EX_NOACTIVATE` is permanent (set by
        // `mark_tool_window`), so unlocking leaves the overlay out of the
        // taskbar/Alt-Tab and never steals focus.
        let lock_styles = (WS_EX_TRANSPARENT.0 | WS_EX_LAYERED.0) as isize;
        unsafe {
            let mut style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            if locked {
                style |= lock_styles;
            } else {
                style &= !lock_styles;
            }
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, style);
            if locked {
                let _ = SetLayeredWindowAttributes(hwnd, COLORREF(0), 255, LWA_ALPHA);
            }
            let _ = SetWindowPos(
                hwnd,
                None,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
            );
        }
    }
    #[cfg(not(windows))]
    {
        let _ = window.set_ignore_cursor_events(locked);
        let _ = window.set_focusable(!locked);
    }

    reset_overlay_background(window);
    let visible = window
        .app_handle()
        .state::<OverlayState>()
        .inner
        .lock()
        .map(|inner| inner.visible)
        .unwrap_or(false);
    if visible {
        schedule_overlay_recomposite(window, 150);
    }
}

/// The one-pixel recomposite below briefly changes the overlay width. Ignore
/// the resulting `Resized`/`Moved` events so they are never persisted as a
/// user resize or echoed back into the React layout.
///
/// A time-only guard is not enough: WebView2 can dispatch the `WM_SIZE` for
/// the synthetic width after the quiet window has elapsed. Keep the exact
/// transient size for a few seconds as well, otherwise the `+1` px nudge is
/// saved as the real overlay width (e.g. 260 -> 261).
struct NudgeGuard {
    quiet_until: Instant,
    transient_width: f64,
    transient_height: f64,
    transient_until: Instant,
}

static NUDGE_GUARD: Mutex<Option<NudgeGuard>> = Mutex::new(None);

fn nudge_guard_active() -> bool {
    NUDGE_GUARD
        .lock()
        .map(|guard| {
            guard
                .as_ref()
                .map(|guard| Instant::now() < guard.quiet_until)
                .unwrap_or(false)
        })
        .unwrap_or(false)
}

fn nudge_event_is_artifact(width: f64, height: f64) -> bool {
    let Ok(guard) = NUDGE_GUARD.lock() else {
        return false;
    };
    let Some(guard) = guard.as_ref() else {
        return false;
    };
    let now = Instant::now();
    if now < guard.quiet_until {
        return true;
    }
    now < guard.transient_until
        && (width - guard.transient_width).abs() < 0.5
        && (height - guard.transient_height).abs() < 0.5
}

fn begin_nudge_guard(transient_width: f64, transient_height: f64) {
    if let Ok(mut guard) = NUDGE_GUARD.lock() {
        let now = Instant::now();
        *guard = Some(NudgeGuard {
            quiet_until: now + Duration::from_millis(750),
            transient_width,
            transient_height,
            transient_until: now + Duration::from_secs(5),
        });
    }
}

/// Force WebView2 to re-composite the window surface.
///
/// `set_background_color` only updates the controller's default color; it does
/// not make WebView2 repaint a surface that already contains an opaque white
/// frame. A one-pixel width change followed immediately by the original size
/// makes WebView2 process two real resizes (219 then 218), which re-renders the
/// alpha channel and removes the stale white gutter. The whole nudge happens
/// in two `SetWindowPos` calls, so the visible layout only changes for one
/// frame and the saved overlay size is untouched.
#[cfg(windows)]
fn nudge_overlay_window(window: &WebviewWindow) {
    use windows::Win32::Foundation::{HWND, RECT};
    use windows::Win32::UI::WindowsAndMessaging::{
        GetWindowRect, SetWindowPos, SWP_NOACTIVATE, SWP_NOZORDER,
    };

    let Some(raw) = overlay_root_hwnd(window) else {
        return;
    };
    let hwnd = HWND(raw);
    let mut rect = RECT::default();
    if unsafe { GetWindowRect(hwnd, &mut rect) }.is_err() {
        return;
    }
    let width = rect.right - rect.left;
    let height = rect.bottom - rect.top;
    if width <= 0 || height <= 0 {
        return;
    }

    let scale = window.scale_factor().unwrap_or(1.0);
    let scale = if scale > 0.0 { scale } else { 1.0 };
    begin_nudge_guard((width as f64 + 1.0) / scale, height as f64 / scale);
    unsafe {
        let _ = SetWindowPos(
            hwnd,
            None,
            rect.left,
            rect.top,
            width + 1,
            height,
            SWP_NOZORDER | SWP_NOACTIVATE,
        );
        let _ = SetWindowPos(
            hwnd,
            None,
            rect.left,
            rect.top,
            width,
            height,
            SWP_NOZORDER | SWP_NOACTIVATE,
        );
    }
}

#[cfg(not(windows))]
fn nudge_overlay_window(_window: &WebviewWindow) {}

/// Re-run the transparent-surface pass after a style or visibility transition
/// has settled. Nudging in the same message as a `WS_EX_LAYERED` change can
/// leave the gutter black until the next real resize, so wait one or two
/// frames before forcing the repaint.
fn schedule_overlay_recomposite(window: &WebviewWindow, delay_ms: u64) {
    let app = window.app_handle().clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(delay_ms));
        if let Some(window) = app.get_webview_window(OVERLAY_LABEL) {
            reset_overlay_background(&window);
            nudge_overlay_window(&window);
        }
    });
}

/// WebView2 can silently fall back to its opaque white default background
/// after the overlay surface is re-composited (first show, resize, lock style
/// change, theme/DPI change). The React page stays transparent, so the white
/// only shows in the transparent gutter around the card. Re-applying an
/// alpha-0 background forces WebView2 to repaint the surface transparent.
fn reset_overlay_background(window: &WebviewWindow) {
    let webview: &tauri::Webview<_> = window.as_ref();
    if let Err(error) = webview.set_background_color(Some(tauri::window::Color(0, 0, 0, 0))) {
        eprintln!("failed to reset overlay webview background: {error}");
        let window = window.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(250));
            let webview: &tauri::Webview<_> = window.as_ref();
            if let Err(error) = webview.set_background_color(Some(tauri::window::Color(0, 0, 0, 0)))
            {
                eprintln!("overlay webview background retry failed: {error}");
            }
        });
    }
}

struct ResizeResetState {
    generation: u64,
    pending: bool,
}

static RESIZE_RESET: Mutex<ResizeResetState> = Mutex::new(ResizeResetState {
    generation: 0,
    pending: false,
});

/// Native resizing/moving emits a burst of window events. Reset immediately on
/// the first one, then at most every 150 ms while the drag continues, and once
/// more after the window settles. This keeps the transparent background
/// enforced without dispatching a WebView2 call for every pixel of the drag.
fn schedule_overlay_background_reset(app: &AppHandle) {
    let start_worker = {
        let mut state = RESIZE_RESET
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        state.generation = state.generation.wrapping_add(1);
        if state.pending {
            false
        } else {
            state.pending = true;
            true
        }
    };

    if !start_worker {
        return;
    }

    if let Some(window) = app.get_webview_window(OVERLAY_LABEL) {
        reset_overlay_background(&window);
    }

    let app = app.clone();
    std::thread::spawn(move || loop {
        let generation = RESIZE_RESET
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .generation;
        std::thread::sleep(Duration::from_millis(150));
        if let Some(window) = app.get_webview_window(OVERLAY_LABEL) {
            reset_overlay_background(&window);
        }
        let finished = {
            let mut state = RESIZE_RESET
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            if state.generation == generation {
                state.pending = false;
                true
            } else {
                false
            }
        };
        if finished {
            // The drag has settled. Repaint once more so a stale opaque frame
            // cannot survive the final WM_SIZE. The guard ignores this nudge.
            if let Some(window) = app.get_webview_window(OVERLAY_LABEL) {
                nudge_overlay_window(&window);
            }
            break;
        }
    });
}

fn create_overlay_window(app: &AppHandle) -> Option<WebviewWindow> {
    let (enabled, authenticated, width, height, position, saved_x, saved_y, always_on_top, locked) = {
        let state = app.state::<OverlayState>();
        let inner = state
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        (
            inner.settings.enabled,
            inner.authenticated,
            inner.settings.width,
            inner.settings.height,
            inner.settings.position.clone(),
            inner.settings.x,
            inner.settings.y,
            inner.settings.always_on_top,
            inner.locked,
        )
    };
    if !enabled || !authenticated {
        return None;
    }

    // Any earlier page-load fallback must not mark the new window ready.
    let generation = app
        .state::<OverlayState>()
        .window_generation
        .fetch_add(1, Ordering::SeqCst)
        + 1;
    {
        let state = app.state::<OverlayState>();
        let mut inner = state
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        inner.content_ready = false;
        inner.pending_show = false;
    }

    let (x, y) = overlay_bounds(app, width, height, &position, saved_x, saved_y);
    let app_ready = app.clone();
    let mut builder =
        WebviewWindowBuilder::new(app, OVERLAY_LABEL, WebviewUrl::App("overlay.html".into()))
            .title(OVERLAY_TITLE)
            .inner_size(width, height)
            .min_inner_size(MIN_WIDTH, MIN_HEIGHT)
            .max_inner_size(MAX_WIDTH, MAX_HEIGHT)
            .position(x, y)
            .decorations(false)
            .transparent(true)
            // `WS_EX_NOREDIRECTIONBITMAP`: the window has no DWM redirection surface,
            // so a native move/resize cannot blit a stale opaque frame (the white
            // rectangle seen when grabbing the overlay right after a reopen). Tauri
            // forwards this builder flag to tao for runtime-created windows.
            .no_redirection_bitmap(true)
            .background_color(tauri::window::Color(0, 0, 0, 0))
            .resizable(true)
            .always_on_top(always_on_top)
            .skip_taskbar(true)
            .shadow(false)
            .focused(false)
            .visible(false)
            .user_agent(USER_AGENT)
            .on_page_load(move |window, payload| {
                if payload.event() != tauri::webview::PageLoadEvent::Finished {
                    return;
                }
                reset_overlay_background(&window);
                nudge_overlay_window(&window);
                let state = app_ready.state::<OverlayState>();
                let (latest, locked, theme, visible) = {
                    let inner = state
                        .inner
                        .lock()
                        .unwrap_or_else(|poisoned| poisoned.into_inner());
                    (
                        inner.latest_state.clone(),
                        inner.locked,
                        inner.settings.theme.clone(),
                        inner.visible,
                    )
                };
                if let Some(latest) = latest {
                    let _ = window.emit("gearmusic://overlay-state", latest);
                }
                let _ = window.emit("gearmusic://overlay-lock-state", locked);
                let _ = window.emit("gearmusic://overlay-theme-changed", theme);
                let _ = window.emit("gearmusic://overlay-visibility", visible);

                // Routes that never call `overlay_ready` (for example when the overlay
                // route bails out without a local profile) must not leave a pending
                // show hidden forever. Electron uses the same 1.5 s fallback.
                let fallback_app = app_ready.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_millis(1500));
                    let state = fallback_app.state::<OverlayState>();
                    if state.window_generation.load(Ordering::SeqCst) != generation {
                        return;
                    }
                    let ready = state
                        .inner
                        .lock()
                        .unwrap_or_else(|poisoned| poisoned.into_inner())
                        .content_ready;
                    if !ready && fallback_app.get_webview_window(OVERLAY_LABEL).is_some() {
                        mark_overlay_content_ready(&fallback_app);
                    }
                });
            });

    if let Some(args) = crate::main_browser_args(app) {
        builder = builder.additional_browser_args(&args);
    }

    let window = match builder.build() {
        Ok(window) => window,
        Err(_) => return None,
    };

    #[cfg(windows)]
    mark_tool_window(&window);
    #[cfg(windows)]
    strip_overlay_caption(&window);

    apply_always_on_top(&window, always_on_top);
    apply_lock(&window, locked);

    let app_handle = app.clone();
    window.on_window_event(move |event| {
        if let tauri::WindowEvent::Resized(size) = event {
            if size.width == 0 || size.height == 0 || nudge_guard_active() {
                return;
            }
            let state = app_handle.state::<OverlayState>();
            let scale = app_handle
                .get_webview_window(OVERLAY_LABEL)
                .and_then(|window| window.scale_factor().ok())
                .unwrap_or(1.0);
            let logical = size.to_logical::<f64>(scale);
            if nudge_event_is_artifact(logical.width, logical.height) {
                return;
            }
            let mut inner = state
                .inner
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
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
                "gearmusic://overlay-size-changed",
                json!({ "width": width, "height": height }),
            );
            save_settings(&app_handle.state::<OverlayState>());
            schedule_overlay_background_reset(&app_handle);
        }
        if matches!(event, tauri::WindowEvent::Moved(_)) {
            if nudge_guard_active() || position_apply_suppressed() {
                return;
            }
            let Some(window) = app_handle.get_webview_window(OVERLAY_LABEL) else {
                return;
            };
            let (visible, width, height) = {
                let state = app_handle.state::<OverlayState>();
                let inner = state
                    .inner
                    .lock()
                    .unwrap_or_else(|poisoned| poisoned.into_inner());
                (inner.visible, inner.settings.width, inner.settings.height)
            };
            if !visible {
                return;
            }
            let scale = window.scale_factor().unwrap_or(1.0);
            let scale = if scale > 0.0 { scale } else { 1.0 };
            let Ok(physical) = window.outer_position() else {
                return;
            };
            let logical = physical.to_logical::<f64>(scale);
            let x = logical.x.round();
            let y = logical.y.round();
            if !saved_position_is_visible(&app_handle, x, y, width, height) {
                return;
            }
            let changed = {
                let state = app_handle.state::<OverlayState>();
                let mut inner = state
                    .inner
                    .lock()
                    .unwrap_or_else(|poisoned| poisoned.into_inner());
                let changed = !inner
                    .settings
                    .x
                    .map(|value| (value - x).abs() < 0.5)
                    .unwrap_or(false)
                    || !inner
                        .settings
                        .y
                        .map(|value| (value - y).abs() < 0.5)
                        .unwrap_or(false);
                if changed {
                    inner.settings.x = Some(x);
                    inner.settings.y = Some(y);
                }
                changed
            };
            if changed {
                schedule_position_save(&app_handle);
            }
            schedule_overlay_background_reset(&app_handle);
        }
        if matches!(
            event,
            tauri::WindowEvent::ThemeChanged(_) | tauri::WindowEvent::ScaleFactorChanged { .. }
        ) {
            if let Some(window) = app_handle.get_webview_window(OVERLAY_LABEL) {
                reset_overlay_background(&window);
                nudge_overlay_window(&window);
            }
        }
    });

    Some(window)
}

/// Resets the creation guard even if `create_overlay_window` panics, so a
/// failed build cannot lock the overlay out for the rest of the session.
struct CreatingGuard<'a>(&'a AtomicBool);

impl Drop for CreatingGuard<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

fn ensure_overlay_window(app: &AppHandle) -> Option<WebviewWindow> {
    if let Some(window) = overlay_window(app) {
        return Some(window);
    }

    let state = app.state::<OverlayState>();
    if state
        .creating
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        // Another thread is already building the window. The caller decides
        // whether to retry (show) or simply return (warm-up).
        return None;
    }
    let _guard = CreatingGuard(&state.creating);

    // The other creator may have finished between the first check and the
    // guard, in which case its window is now registered.
    if let Some(window) = overlay_window(app) {
        return Some(window);
    }
    create_overlay_window(app)
}

/// Reveal the overlay once its renderer has painted. Keeping the window hidden
/// until then is what removes WebView2's white startup surface: the first frame
/// the user sees is the rendered card.
fn reveal_overlay(app: &AppHandle) {
    let state = app.state::<OverlayState>();
    let (visible, width, height, position, saved_x, saved_y, always_on_top, locked) = {
        let inner = state
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        (
            inner.visible,
            inner.settings.width,
            inner.settings.height,
            inner.settings.position.clone(),
            inner.settings.x,
            inner.settings.y,
            inner.settings.always_on_top,
            inner.locked,
        )
    };
    if !visible {
        return;
    }
    let Some(window) = overlay_window(app) else {
        return;
    };

    let (x, y) = overlay_bounds(app, width, height, &position, saved_x, saved_y);
    apply_bounds(&window, x, y, width, height);
    apply_always_on_top(&window, always_on_top);
    apply_lock(&window, locked);

    let latest = state
        .inner
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .latest_state
        .clone();
    if let Some(latest) = latest {
        emit_overlay(app, "gearmusic://overlay-state", latest);
    }
    #[cfg(windows)]
    mark_tool_window(&window);
    #[cfg(windows)]
    strip_overlay_caption(&window);
    // Repaint while the window is still hidden: the first visible frame is
    // then composed from a fresh transparent surface instead of a white one.
    reset_overlay_background(&window);
    nudge_overlay_window(&window);
    show_inactive(&window);
    #[cfg(windows)]
    remove_from_taskbar(&window);

    // A second pass after the first composition catches the white surface
    // WebView2 sometimes creates while the window becomes visible.
    let app_late = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(250));
        if let Some(window) = app_late.get_webview_window(OVERLAY_LABEL) {
            reset_overlay_background(&window);
            nudge_overlay_window(&window);
        }
    });
}

/// Called by `overlay_ready` (and by the page-load fallback): the renderer has
/// mounted its first frame, so a pending show can finally be revealed.
fn mark_overlay_content_ready(app: &AppHandle) {
    let state = app.state::<OverlayState>();
    let pending = {
        let mut inner = state
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        inner.content_ready = true;
        let pending = inner.pending_show;
        inner.pending_show = false;
        pending
    };
    if pending {
        reveal_overlay(app);
    }
}

/// Electron warms the hidden overlay shortly after sign-in, then destroys it
/// after 30 s of inactivity. The warm WebView2 keeps the first Alt+O or
/// minimize instant while still freeing the renderer when it is not needed.
fn schedule_overlay_warm(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(600));
        let state = app.state::<OverlayState>();
        let (authenticated, enabled, auto_show) = {
            let inner = state
                .inner
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            (
                inner.authenticated,
                inner.settings.enabled,
                inner.settings.auto_show_on_minimize,
            )
        };
        if !authenticated || !enabled || !auto_show {
            debug_log(&format!(
                "warm skipped auth={authenticated} enabled={enabled} auto={auto_show}"
            ));
            return;
        }
        if overlay_window(&app).is_some() {
            debug_log("warm skipped: overlay window exists");
            return;
        }
        if ensure_overlay_window(&app).is_none() {
            debug_log("warm failed: could not create overlay window");
            return;
        }
        schedule_overlay_idle_destroy(&app);

        // Honor a minimize that happened before authentication completed. The
        // event was recorded by `on_main_minimized`; showing now keeps the
        // "overlay on minimize" behavior instead of silently dropping it.
        let pending_minimize = app
            .state::<OverlayState>()
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .pending_auto_show;
        if pending_minimize {
            debug_log("warm replaying pending auto-show");
            // `show_overlay` clears the flag when it actually shows. A cold
            // start may not have a track yet, in which case the request stays
            // pending until the first `overlay_update_state` with a track.
            show_overlay(&app, false);
        } else {
            debug_log("warm ready, no pending auto-show");
        }
    });
}

fn schedule_overlay_idle_destroy(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(30));
        let state = app.state::<OverlayState>();
        let busy = {
            let inner = state
                .inner
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            inner.visible || inner.pending_show
        };
        if busy {
            return;
        }
        if let Some(window) = overlay_window(&app) {
            let _ = window.destroy();
        }
        let mut inner = state
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        inner.content_ready = false;
    });
}

fn show_overlay(app: &AppHandle, force: bool) -> bool {
    let state = app.state::<OverlayState>();
    let (
        enabled,
        authenticated,
        has_track,
        width,
        height,
        position,
        saved_x,
        saved_y,
        always_on_top,
        locked,
    ) = {
        let inner = state
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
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
            inner.settings.x,
            inner.settings.y,
            inner.settings.always_on_top,
            inner.locked,
        )
    };
    if !enabled || !authenticated {
        debug_log(&format!(
            "show force={force} refused: enabled={enabled} auth={authenticated} track={has_track}"
        ));
        return false;
    }
    if !force && !has_track {
        debug_log("show refused: no track");
        return false;
    }

    #[cfg(windows)]
    let previous_foreground = foreground_window();

    let Some(window) = ensure_overlay_window(app) else {
        debug_log("show deferred: overlay window not ready");
        // A warm-up timer or another show is creating the window right now.
        // Do not block the UI thread; retry on a worker once it exists.
        schedule_overlay_show_retry(app, force);
        return false;
    };

    let (x, y) = overlay_bounds(app, width, height, &position, saved_x, saved_y);
    apply_bounds(&window, x, y, width, height);
    apply_always_on_top(&window, always_on_top);
    apply_lock(&window, locked);

    let ready = {
        let mut inner = state
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        inner.visible = true;
        // Any successful show (manual or minimize-triggered) satisfies a
        // deferred auto-show request.
        inner.pending_auto_show = false;
        // Only a minimize-triggered show is auto-closed when the main window
        // comes back. Set it here so a deferred retry behaves like the direct
        // call did.
        if !force {
            inner.auto_opened = true;
        }
        inner.manual_open = force || inner.manual_open;
        if inner.content_ready {
            true
        } else {
            inner.pending_show = true;
            false
        }
    };

    let latest = state
        .inner
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .latest_state
        .clone();
    if let Some(latest) = latest {
        emit_overlay(app, "gearmusic://overlay-state", latest);
    }
    emit_overlay(app, "gearmusic://overlay-visibility", true);

    if ready {
        reveal_overlay(app);
    } else {
        // Electron parity: reveal anyway after 2.5 s so a renderer that never
        // reports ready cannot leave the shortcut looking broken.
        let app_late = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(2500));
            let state = app_late.state::<OverlayState>();
            let should_reveal = {
                let mut inner = state
                    .inner
                    .lock()
                    .unwrap_or_else(|poisoned| poisoned.into_inner());
                if inner.pending_show {
                    inner.pending_show = false;
                    inner.content_ready = true;
                    true
                } else {
                    false
                }
            };
            if should_reveal {
                reveal_overlay(&app_late);
            }
        });
    }

    #[cfg(windows)]
    restore_foreground(previous_foreground);

    debug_log(&format!("show force={force} accepted ready={ready}"));
    true
}

/// A show can land while a warm-up thread is creating the window. Blocking the
/// caller would deadlock: the creator needs the UI thread to finish `build()`.
/// Poll from a worker instead and show once the window exists.
fn schedule_overlay_show_retry(app: &AppHandle, force: bool) {
    let state = app.state::<OverlayState>();
    if state.show_retry_pending.swap(true, Ordering::SeqCst) {
        return;
    }

    let app = app.clone();
    std::thread::spawn(move || {
        for _ in 0..50 {
            std::thread::sleep(Duration::from_millis(50));
            let state = app.state::<OverlayState>();
            let (enabled, authenticated) = {
                let inner = state
                    .inner
                    .lock()
                    .unwrap_or_else(|poisoned| poisoned.into_inner());
                (inner.settings.enabled, inner.authenticated)
            };
            if !enabled || !authenticated {
                break;
            }
            if !force {
                // The user restored the main window before the warm-up
                // finished: do not pop the overlay afterwards.
                let still_minimized = app
                    .get_webview_window(MAIN_LABEL)
                    .and_then(|window| window.is_minimized().ok())
                    .unwrap_or(false);
                if !still_minimized {
                    break;
                }
            }
            if overlay_window(&app).is_some() {
                let shown = show_overlay(&app, force);
                if shown || overlay_window(&app).is_some() {
                    break;
                }
            }
        }
        app.state::<OverlayState>()
            .show_retry_pending
            .store(false, Ordering::SeqCst);
    });
}

fn close_overlay(app: &AppHandle) {
    {
        let state = app.state::<OverlayState>();
        let mut inner = state
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        inner.visible = false;
        inner.manual_open = false;
        inner.auto_opened = false;
        inner.pending_show = false;
    }
    emit_overlay(app, "gearmusic://overlay-visibility", false);
    if let Some(window) = overlay_window(app) {
        #[cfg(windows)]
        {
            // `show_inactive` uses Win32 directly, so Tauri's internal
            // visibility flag can still say "hidden". `window.hide()` may then
            // be a no-op; hide the real top-level window explicitly.
            if let Some(hwnd) = overlay_root_hwnd(&window) {
                #[link(name = "user32")]
                extern "system" {
                    fn ShowWindow(hwnd: *mut std::ffi::c_void, cmd: i32) -> i32;
                }
                const SW_HIDE: i32 = 0;
                unsafe {
                    ShowWindow(hwnd, SW_HIDE);
                }
            }
        }
        let _ = window.hide();
    }
    schedule_overlay_idle_destroy(app);
}

fn toggle_overlay(app: &AppHandle) -> bool {
    let state = app.state::<OverlayState>();
    let (enabled, authenticated, visible) = {
        let inner = state
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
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
        let inner = state
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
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
                // The global shortcut callback runs on the event-loop thread.
                // Building the overlay webview from there deadlocks because the
                // builder waits for that same loop. Hand the toggle to the
                // async runtime, exactly like the IPC command does.
                let app = app.clone();
                tauri::async_runtime::spawn(async move {
                    toggle_overlay(&app);
                });
            }
        }
        "quickLikeSong" => {
            if authenticated {
                emit_main(
                    app,
                    "gearmusic://overlay-action",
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
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .authenticated
    {
        return;
    }
    let action = if payload.is_null() {
        json!({ "type": kind })
    } else {
        json!({ "type": kind, "payload": payload })
    };
    emit_main(app, "gearmusic://overlay-action", action);
}

fn register_shortcuts(app: &AppHandle) {
    let state = app.state::<OverlayState>();
    let (bindings, paused) = {
        let inner = state
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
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
        let mut inner = state
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        for (action, status) in &statuses {
            inner.status.insert(action.clone(), status.clone());
        }
        let snapshot = inner.status.clone();
        drop(inner);
        emit_main(app, "gearmusic://shortcuts-status", snapshot);
    }
}

fn toggle_lock(app: &AppHandle) -> bool {
    let state = app.state::<OverlayState>();
    let locked = {
        let mut inner = state
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        inner.locked = !inner.locked;
        inner.locked
    };
    if let Some(window) = overlay_window(app) {
        apply_lock(&window, locked);
    }
    emit_overlay(app, "gearmusic://overlay-lock-state", locked);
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
    let mut warm = false;
    let mut idle_destroy = false;

    {
        let mut inner = state
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let settings = &mut inner.settings;

        if let Some(enabled) = patch.enabled {
            if settings.enabled != enabled {
                settings.enabled = enabled;
                if enabled {
                    should_register = true;
                    warm = true;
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
                // An explicit anchor choice replaces the remembered drag spot.
                settings.x = None;
                settings.y = None;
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
            if value {
                warm = true;
            }
            idle_destroy = true;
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
        emit_overlay(app, "gearmusic://overlay-theme-changed", theme);
    }
    if let Some(value) = always_on_top {
        if let Some(window) = overlay_window(app) {
            apply_always_on_top(&window, value);
            #[cfg(windows)]
            mark_tool_window(&window);
        }
    }
    if bounds_changed {
        let (width, height, position, saved_x, saved_y, visible) = {
            let inner = state
                .inner
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            (
                inner.settings.width,
                inner.settings.height,
                inner.settings.position.clone(),
                inner.settings.x,
                inner.settings.y,
                inner.visible,
            )
        };
        if size_changed {
            emit_overlay(
                app,
                "gearmusic://overlay-size-changed",
                json!({ "width": width, "height": height }),
            );
        }
        if visible {
            if let Some(window) = overlay_window(app) {
                let (x, y) = overlay_bounds(app, width, height, &position, saved_x, saved_y);
                apply_bounds(&window, x, y, width, height);
            }
        }
    }

    // Tauri rewrites the window styles when always-on-top or bounds change,
    // which drops the manual click-through bits. Restore them while locked.
    if always_on_top.is_some() || bounds_changed {
        if let Some(window) = overlay_window(app) {
            let locked = state
                .inner
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner())
                .locked;
            if locked {
                apply_lock(&window, true);
            }
        }
    }

    if warm {
        schedule_overlay_warm(app);
    }
    if idle_destroy
        && !state
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .visible
    {
        schedule_overlay_idle_destroy(app);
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
            let mut inner = overlay.inner.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
            // Keep the latest player state even before the auth command lands.
            // The renderer sends the restored track early; dropping it here
            // used to leave the warm overlay with no track to show.
            inner.latest_state = Some(state.clone());
            (inner.authenticated, inner.visible, inner.manual_open)
        };
        let has_track = state
            .get("track")
            .map(|track| !track.is_null())
            .unwrap_or(false);
        let pending_auto_show = overlay.inner.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).pending_auto_show;
        debug_log(&format!(
            "state auth={authenticated} track={has_track} pending={pending_auto_show} visible={visible}"
        ));
        if !authenticated {
            return false;
        }
        if !has_track {
            if !manual_open && visible {
                close_overlay(app);
            }
            return false;
        }
        // A minimize that happened during startup is kept until the player
        // restores a track. `show_overlay` clears the flag once it shows.
        if pending_auto_show {
            debug_log("state replaying pending auto-show");
            // This closure runs on the main thread (`on_main`). Creating the
            // overlay window here would deadlock WebView2, so hand the replay
            // to a worker exactly like the warm-up path does.
            let app = app.clone();
            std::thread::spawn(move || {
                show_overlay(&app, false);
            });
        }
        if visible {
            emit_overlay(app, "gearmusic://overlay-state", state);
        }
        true
    })
    .unwrap_or(false)
}

#[tauri::command]
pub fn overlay_ready(app: AppHandle) -> bool {
    let overlay = app.state::<OverlayState>();
    let (latest, locked, theme, visible) = {
        let inner = overlay
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        (
            inner.latest_state.clone(),
            inner.locked,
            inner.settings.theme.clone(),
            inner.visible,
        )
    };
    if let Some(latest) = latest {
        emit_overlay(&app, "gearmusic://overlay-state", latest);
    }
    emit_overlay(&app, "gearmusic://overlay-lock-state", locked);
    emit_overlay(&app, "gearmusic://overlay-theme-changed", theme);
    emit_overlay(&app, "gearmusic://overlay-visibility", visible);
    mark_overlay_content_ready(&app);
    true
}

#[tauri::command]
pub async fn overlay_send_action(app: AppHandle, action: Value) {
    on_main(app, move |app| {
        match action.get("type").and_then(Value::as_str) {
            Some("closeOverlay") => close_overlay(app),
            Some("focusMainWindow") => focus_main_window(app),
            _ => emit_main(app, "gearmusic://overlay-action", action),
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
    app.state::<OverlayState>()
        .inner
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .visible
}

#[tauri::command]
pub async fn overlay_close(app: AppHandle) {
    on_main(app, |app| close_overlay(app));
}

#[tauri::command]
pub fn overlay_pause_shortcuts(app: AppHandle, paused: bool) {
    {
        let state = app.state::<OverlayState>();
        let mut inner = state
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if inner.shortcuts_paused == paused {
            return;
        }
        inner.shortcuts_paused = paused;
    }
    if paused {
        let _ = app.global_shortcut().unregister_all();
        let state = app.state::<OverlayState>();
        let mut inner = state
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        inner.status.clear();
        let snapshot = inner.status.clone();
        drop(inner);
        emit_main(&app, "gearmusic://shortcuts-status", snapshot);
    } else {
        register_shortcuts(&app);
    }
}

#[tauri::command]
pub fn overlay_get_initial_state(app: AppHandle) -> Option<Value> {
    let state = app.state::<OverlayState>();
    let inner = state
        .inner
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if !inner.authenticated {
        return None;
    }
    inner.latest_state.clone()
}

#[tauri::command]
pub fn overlay_get_size(app: AppHandle) -> OverlaySize {
    let state = app.state::<OverlayState>();
    let inner = state
        .inner
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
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
            let mut inner = state
                .inner
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            inner.settings.width = width;
            inner.settings.height = height;
        }
        if let Some(window) = overlay_window(app) {
            let (position, saved_x, saved_y) = {
                let inner = state
                    .inner
                    .lock()
                    .unwrap_or_else(|poisoned| poisoned.into_inner());
                (
                    inner.settings.position.clone(),
                    inner.settings.x,
                    inner.settings.y,
                )
            };
            let (x, y) = overlay_bounds(app, width, height, &position, saved_x, saved_y);
            apply_bounds(&window, x, y, width, height);
        }
        emit_overlay(
            app,
            "gearmusic://overlay-size-changed",
            json!({ "width": width, "height": height }),
        );
        save_settings(&state);
    });
}

#[tauri::command]
pub fn overlay_start_resize(app: AppHandle) -> bool {
    let Some(window) = overlay_window(&app) else {
        return false;
    };
    window
        .as_ref()
        .window()
        .start_resize_dragging(tauri_runtime::ResizeDirection::SouthEast)
        .is_ok()
}

#[tauri::command]
pub fn overlay_get_theme(app: AppHandle) -> String {
    app.state::<OverlayState>()
        .inner
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .settings
        .theme
        .clone()
}

#[tauri::command]
pub fn overlay_get_locked(app: AppHandle) -> bool {
    app.state::<OverlayState>()
        .inner
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .locked
}

#[tauri::command]
pub async fn overlay_set_locked(app: AppHandle, locked: bool) -> bool {
    on_main(app, move |app| {
        let state = app.state::<OverlayState>();
        {
            let mut inner = state
                .inner
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            inner.locked = locked;
        }
        if let Some(window) = overlay_window(app) {
            apply_lock(&window, locked);
        }
        emit_overlay(app, "gearmusic://overlay-lock-state", locked);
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
        let mut inner = state
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        was = inner.authenticated;
        inner.authenticated = authenticated;
    }
    debug_log(&format!("auth was={was} now={authenticated}"));
    if !authenticated {
        close_overlay(&app);
        if let Some(window) = overlay_window(&app) {
            let _ = window.destroy();
        }
        let state = app.state::<OverlayState>();
        let mut inner = state
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        inner.content_ready = false;
        inner.pending_show = false;
        if was {
            // A real logout cancels a deferred auto-show. The renderer also
            // sends an initial `false` before the session is restored; that
            // must not erase a minimize request recorded during startup.
            inner.pending_auto_show = false;
        }
    } else if !was {
        register_shortcuts(&app);
        schedule_overlay_warm(&app);
    }
}

#[tauri::command]
pub fn shortcuts_get_status(app: AppHandle) -> HashMap<String, String> {
    app.state::<OverlayState>()
        .inner
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .status
        .clone()
}

/// Called from the main window event loop: the window got minimized.
pub fn on_main_minimized(app: &AppHandle) {
    let state = app.state::<OverlayState>();
    let (authenticated, enabled, auto_show) = {
        let inner = state
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        (
            inner.authenticated,
            inner.settings.enabled,
            inner.settings.auto_show_on_minimize,
        )
    };
    if !enabled || !auto_show {
        debug_log(&format!(
            "minimize ignored auth={authenticated} enabled={enabled} auto={auto_show}"
        ));
        return;
    }
    // Record the request before trying: a cold start can minimize before the
    // player has restored a track, in which case `show_overlay` refuses and
    // the request must survive until the first track state arrives.
    state
        .inner
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .pending_auto_show = true;
    debug_log(&format!("minimize pending set auth={authenticated}"));
    if authenticated {
        // Clears the flag when the overlay is actually shown. If the warm
        // window does not exist yet, create it on a worker: this function runs
        // on the main thread, and building a WebView2 window there deadlocks.
        if overlay_window(app).is_some() {
            show_overlay(app, false);
        } else {
            let app = app.clone();
            std::thread::spawn(move || {
                show_overlay(&app, false);
            });
        }
    }
}

/// Restore/close cleanup when the main window comes back.
pub fn on_main_restored(app: &AppHandle) {
    let state = app.state::<OverlayState>();
    let close_auto = {
        let mut inner = state
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        // Restoring before auth finished cancels the deferred auto-show.
        inner.pending_auto_show = false;
        let close = inner.auto_opened && !inner.manual_open;
        inner.auto_opened = false;
        close
    };
    if close_auto {
        close_overlay(app);
        return;
    }
    if let Some(window) = overlay_window(app) {
        let (always_on_top, locked) = {
            let inner = state
                .inner
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            (inner.settings.always_on_top, inner.locked)
        };
        apply_always_on_top(&window, always_on_top);
        // `set_always_on_top` goes through Tao and may drop the extended styles
        // that make the locked overlay click-through. Reapply them.
        if locked {
            apply_lock(&window, true);
        }
    }
}

pub fn register_initial_shortcuts(app: &AppHandle) {
    register_shortcuts(app);
}
