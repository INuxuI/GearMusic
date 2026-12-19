//! App updater backed by the public GitHub releases of `INuxuI/GearMusic`.
//!
//! The Electron build used `electron-updater` with a GitHub provider. Tauri
//! embeds the renderer in the executable, so the renderer-side OTA bundle
//! system is intentionally not ported: updating the app updates the UI too.
//!
//! Only Tauri installers (`*_x64-setup.exe`, `*_arm64-setup.exe`) are accepted.
//! The upstream Electron feed publishes its own installer; that file must
//! never be installed by the Rust port, so it is ignored on purpose.
//!
//! Rebuilds that keep the same version are offered through a hidden build
//! number in the release body compared with the number embedded at compile
//! time. The displayed app version is unchanged.

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};

const RELEASES_API: &str = "https://api.github.com/repos/INuxuI/GearMusic/releases/latest";
const RELEASE_REPO: &str = "INuxuI/GearMusic";
const MAX_INSTALLER_BYTES: u64 = 512 * 1024 * 1024;

fn is_valid_version_tag(tag: &str) -> bool {
    let Some(version) = tag.strip_prefix('v') else {
        return false;
    };
    let core = version.split(['-', '+']).next().unwrap_or_default();
    let parts: Vec<&str> = core.split('.').collect();
    parts.len() == 3
        && parts.iter().all(|part| {
            !part.is_empty()
                && part.len() <= 6
                && part.chars().all(|value| value.is_ascii_digit())
        })
}

fn is_safe_asset_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 200
        && name != "."
        && name != ".."
        && !name.contains(['/', '\\', '\0', ':', '*', '?', '"', '<', '>', '|'])
        && !name.contains("..")
}

fn is_valid_sha256(value: &str) -> bool {
    value.len() == 64 && value.chars().all(|character| character.is_ascii_hexdigit())
}

fn is_trusted_asset_url(url: &str, tag: &str, name: &str) -> bool {
    format!("https://github.com/{RELEASE_REPO}/releases/download/{tag}/{name}") == url
}

fn is_allowed_redirect_host(host: &str) -> bool {
    let lower = host.to_ascii_lowercase();
    lower == "github.com"
        || lower == "api.github.com"
        || lower.ends_with(".githubusercontent.com")
}

fn file_sha256(path: &std::path::Path) -> std::io::Result<String> {
    let mut file = fs::File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 128 * 1024];
    loop {
        let read = file.read(&mut buffer)?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    Ok(format!("{:x}", hasher.finalize()))
}

#[derive(Default)]
struct Inner {
    pending: Mutex<Option<PendingUpdate>>,
    downloaded: Mutex<Option<PathBuf>>,
}

/// Shared updater state. Cheap to clone so blocking tasks can own it.
#[derive(Clone, Default)]
pub struct UpdaterState {
    inner: Arc<Inner>,
}

impl UpdaterState {
    pub fn new() -> Self {
        Self::default()
    }
}

#[derive(Clone)]
struct PendingUpdate {
    version: String,
    tag: String,
    url: String,
    file_name: String,
    size: u64,
    sha256: String,
}

#[derive(Deserialize)]
struct GhRelease {
    tag_name: String,
    #[serde(default)]
    body: Option<String>,
    #[serde(default)]
    assets: Vec<GhAsset>,
}

#[derive(Deserialize)]
struct GhAsset {
    name: String,
    browser_download_url: String,
    #[serde(default)]
    size: u64,
    #[serde(default)]
    digest: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheck {
    available: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    release_notes: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    build: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

#[derive(Serialize)]
pub struct InstallResult {
    success: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

fn version_parts(value: &str) -> [u64; 3] {
    let core = value
        .trim()
        .trim_start_matches('v')
        .split(['-', '+'])
        .next()
        .unwrap_or("0");
    let mut parts = [0u64; 3];
    for (index, part) in core.split('.').take(3).enumerate() {
        parts[index] = part.parse().unwrap_or(0);
    }
    parts
}

fn compare_versions(left: &str, right: &str) -> std::cmp::Ordering {
    version_parts(left).cmp(&version_parts(right))
}

/// Rebuilds of the same app version are tracked with a build number. The
/// release body carries it in an HTML comment so it stays invisible on GitHub
/// and in the update dialog, which strips HTML tags.
const BUILD_MARKER: &str = "<!-- build:";

fn local_build_number() -> u32 {
    include_str!("../build-number.txt")
        .trim()
        .parse()
        .unwrap_or(0)
}

fn parse_build_marker(body: Option<&str>) -> Option<u32> {
    let body = body?;
    let start = body.find(BUILD_MARKER)? + BUILD_MARKER.len();
    let rest = &body[start..];
    let end = rest.find("-->")?;
    rest[..end].trim().parse().ok()
}

fn update_is_available(
    current: &str,
    latest: &str,
    local_build: u32,
    remote_build: Option<u32>,
) -> bool {
    match compare_versions(latest, current) {
        std::cmp::Ordering::Greater => true,
        std::cmp::Ordering::Equal => {
            // A published rebuild only counts when it is newer than the build
            // embedded in this binary. `0` means the build number is missing,
            // so never offer same-version updates in that case.
            local_build > 0 && remote_build.is_some_and(|remote| remote > local_build)
        }
        std::cmp::Ordering::Less => false,
    }
}

fn is_tauri_installer(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    if !lower.ends_with(".exe") {
        return false;
    }
    lower.contains("_x64-setup") || lower.contains("_arm64-setup") || lower.contains("_x86-setup")
}

fn installer_suffix_for(arch: &str) -> &'static str {
    match arch {
        "aarch64" => "_arm64-setup",
        "x86" => "_x86-setup",
        _ => "_x64-setup",
    }
}

/// Pick the installer for the architecture this binary was built for. A
/// release publishes several installers; taking the first one installed the
/// wrong architecture.
fn find_installer<'a>(assets: &'a [GhAsset], arch: &str) -> Option<&'a GhAsset> {
    let suffix = installer_suffix_for(arch);
    assets.iter().find(|asset| {
        is_tauri_installer(&asset.name)
            && is_safe_asset_name(&asset.name)
            && asset.name.to_ascii_lowercase().contains(suffix)
    })
}

fn sha256sums_hash(
    client: &reqwest::blocking::Client,
    assets: &[GhAsset],
    file_name: &str,
    tag: &str,
) -> Option<String> {
    let sums = assets
        .iter()
        .find(|asset| asset.name.eq_ignore_ascii_case("SHA256SUMS.txt"))?;
    if !is_trusted_asset_url(&sums.browser_download_url, tag, &sums.name) {
        return None;
    }
    let text = client
        .get(&sums.browser_download_url)
        .send()
        .ok()?
        .error_for_status()
        .ok()?
        .text()
        .ok()?;

    for line in text.lines() {
        let mut parts = line.split_whitespace();
        let Some(hash) = parts.next() else {
            continue;
        };
        let Some(name) = parts.next() else {
            continue;
        };
        let name = name.trim_start_matches('*');
        if name == file_name && is_valid_sha256(hash) {
            return Some(hash.to_ascii_lowercase());
        }
    }
    None
}

fn error_check(message: impl Into<String>) -> UpdateCheck {
    UpdateCheck {
        available: false,
        version: None,
        release_notes: None,
        build: None,
        error: Some(message.into()),
    }
}

fn build_client(timeout: Duration) -> Result<reqwest::blocking::Client, String> {
    reqwest::blocking::Client::builder()
        .user_agent(format!("GearMusic/{}", env!("CARGO_PKG_VERSION")))
        .timeout(timeout)
        // The harness proxy breaks HTTP/2; GitHub works fine over HTTP/1.1.
        .http1_only()
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            let url = attempt.url();
            let host = url.host_str().unwrap_or_default();
            if url.scheme() == "https" && is_allowed_redirect_host(host) {
                attempt.follow()
            } else {
                attempt.stop()
            }
        }))
        .build()
        .map_err(|error| error.to_string())
}

fn check_blocking(app: &AppHandle, state: &UpdaterState) -> UpdateCheck {
    if cfg!(debug_assertions) && std::env::var_os("GEARMUSIC_UPDATER_FORCE").is_none() {
        return error_check("Updater is disabled in dev mode");
    }

    let current = app.package_info().version.to_string();
    let client = match build_client(Duration::from_secs(15)) {
        Ok(client) => client,
        Err(error) => return error_check(error),
    };

    let response = match client
        .get(RELEASES_API)
        .header("Accept", "application/vnd.github+json")
        .send()
    {
        Ok(response) => response,
        Err(error) => return error_check(error.to_string()),
    };
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        // A brand-new repository has no published release yet. That is not an
        // error: it simply means there is nothing to install.
        return UpdateCheck {
            available: false,
            version: None,
            release_notes: None,
            build: None,
            error: None,
        };
    }
    if !response.status().is_success() {
        return error_check(format!("GitHub returned {}", response.status()));
    }
    let release: GhRelease = match response.json() {
        Ok(release) => release,
        Err(error) => return error_check(format!("Invalid release payload: {error}")),
    };

    if !is_valid_version_tag(&release.tag_name) {
        return error_check(format!("Release has an invalid tag: {}", release.tag_name));
    }
    let latest = release.tag_name.trim_start_matches('v').to_string();
    let notes = release.body.clone();
    let remote_build = parse_build_marker(release.body.as_deref());
    if !update_is_available(&current, &latest, local_build_number(), remote_build) {
        return UpdateCheck {
            available: false,
            version: Some(latest),
            release_notes: notes,
            build: remote_build,
            error: None,
        };
    }

    let Some(asset) = find_installer(&release.assets, std::env::consts::ARCH) else {
        // The latest release has no Tauri installer. Offering an Electron
        // artifact would replace the Rust port with the upstream app.
        return UpdateCheck {
            available: false,
            version: Some(latest),
            release_notes: notes,
            build: remote_build,
            error: None,
        };
    };

    if !is_trusted_asset_url(&asset.browser_download_url, &release.tag_name, &asset.name) {
        return error_check(format!(
            "Release {latest} has an untrusted download URL for {}",
            asset.name
        ));
    }
    if asset.size == 0 || asset.size > MAX_INSTALLER_BYTES {
        return error_check(format!(
            "Release {latest} has an invalid size for {}",
            asset.name
        ));
    }

    // Never download an installer that cannot be verified: a missing digest is
    // a broken release, not a reason to skip the check.
    let sha256 = asset
        .digest
        .as_deref()
        .and_then(|digest| digest.strip_prefix("sha256:"))
        .filter(|value| is_valid_sha256(value))
        .map(|value| value.to_ascii_lowercase())
        .or_else(|| sha256sums_hash(&client, &release.assets, &asset.name, &release.tag_name));
    let Some(sha256) = sha256 else {
        return error_check(format!(
            "Release {latest} has no valid SHA-256 digest for {}",
            asset.name
        ));
    };

    let pending = PendingUpdate {
        version: latest.clone(),
        tag: release.tag_name.clone(),
        url: asset.browser_download_url.clone(),
        file_name: asset.name.clone(),
        size: asset.size,
        sha256,
    };
    *state
        .inner
        .pending
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(pending);
    *state
        .inner
        .downloaded
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner()) = None;

    let _ = app.emit(
        "updater:update-available",
        serde_json::json!({
            "version": latest,
            "releaseNotes": notes,
            "build": remote_build,
        }),
    );

    UpdateCheck {
        available: true,
        version: Some(latest),
        release_notes: notes,
        build: remote_build,
        error: None,
    }
}

fn emit_progress(app: &AppHandle, transferred: u64, total: u64, started: &Instant) {
    let percent = if total > 0 {
        (transferred as f64 / total as f64 * 100.0).min(100.0)
    } else {
        0.0
    };
    let seconds = started.elapsed().as_secs_f64().max(0.001);
    let bytes_per_second = (transferred as f64 / seconds) as u64;
    let _ = app.emit(
        "updater:download-progress",
        serde_json::json!({
            "percent": (percent * 10.0).round() / 10.0,
            "transferred": transferred,
            "total": total,
            "bytesPerSecond": bytes_per_second,
        }),
    );
}

fn download_blocking(app: &AppHandle, state: &UpdaterState) -> InstallResult {
    let pending = state
        .inner
        .pending
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .clone();
    let Some(pending) = pending else {
        return InstallResult {
            success: false,
            error: Some("No update available".into()),
        };
    };
    if !is_safe_asset_name(&pending.file_name)
        || !is_trusted_asset_url(&pending.url, &pending.tag, &pending.file_name)
        || !is_valid_sha256(&pending.sha256)
        || pending.size == 0
        || pending.size > MAX_INSTALLER_BYTES
    {
        return InstallResult {
            success: false,
            error: Some("Prepared update metadata is invalid".into()),
        };
    }

    let dir = match app.path().app_data_dir() {
        Ok(dir) => dir.join("updates"),
        Err(error) => {
            return InstallResult {
                success: false,
                error: Some(error.to_string()),
            }
        }
    };
    if let Err(error) = fs::create_dir_all(&dir) {
        return InstallResult {
            success: false,
            error: Some(error.to_string()),
        };
    }

    let target = dir.join(&pending.file_name);
    let part = dir.join(format!("{}.part", pending.file_name));
    let client = match build_client(Duration::from_secs(10 * 60)) {
        Ok(client) => client,
        Err(error) => {
            return InstallResult {
                success: false,
                error: Some(error),
            }
        }
    };

    let mut response = match client.get(&pending.url).send() {
        Ok(response) => response,
        Err(error) => {
            return InstallResult {
                success: false,
                error: Some(error.to_string()),
            }
        }
    };
    if !response.status().is_success() {
        return InstallResult {
            success: false,
            error: Some(format!("Download failed with status {}", response.status())),
        };
    }

    let total = if pending.size > 0 {
        pending.size
    } else {
        response.content_length().unwrap_or(0)
    };
    let mut file = match fs::File::create(&part) {
        Ok(file) => file,
        Err(error) => {
            return InstallResult {
                success: false,
                error: Some(error.to_string()),
            }
        }
    };

    let mut hasher = Sha256::new();
    let mut transferred = 0u64;
    let started = Instant::now();
    let mut last_emit = Instant::now();
    let mut buffer = vec![0u8; 128 * 1024];

    loop {
        let read = match response.read(&mut buffer) {
            Ok(0) => break,
            Ok(read) => read,
            Err(error) => {
                let _ = fs::remove_file(&part);
                return InstallResult {
                    success: false,
                    error: Some(error.to_string()),
                };
            }
        };
        if let Err(error) = file.write_all(&buffer[..read]) {
            let _ = fs::remove_file(&part);
            return InstallResult {
                success: false,
                error: Some(error.to_string()),
            };
        }
        hasher.update(&buffer[..read]);
        transferred += read as u64;
        if transferred > pending.size || transferred > MAX_INSTALLER_BYTES {
            drop(file);
            let _ = fs::remove_file(&part);
            return InstallResult {
                success: false,
                error: Some(format!(
                    "Download exceeded the expected size of {} bytes",
                    pending.size
                )),
            };
        }
        if last_emit.elapsed() >= Duration::from_millis(200) {
            emit_progress(app, transferred, total, &started);
            last_emit = Instant::now();
        }
    }

    let _ = file.flush();
    drop(file);
    emit_progress(app, transferred, total, &started);

    let hash = format!("{:x}", hasher.finalize());
    if pending.size > 0 && transferred != pending.size {
        let _ = fs::remove_file(&part);
        return InstallResult {
            success: false,
            error: Some(format!(
                "Download incomplete: expected {} bytes, got {transferred}",
                pending.size
            )),
        };
    }
    if !hash.eq_ignore_ascii_case(&pending.sha256) {
        let _ = fs::remove_file(&part);
        return InstallResult {
            success: false,
            error: Some(format!(
                "SHA256 mismatch: expected {}, got {hash}",
                pending.sha256
            )),
        };
    }

    if target.exists() {
        let _ = fs::remove_file(&target);
    }
    if let Err(error) = fs::rename(&part, &target) {
        let _ = fs::remove_file(&part);
        return InstallResult {
            success: false,
            error: Some(error.to_string()),
        };
    }

    *state
        .inner
        .downloaded
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(target);
    let _ = app.emit(
        "updater:update-downloaded",
        serde_json::json!({ "version": pending.version }),
    );

    InstallResult {
        success: true,
        error: None,
    }
}

/// A silent NSIS update only replaces files if the running process can write to
/// the install directory. Per-user installs are writable, but an install in
/// `Program Files` (or any protected location) is not, so the installer has to
/// be started elevated instead of failing silently.
#[cfg_attr(not(windows), allow(dead_code))]
fn install_dir_is_writable(dir: &std::path::Path) -> bool {
    let probe = dir.join(format!(".gearmusic-update-{}.tmp", std::process::id()));
    let writable = fs::write(&probe, b"probe").is_ok();
    let _ = fs::remove_file(&probe);
    writable
}

#[cfg(windows)]
fn run_installer_elevated(path: &std::path::Path) -> Result<(), String> {
    use windows::core::HSTRING;
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

    let operation = HSTRING::from("runas");
    let file = HSTRING::from(path.to_string_lossy().as_ref());
    // `/S` is silent and `/R` relaunches the app as the signed-in user once
    // the update is installed.
    let parameters = HSTRING::from("/S /R");
    let result =
        unsafe { ShellExecuteW(None, &operation, &file, &parameters, None, SW_SHOWNORMAL) };
    if result.0 as isize <= 32 {
        Err("Administrator permission is required to install this update.".into())
    } else {
        Ok(())
    }
}

fn install(app: &AppHandle, state: &UpdaterState) -> bool {
    let path = state
        .inner
        .downloaded
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .clone();
    let Some(path) = path else {
        return false;
    };
    if !path.is_file() {
        return false;
    }
    let pending = state
        .inner
        .pending
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .clone();
    let Some(pending) = pending else {
        return false;
    };
    // Re-check the file right before launching it so a tampered file left in
    // the updates folder can never be executed.
    let verified = file_sha256(&path)
        .map(|hash| hash.eq_ignore_ascii_case(&pending.sha256))
        .unwrap_or(false);
    if !verified {
        let _ = fs::remove_file(&path);
        *state
            .inner
            .downloaded
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner()) = None;
        let _ = app.emit(
            "updater:error",
            serde_json::json!({ "message": "The downloaded update failed its integrity check." }),
        );
        return false;
    }

    #[cfg(windows)]
    {
        let needs_elevation = std::env::current_exe()
            .ok()
            .and_then(|exe| exe.parent().map(std::path::Path::to_path_buf))
            .map(|dir| !install_dir_is_writable(&dir))
            .unwrap_or(false);

        if needs_elevation {
            // ShellExecuteW blocks while the UAC prompt is open, so it must not
            // run on the UI thread. Only quit the app after elevation starts.
            let handle = app.clone();
            std::thread::spawn(move || match run_installer_elevated(&path) {
                Ok(()) => {
                    std::thread::sleep(Duration::from_millis(400));
                    handle.exit(0);
                }
                Err(message) => {
                    let _ = handle.emit("updater:error", serde_json::json!({ "message": message }));
                }
            });
            return true;
        }
    }

    let mut command = std::process::Command::new(&path);
    #[cfg(windows)]
    {
        // NSIS silent install. The installer waits for this process to exit and
        // relaunches it afterwards (`/R`).
        command.arg("/S").arg("/R");
    }

    match command.spawn() {
        Ok(_) => {
            let handle = app.clone();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_millis(400));
                handle.exit(0);
            });
            true
        }
        Err(error) => {
            let _ = app.emit(
                "updater:error",
                serde_json::json!({ "message": format!("Failed to start the installer: {error}") }),
            );
            false
        }
    }
}

/// Background check used at startup. It never downloads: the renderer decides
/// whether to call `updater_download`, exactly like the Electron flow.
pub fn check_background(app: AppHandle) {
    let Some(state) = app.try_state::<UpdaterState>() else {
        return;
    };
    let state = state.inner().clone();
    let result = check_blocking(&app, &state);
    if let Some(message) = result.error {
        let _ = app.emit("updater:error", serde_json::json!({ "message": message }));
    }
}

#[tauri::command]
pub async fn updater_check(
    app: AppHandle,
    state: State<'_, UpdaterState>,
) -> Result<UpdateCheck, String> {
    let app = app.clone();
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || check_blocking(&app, &state))
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn updater_download(
    app: AppHandle,
    state: State<'_, UpdaterState>,
) -> Result<InstallResult, String> {
    let app = app.clone();
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || download_blocking(&app, &state))
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn updater_quit_and_install(app: AppHandle, state: State<'_, UpdaterState>) -> bool {
    install(&app, state.inner())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_versions() {
        assert_eq!(
            compare_versions("0.2.12", "0.2.11"),
            std::cmp::Ordering::Greater
        );
        assert_eq!(
            compare_versions("v0.2.11", "0.2.11"),
            std::cmp::Ordering::Equal
        );
        assert_eq!(
            compare_versions("0.2.9", "0.2.10"),
            std::cmp::Ordering::Less
        );
        assert_eq!(
            compare_versions("1.0.0-beta.2", "1.0.0"),
            std::cmp::Ordering::Equal
        );
    }

    #[test]
    fn reads_build_marker_from_release_notes() {
        assert_eq!(
            parse_build_marker(Some("## Changes\n<!-- build:7 -->\n")),
            Some(7)
        );
        assert_eq!(parse_build_marker(Some("<!-- build: 12 -->")), Some(12));
        assert_eq!(parse_build_marker(Some("## Changes")), None);
        assert_eq!(parse_build_marker(Some("<!-- build:abc -->")), None);
        assert_eq!(parse_build_marker(None), None);
    }

    #[test]
    fn same_version_updates_require_a_newer_build() {
        // A higher version always wins, regardless of build numbers.
        assert!(update_is_available("0.1.6", "0.1.7", 1, None));
        // Older versions are never offered.
        assert!(!update_is_available("0.1.6", "0.1.5", 1, Some(9)));
        // Same version: only a strictly newer remote build is offered.
        assert!(update_is_available("0.1.6", "0.1.6", 1, Some(2)));
        assert!(!update_is_available("0.1.6", "0.1.6", 2, Some(2)));
        assert!(!update_is_available("0.1.6", "0.1.6", 2, Some(1)));
        // Without a local build number the app cannot tell builds apart.
        assert!(!update_is_available("0.1.6", "0.1.6", 0, Some(2)));
        // Without a remote marker there is nothing to compare.
        assert!(!update_is_available("0.1.6", "0.1.6", 1, None));
    }

    #[test]
    fn only_accepts_tauri_installers() {
        assert!(is_tauri_installer("GearMusic_0.2.13_x64-setup.exe"));
        assert!(is_tauri_installer("GearMusic_0.2.13_arm64-setup.exe"));
        assert!(!is_tauri_installer("GearMusic-Setup-0.2.13.exe"));
        assert!(!is_tauri_installer("GearMusic-0.2.13-x64.zip"));
        assert!(!is_tauri_installer("latest.yml"));
    }

    #[test]
    fn picks_the_installer_matching_the_build_architecture() {
        let asset = |name: &str| GhAsset {
            name: name.into(),
            browser_download_url: format!("https://example.invalid/{name}"),
            size: 0,
            digest: None,
        };
        let assets = vec![
            asset("GearMusic_0.2.13_arm64-setup.exe"),
            asset("GearMusic_0.2.13_x64-setup.exe"),
            asset("GearMusic_0.2.13_x86-setup.exe"),
            asset("GearMusic-Setup-0.2.13.exe"),
        ];

        assert_eq!(
            find_installer(&assets, "x86_64").map(|asset| asset.name.as_str()),
            Some("GearMusic_0.2.13_x64-setup.exe")
        );
        assert_eq!(
            find_installer(&assets, "aarch64").map(|asset| asset.name.as_str()),
            Some("GearMusic_0.2.13_arm64-setup.exe")
        );
        assert_eq!(
            find_installer(&assets, "x86").map(|asset| asset.name.as_str()),
            Some("GearMusic_0.2.13_x86-setup.exe")
        );
        // Never fall back to another architecture's installer.
        assert!(find_installer(&assets[..1], "x86_64").is_none());
        assert!(find_installer(&assets[3..], "x86_64").is_none());
    }

    #[test]
    fn release_feed_targets_gear_music() {
        assert!(RELEASES_API.starts_with("https://api.github.com/repos/INuxuI/GearMusic/releases/"));
    }

    #[test]
    fn validates_release_tags() {
        assert!(is_valid_version_tag("v0.1.6"));
        assert!(is_valid_version_tag("v1.0.0-beta.2"));
        assert!(is_valid_version_tag("v0.2.13+build.4"));
        assert!(!is_valid_version_tag("0.1.6"));
        assert!(!is_valid_version_tag("v1.2"));
        assert!(!is_valid_version_tag("v1.2.3.4"));
        assert!(!is_valid_version_tag("vnext"));
    }

    #[test]
    fn validates_asset_names_urls_and_digests() {
        assert!(is_safe_asset_name("GearMusic_0.1.6_x64-setup.exe"));
        assert!(is_safe_asset_name("SHA256SUMS.txt"));
        assert!(!is_safe_asset_name("../evil.exe"));
        assert!(!is_safe_asset_name("dir/evil.exe"));
        assert!(!is_safe_asset_name("evil..exe"));
        assert!(!is_safe_asset_name(""));

        let name = "GearMusic_0.1.6_x64-setup.exe";
        assert!(is_trusted_asset_url(
            "https://github.com/INuxuI/GearMusic/releases/download/v0.1.6/GearMusic_0.1.6_x64-setup.exe",
            "v0.1.6",
            name
        ));
        assert!(!is_trusted_asset_url(
            "https://github.com/attacker/GearMusic/releases/download/v0.1.6/GearMusic_0.1.6_x64-setup.exe",
            "v0.1.6",
            name
        ));
        assert!(!is_trusted_asset_url(
            "http://github.com/INuxuI/GearMusic/releases/download/v0.1.6/GearMusic_0.1.6_x64-setup.exe",
            "v0.1.6",
            name
        ));
        assert!(!is_trusted_asset_url(
            "https://github.com/INuxuI/GearMusic/releases/download/v0.1.5/GearMusic_0.1.6_x64-setup.exe",
            "v0.1.6",
            name
        ));

        assert!(is_valid_sha256(&"a".repeat(64)));
        assert!(!is_valid_sha256(&"a".repeat(63)));
        assert!(!is_valid_sha256(&"g".repeat(64)));
    }

    #[test]
    fn only_follows_github_https_redirects() {
        assert!(is_allowed_redirect_host("github.com"));
        assert!(is_allowed_redirect_host("api.github.com"));
        assert!(is_allowed_redirect_host("objects.githubusercontent.com"));
        assert!(is_allowed_redirect_host("release-assets.githubusercontent.com"));
        assert!(!is_allowed_redirect_host("github.com.evil.example"));
        assert!(!is_allowed_redirect_host("example.com"));
    }

    #[test]
    fn hashes_files_for_install_verification() {
        let path = std::env::temp_dir().join(format!(
            "gearmusic-update-hash-{}.bin",
            std::process::id()
        ));
        fs::write(&path, b"abc").expect("write");
        assert_eq!(
            file_sha256(&path).expect("hash"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn writable_install_dir_does_not_need_elevation() {
        let dir =
            std::env::temp_dir().join(format!("gearmusic-update-probe-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("temp dir");
        assert!(install_dir_is_writable(&dir));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn missing_install_dir_is_not_writable() {
        let dir =
            std::env::temp_dir().join(format!("gearmusic-update-missing-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        assert!(!install_dir_is_writable(&dir));
    }

    #[test]
    #[ignore]
    fn github_release_endpoint_is_reachable() {
        let client = build_client(Duration::from_secs(30)).expect("client");
        let response = client
            .get(RELEASES_API)
            .header("Accept", "application/vnd.github+json")
            .send()
            .expect("request");
        // 404 is expected until the first release is published.
        assert!(
            response.status().is_success() || response.status() == reqwest::StatusCode::NOT_FOUND,
            "unexpected status: {}",
            response.status()
        );
        if response.status().is_success() {
            let release: GhRelease = response.json().expect("release payload");
            assert!(release.tag_name.starts_with('v'));
        }
    }
}
