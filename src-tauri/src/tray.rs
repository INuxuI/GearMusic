//! System tray integration.
//!
//! The tray icon is always created so the app can be brought back after the
//! main window is closed to the notification area. Whether closing the window
//! hides it or quits is a user setting (`closeToTray`, on by default). The tray
//! menu keeps the app reachable while its window is hidden: bring the player
//! back or quit for real.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, Wry};

const TRAY_ID: &str = "gearmusic-tray";

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TraySettings {
    pub close_to_tray: bool,
}

impl Default for TraySettings {
    fn default() -> Self {
        Self {
            close_to_tray: true,
        }
    }
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrayLabels {
    pub show: String,
    pub quit: String,
    #[serde(default = "default_tooltip")]
    pub tooltip: String,
}

fn default_tooltip() -> String {
    "GearMusic".to_string()
}

impl Default for TrayLabels {
    fn default() -> Self {
        Self {
            show: "Show GearMusic".into(),
            quit: "Quit GearMusic".into(),
            tooltip: default_tooltip(),
        }
    }
}

struct TrayMenu {
    show: MenuItem<Wry>,
    quit: MenuItem<Wry>,
}

pub struct TrayState {
    path: PathBuf,
    settings: Mutex<TraySettings>,
    menu: Mutex<Option<TrayMenu>>,
    quitting: AtomicBool,
}

impl TrayState {
    pub fn new(path: PathBuf) -> Self {
        let settings = std::fs::read_to_string(&path)
            .ok()
            .and_then(|text| serde_json::from_str::<TraySettings>(&text).ok())
            .unwrap_or_default();
        Self {
            path,
            settings: Mutex::new(settings),
            menu: Mutex::new(None),
            quitting: AtomicBool::new(false),
        }
    }

    pub fn close_to_tray(&self) -> bool {
        self.settings
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .close_to_tray
    }

    pub fn is_quitting(&self) -> bool {
        self.quitting.load(Ordering::SeqCst)
    }

    pub fn set_quitting(&self) {
        self.quitting.store(true, Ordering::SeqCst);
    }

    fn save(&self) {
        let settings = self
            .settings
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone();
        if let Some(parent) = self.path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        if let Ok(text) = serde_json::to_string_pretty(&settings) {
            let _ = std::fs::write(&self.path, text);
        }
    }
}

/// Resolve the top-level window. `WebviewWindow::hwnd()` can point at the
/// WebView2 child; showing or hiding that child does not change the frame the
/// user actually sees.
#[cfg(windows)]
fn root_hwnd(window: &tauri::WebviewWindow) -> Option<*mut std::ffi::c_void> {
    #[link(name = "user32")]
    extern "system" {
        fn GetAncestor(hwnd: *mut std::ffi::c_void, flags: u32) -> *mut std::ffi::c_void;
    }
    const GA_ROOT: u32 = 2;
    let hwnd = window.hwnd().ok()?;
    let root = unsafe { GetAncestor(hwnd.0, GA_ROOT) };
    Some(if root.is_null() { hwnd.0 } else { root })
}

/// Raise the window even when another app owns the foreground. The tray click
/// itself is not a foreground event, so plain `SetForegroundWindow` is often
/// ignored by Windows.
#[cfg(windows)]
unsafe fn force_foreground(hwnd: *mut std::ffi::c_void) {
    #[link(name = "user32")]
    extern "system" {
        fn SetForegroundWindow(hwnd: *mut std::ffi::c_void) -> i32;
        fn BringWindowToTop(hwnd: *mut std::ffi::c_void) -> i32;
        fn GetForegroundWindow() -> *mut std::ffi::c_void;
        fn GetWindowThreadProcessId(hwnd: *mut std::ffi::c_void, pid: *mut u32) -> u32;
        fn AttachThreadInput(attach: u32, attach_to: u32, enable: i32) -> i32;
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentThreadId() -> u32;
    }

    let foreground = GetForegroundWindow();
    if foreground.is_null() || foreground == hwnd {
        let _ = SetForegroundWindow(hwnd);
        return;
    }
    let foreground_thread = GetWindowThreadProcessId(foreground, std::ptr::null_mut());
    let current_thread = GetCurrentThreadId();
    let attached =
        foreground_thread != 0 && AttachThreadInput(current_thread, foreground_thread, 1) != 0;
    let _ = BringWindowToTop(hwnd);
    let _ = SetForegroundWindow(hwnd);
    if attached {
        let _ = AttachThreadInput(current_thread, foreground_thread, 0);
    }
}

/// Bring the main window back from a hidden or minimized state.
///
/// The window is shown through Win32 instead of `Window::show()`. Tao rewrites
/// the window styles when its cached visibility flag changes, and that resets
/// Tauri's WebView2 IPC channel: after a hide/show cycle the renderer keeps
/// running but every `postMessage` command stalls. `ShowWindow` keeps the
/// controller (and therefore the IPC channel) alive.
pub fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        #[cfg(windows)]
        {
            #[link(name = "user32")]
            extern "system" {
                fn ShowWindow(hwnd: *mut std::ffi::c_void, cmd: i32) -> i32;
                fn IsIconic(hwnd: *mut std::ffi::c_void) -> i32;
            }
            const SW_SHOW: i32 = 5;
            const SW_RESTORE: i32 = 9;
            if let Some(hwnd) = root_hwnd(&window) {
                unsafe {
                    // SW_RESTORE would drop a maximized window back to its
                    // normal size. Only use it when the window is actually
                    // minimized; otherwise show it as-is.
                    let cmd = if IsIconic(hwnd) != 0 {
                        SW_RESTORE
                    } else {
                        SW_SHOW
                    };
                    ShowWindow(hwnd, cmd);
                    force_foreground(hwnd);
                }
            } else {
                let _ = window.show();
                let _ = window.set_focus();
            }
        }
        #[cfg(not(windows))]
        {
            let _ = window.unminimize();
            let _ = window.show();
            let webview: &tauri::Webview = window.as_ref();
            let _ = webview.show();
            let _ = window.set_focus();
        }
        crate::set_window_hidden(false);
        crate::overlay::on_main_restored(app);
        crate::emit_state(&window);
    }
}

/// Hide the main window but keep the process, playback and overlay alive.
///
/// Like `show_main`, this goes through Win32 so WebView2's IPC channel is not
/// torn down by Tao's style rewrite.
pub fn hide_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        crate::set_window_hidden(true);
        #[cfg(windows)]
        {
            #[link(name = "user32")]
            extern "system" {
                fn ShowWindow(hwnd: *mut std::ffi::c_void, cmd: i32) -> i32;
            }
            const SW_HIDE: i32 = 0;
            if let Some(hwnd) = root_hwnd(&window) {
                unsafe {
                    ShowWindow(hwnd, SW_HIDE);
                }
            } else {
                let _ = window.hide();
            }
        }
        #[cfg(not(windows))]
        let _ = window.hide();
        // Let the renderer reset its close animation so the window is not
        // still faded/scaled out the next time it is shown.
        let _ = window.emit("gearmusic://window-hidden", ());
        crate::emit_state(&window);
        // Hiding to the tray is not a minimize: Electron only opens the
        // overlay from the real minimize event. Keeping the overlay closed is
        // also what makes the "tray only" state actually tray-only.
    }
}

/// Quit for real, bypassing the close-to-tray interception.
pub fn quit(app: &AppHandle) {
    app.state::<TrayState>().set_quitting();
    app.exit(0);
}

pub fn init(app: &AppHandle) -> tauri::Result<()> {
    let labels = TrayLabels::default();
    let show = MenuItem::with_id(app, "tray_show", &labels.show, true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, "tray_quit", &labels.quit, true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&show, &separator, &quit_item])?;

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip(labels.tooltip)
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "tray_show" => show_main(app),
            "tray_quit" => quit(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            // Left click always brings the player back (or focuses it when it
            // is already on screen). Right click opens the menu.
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }

    builder.build(app)?;

    let state = app.state::<TrayState>();
    *state
        .menu
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(TrayMenu {
        show,
        quit: quit_item,
    });
    Ok(())
}

#[tauri::command]
pub fn tray_get_settings(state: State<'_, TrayState>) -> TraySettings {
    state
        .settings
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .clone()
}

#[tauri::command]
pub fn tray_set_close_to_tray(state: State<'_, TrayState>, enabled: bool) -> TraySettings {
    {
        let mut settings = state
            .settings
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        settings.close_to_tray = enabled;
    }
    state.save();
    state
        .settings
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .clone()
}

/// The renderer owns the translations; it pushes the current locale's labels
/// once on mount and again on every language change.
#[tauri::command]
pub fn tray_set_labels(app: AppHandle, state: State<'_, TrayState>, labels: TrayLabels) {
    if let Some(menu) = state
        .menu
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .as_ref()
    {
        let _ = menu.show.set_text(&labels.show);
        let _ = menu.quit.set_text(&labels.quit);
    }
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let _ = tray.set_tooltip(Some(labels.tooltip.as_str()));
    }
}
