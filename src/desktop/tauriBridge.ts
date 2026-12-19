import type {
  DeeplinkTarget,
  ElectronCacheStats,
  GearMusicElectronApi,
  WindowState,
} from "../../electron/preload";
import type {
  LocalImportResult,
  LocalLibraryUsage,
  LocalTrackRecord,
} from "../../electron/local-tracks/types";
import type {
  SavedLibraryUsage,
  SavedLyricsState,
  SavedTrackInput,
  SavedTrackRecord,
  SavedTracksPartUsage,
} from "../../electron/saved-tracks/types";
import type { SpotifySession } from "../../electron/spotifySessionStore";
import type { AppleMusicSession } from "../../electron/appleMusicSessionStore";
import type {
  AuthRefreshResult,
  StoredAuthSession,
} from "../../electron/auth-session-store";
import type { MainNetResult } from "../../electron/netdiag";
import type { NetProbeResult } from "../../electron/netprobe/types";
import type { SolveResult } from "./youtube/n-solver";
import type { TvSession } from "./youtube/tv-session";
import { prepareTauriIpc, tauriCall as call, tauriInternals } from "./tauriIpc";

/**
 * Desktop bridge for the Tauri port.
 *
 * The React renderer was written against the Electron preload API. This module
 * keeps that exact surface while the native side moves to Rust: window
 * commands go through Tauri IPC, the request signer reuses the shared WASM
 * module, and the features that are not ported yet are left out on purpose so
 * the renderer's own optional checks keep working.
 */

const REMEMBER_BOUNDS_KEY = "gearmusic:remember-window-bounds";
const LEGACY_SPOTIFY_CACHE_KEY = "gearmusic_spotify_session";

// Older Tauri builds mirrored the Spotify session in plaintext localStorage.
try {
  localStorage.removeItem(LEGACY_SPOTIFY_CACHE_KEY);
} catch {
  // storage can be disabled
}

let spotifySession: SpotifySession | null = null;

/**
 * Sessions live in native encrypted files. The renderer's stores read them
 * synchronously during their very first render, so `primeTauriBridge` fetches
 * every cached session before React mounts and keeps this mirror up to date.
 */
let mainAuthSession: StoredAuthSession | null = null;
let youtubeAuthSession: StoredAuthSession | null = null;
let appleMusicSession: AppleMusicSession | null = null;

function cacheSpotifySession(
  next: SpotifySession | null,
): SpotifySession | null {
  spotifySession = next;
  return next;
}

/**
 * The GearMusic API sits behind an edge worker that expects a short-lived
 * `x-liner-edge` header. Electron injected it from the main process; here the
 * key is handed over by `edgeKey.ts` and added by this fetch wrapper.
 */
const EDGE_HOSTS = new Set([
  "api.tryliner.fun",
  "beta.tryliner.fun",
  "staging.tryliner.fun",
]);
const EDGE_KEY_SHAPE = /^[A-Za-z0-9_-]{16,128}$/;

let edgeKey: string | null = null;
let edgeFetchInstalled = false;

function isEdgeUrl(url: string): boolean {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === "https:" && EDGE_HOSTS.has(hostname);
  } catch {
    return false;
  }
}

function installEdgeFetch(): void {
  if (edgeFetchInstalled) return;
  edgeFetchInstalled = true;
  const original = window.fetch;
  window.fetch = function (input: RequestInfo | URL, init?: RequestInit) {
    if (edgeKey) {
      try {
        const url =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.href
              : input.url;
        if (isEdgeUrl(url)) {
          const headers = new Headers(
            init?.headers ??
              (input instanceof Request ? input.headers : undefined),
          );
          if (!headers.has("x-liner-edge")) {
            headers.set("x-liner-edge", edgeKey);
          }
          return original.call(window, input, { ...init, headers });
        }
      } catch {
        // fall through to the untouched request
      }
    }
    return original.call(window, input, init);
  };
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

function subscribe<T>(
  event: string,
  callback: (payload: T) => void,
  onReady?: () => void,
  target: Record<string, unknown> = { kind: "Any" },
): () => void {
  const api = tauriInternals();
  if (!api?.transformCallback) return () => {};

  let unlisten: (() => void) | undefined;
  let cancelled = false;

  const handler = api.transformCallback((message) => {
    callback((message as { payload: T }).payload);
  });

  void call<number>("plugin:event|listen", {
    event,
    target,
    handler,
  })
    .then((eventId) => {
      const stop = () => {
        void call("plugin:event|unlisten", { event, eventId }).catch(noop);
      };
      if (cancelled) stop();
      else {
        unlisten = stop;
        onReady?.();
      }
    })
    .catch((error) => {
      console.error(`[Tauri] cannot listen to ${event}:`, error);
    });

  return () => {
    cancelled = true;
    unlisten?.();
  };
}

function currentPlatform(): string {
  const ua = navigator.userAgent;
  if (ua.includes("Windows")) return "win32";
  if (ua.includes("Mac")) return "darwin";
  return "linux";
}

function readRememberBounds(): boolean {
  try {
    return localStorage.getItem(REMEMBER_BOUNDS_KEY) !== "0";
  } catch {
    return true;
  }
}

function writeRememberBounds(enabled: boolean): boolean {
  try {
    localStorage.setItem(REMEMBER_BOUNDS_KEY, enabled ? "1" : "0");
  } catch {
    // storage can be disabled, the in-memory default still applies
  }
  return enabled;
}

function noop(): void {}

function unsubscribe(): () => void {
  return noop;
}

export function installTauriBridge(): void {
  if (typeof window === "undefined" || window.gearmusicElectron) return;
  if (!("__TAURI_INTERNALS__" in window)) return;

  prepareTauriIpc();
  installEdgeFetch();
  const bridge: Partial<GearMusicElectronApi> = {
    platform: currentPlatform(),
    isHyprland: false,
    localTrackBaseUrl:
      currentPlatform() === "win32"
        ? "http://gearmusic-local.localhost/"
        : "gearmusic-local://localhost/",

    minimize: () => call<void>("window_minimize"),
    toggleMaximize: () => call<void>("window_toggle_maximize"),
    toggleFullScreen: () => call<void>("window_toggle_fullscreen"),
    setFullScreen: (fullscreen) =>
      call<void>("window_set_fullscreen", { fullscreen }),
    getWindowBounds: () =>
      call<{ x: number; y: number; width: number; height: number } | null>(
        "window_get_bounds",
      ),
    setWindowBounds: (bounds) => call<void>("window_set_bounds", { bounds }),
    close: () => call<void>("window_close"),
    getWindowState: () => call<WindowState>("window_state"),
    isMaximized: () =>
      call<WindowState>("window_state").then((state) => state.isMaximized),
    isFullScreen: () =>
      call<WindowState>("window_state").then((state) => state.isFullScreen),
    getRememberWindowBounds: async () => readRememberBounds(),
    setRememberWindowBounds: async (enabled) => writeRememberBounds(enabled),
    getCloseToTray: async () => {
      const settings = await call<{ closeToTray: boolean }>(
        "tray_get_settings",
      );
      return settings.closeToTray;
    },
    setCloseToTray: async (enabled) => {
      const settings = await call<{ closeToTray: boolean }>(
        "tray_set_close_to_tray",
        { enabled },
      );
      return settings.closeToTray;
    },
    updateTrayLabels: async (labels) => {
      await call<void>("tray_set_labels", { labels });
    },
    onWindowHidden: (callback) =>
      subscribe("gearmusic://window-hidden", callback),
    onWindowStateChange: (callback) =>
      subscribe<WindowState>("gearmusic://window-state", callback),
    onWindowRestored: unsubscribe,
    onWindowMinimized: unsubscribe,
    notePresence: () => {
      void call("note_presence").catch(noop);
    },
    dragStart: () => {
      void call("window_start_dragging").catch(noop);
    },
    dragMove: noop,
    dragEnd: noop,
    pathForFile: (file) => (file as File & { path?: string }).path ?? "",
    onExternalFileDrop: (callback) => {
      const label = tauriInternals()?.metadata?.currentWebview?.label ?? "main";
      const target = { kind: "Webview", label };
      const offs = [
        subscribe<{ paths: string[]; position: { x: number; y: number } }>(
          "tauri://drag-enter",
          (payload) =>
            callback({
              type: "enter",
              paths: payload.paths,
              position: payload.position,
            }),
          undefined,
          target,
        ),
        subscribe<{ position: { x: number; y: number } }>(
          "tauri://drag-over",
          (payload) => callback({ type: "over", position: payload.position }),
          undefined,
          target,
        ),
        subscribe<{ paths: string[]; position: { x: number; y: number } }>(
          "tauri://drag-drop",
          (payload) =>
            callback({
              type: "drop",
              paths: payload.paths,
              position: payload.position,
            }),
          undefined,
          target,
        ),
        subscribe<unknown>(
          "tauri://drag-leave",
          () => callback({ type: "leave" }),
          undefined,
          target,
        ),
      ];
      return () => offs.forEach((off) => off());
    },

    signRequest: async (input) => {
      try {
        return await call<{
          signature: string;
          timestamp: number;
          nonce: string;
        }>("signer_sign_request", {
          method: input.method,
          path: input.path,
          body: input.body ?? null,
          timestamp: input.timestamp ?? null,
        });
      } catch (error) {
        return {
          error: error instanceof Error ? error.message : String(error),
        };
      }
    },
    signMonitorRequest: async (input) => {
      try {
        return await call<{
          signature: string;
          timestamp: number;
          nonce: string;
        }>("signer_sign_request", {
          method: input.method,
          path: input.path,
          body: input.body ?? null,
          timestamp: input.timestamp ?? null,
        });
      } catch (error) {
        return {
          error: error instanceof Error ? error.message : String(error),
        };
      }
    },
    signCoverUrl: async (payload) =>
      call<string>("signer_sign_cover_url", { payload }),
    syncServerTime: async (dateHeaderOrMs) =>
      call<number>("signer_sync_time", { value: dateHeaderOrMs }),
    getServerTimeOffset: () => call<number>("signer_get_time_offset"),
    onDeeplink: (callback) => {
      let disposed = false;
      const off = subscribe<DeeplinkTarget>(
        "gearmusic://deeplink",
        callback,
        () => {
          void call<DeeplinkTarget | null>("deeplink_take_pending")
            .then((target) => {
              if (target && !disposed) callback(target);
            })
            .catch(noop);
        },
      );
      return () => {
        disposed = true;
        off();
      };
    },
    setEdgeKey: (key) => {
      edgeKey =
        typeof key === "string" && EDGE_KEY_SHAPE.test(key) ? key : null;
    },

    localTracksList: () => call<LocalTrackRecord[]>("local_tracks_list"),
    localTracksImport: (paths) =>
      call<LocalImportResult>("local_tracks_import", { paths }),
    localTracksPick: () => call<LocalImportResult | null>("local_tracks_pick"),
    localTracksRemove: (ids) => call<void>("local_tracks_remove", { ids }),
    localTracksRemoveAll: () => call<number>("local_tracks_remove_all"),
    localTracksUsage: () => call<LocalLibraryUsage>("local_tracks_usage"),

    savedTracksList: () => call<SavedTrackRecord[]>("saved_tracks_list"),
    savedTracksSave: (input: SavedTrackInput) =>
      call<SavedTrackRecord | null>("saved_tracks_save", {
        input: {
          meta: input.meta,
          audio: bytesToBase64(input.audio),
          mimeType: input.mimeType,
          ...(input.cover
            ? {
                cover: {
                  data: bytesToBase64(input.cover.data),
                  mimeType: input.cover.mimeType,
                },
              }
            : {}),
          ...(input.lyricsState ? { lyricsState: input.lyricsState } : {}),
          ...(input.lyrics !== undefined ? { lyrics: input.lyrics } : {}),
        },
      }),
    savedTracksRemove: (trackIds) =>
      call<number>("saved_tracks_remove", { trackIds }),
    savedTracksRemoveAll: () => call<number>("saved_tracks_remove_all"),
    savedTracksUsage: () => call<SavedLibraryUsage>("saved_tracks_usage"),
    savedTracksUsageOf: (trackIds) =>
      call<SavedTracksPartUsage>("saved_tracks_usage_of", { trackIds }),
    savedTracksOpenFolder: () => call<boolean>("saved_tracks_open_folder"),
    savedTracksGetLyrics: (trackId) =>
      call<unknown | null>("saved_tracks_lyrics_get", { trackId }),
    savedTracksSetLyrics: (
      trackId: string,
      state: SavedLyricsState,
      lyrics?: unknown,
    ) =>
      call<boolean>("saved_tracks_lyrics_set", {
        trackId,
        stateName: state,
        lyrics: lyrics ?? null,
      }),

    spotifyAuth: {
      get: () => spotifySession,
      set: async (next) => {
        const saved = await call<SpotifySession | null>("spotify_auth_set", {
          next: next ?? null,
        });
        return cacheSpotifySession(saved);
      },
      signIn: async (clientId) => {
        const session = await call<SpotifySession>("spotify_auth_sign_in", {
          clientId,
        });
        return cacheSpotifySession(session);
      },
      signOut: async () => {
        const signedOut = await call<boolean>("spotify_auth_sign_out");
        cacheSpotifySession(null);
        return signedOut;
      },
    },

    authSession: {
      get: () => mainAuthSession,
      set: async (next) => {
        const stored = await call<StoredAuthSession | null>(
          "auth_session_set",
          {
            next: next ?? null,
          },
        );
        mainAuthSession = stored;
        return stored;
      },
      refresh: async (input) => {
        const result = await call<AuthRefreshResult>("auth_session_refresh", {
          apiBaseUrl: input.apiBaseUrl,
          refreshToken: input.refreshToken ?? null,
        });
        mainAuthSession = result.session;
        return result;
      },
      onChange: (callback) =>
        subscribe<StoredAuthSession | null>(
          "gearmusic://auth-session-changed",
          (session) => {
            mainAuthSession = session;
            callback(session);
          },
        ),
    },

    youtubeAuthSession: {
      get: () => youtubeAuthSession,
      set: async (next) => {
        const stored = await call<StoredAuthSession | null>(
          "youtube_auth_session_set",
          { next: next ?? null },
        );
        youtubeAuthSession = stored;
        return stored;
      },
    },

    appleMusicAuth: {
      get: () => appleMusicSession,
      set: async (next) => {
        const stored = await call<AppleMusicSession | null>("apple_music_set", {
          next: next ?? null,
        });
        appleMusicSession = stored;
        return stored;
      },
      signIn: async () => {
        const session = await call<AppleMusicSession>("apple_music_sign_in");
        appleMusicSession = session;
        return session;
      },
      signOut: async () => {
        const signedOut = await call<boolean>("apple_music_sign_out");
        appleMusicSession = null;
        return signedOut;
      },
    },

    openDownloads: (customPath) =>
      call<boolean>("open_downloads", { customPath: customPath ?? null }),
    openExportFolder: (customPath) =>
      call<boolean>("open_export_folder", { customPath: customPath ?? null }),
    openExternal: (url) => call<boolean>("open_external", { url }),
    openCacheFolder: () => call<boolean>("open_cache_folder"),
    setAppIcon: (dataUrl) => call<void>("set_app_icon", { dataUrl }),
    getAppVersion: () => call<string>("get_app_version"),
    importLegacyAuthSession: async () => {
      if (mainAuthSession) return mainAuthSession;
      const stored = await call<StoredAuthSession | null>("auth_session_get");
      mainAuthSession = stored;
      return stored;
    },
    diagnoseNetwork: (hosts) =>
      call<MainNetResult>("diagnose_network", { hosts }),
    probeNetwork: () => call<NetProbeResult>("probe_network"),
    getCacheStats: () => call<ElectronCacheStats>("get_cache_stats"),
    clearCoversCache: () => call<boolean>("clear_cache", { kind: "covers" }),
    clearAudioCache: (clearEntireDb) =>
      call<boolean>("clear_cache", {
        kind: clearEntireDb ? "audio-all" : "audio",
      }),
    clearHttpCache: () => call<boolean>("clear_cache", { kind: "http" }),

    checkForUpdates: () =>
      call<{
        available: boolean;
        version?: string;
        releaseNotes?: string;
        build?: number;
        error?: string;
      }>("updater_check"),
    downloadUpdate: () =>
      call<{ success: boolean; error?: string }>("updater_download"),
    quitAndInstall: () => call<boolean>("updater_quit_and_install"),
    onUpdateAvailable: (callback) =>
      subscribe<{ version: string; releaseNotes?: string; build?: number }>(
        "updater:update-available",
        callback,
      ),
    onUpdateDownloadProgress: (callback) =>
      subscribe<{
        percent: number;
        transferred: number;
        total: number;
        bytesPerSecond: number;
      }>("updater:download-progress", callback),
    onUpdateDownloaded: (callback) =>
      subscribe<{ version: string }>("updater:update-downloaded", callback),
    onUpdateError: (callback) =>
      subscribe<{ message: string }>("updater:error", callback),

    bundleCheck: async () => ({
      available: false,
      reason: "not-supported",
    }),
    bundleDownloadAndInstall: async () => ({
      success: false,
      error: "Mises à jour du bundle non portées sur Tauri pour le moment.",
    }),
    bundleHotSwap: async () => false,
    bundleRollback: async () => false,
    bundleGetStatus: async () => {
      const appVersion = await call<string>("get_app_version");
      return {
        appVersion,
        bundleVersion: appVersion,
        isOta: false,
        sha256: null,
        effectivePath: "embedded",
      };
    },
    onBundleAvailable: unsubscribe,
    onBundleDownloadProgress: unsubscribe,
    onBundleReady: unsubscribe,
    onBundleStamp: unsubscribe,

    touchbarUpdateState: noop,
    onTouchBarAction: unsubscribe,
    sendTouchBarAction: noop,
    getTouchBarInitialState: async () => null,
    onTouchBarRequestSync: unsubscribe,

    overlayUpdateState: (state) => {
      void call("overlay_update_state", { state }).catch(noop);
    },
    overlayReady: () => {
      void call("overlay_ready").catch(noop);
    },
    onOverlayAction: (callback) =>
      subscribe<unknown>("gearmusic://overlay-action", callback),
    sendOverlayAction: (action) => {
      void call("overlay_send_action", { action }).catch(noop);
    },
    toggleOverlay: () => call<boolean>("overlay_toggle"),
    toggleOverlayLock: () => call<boolean>("overlay_toggle_lock"),
    setOverlayLocked: (locked) =>
      call<boolean>("overlay_set_locked", { locked }),
    getOverlayLocked: () => call<boolean>("overlay_get_locked"),
    onOverlayLockState: (callback) =>
      subscribe<boolean>("gearmusic://overlay-lock-state", callback),
    isOverlayOpen: () => call<boolean>("overlay_is_open"),
    closeOverlay: () => {
      void call("overlay_close").catch(noop);
    },
    onOverlayState: (callback) =>
      subscribe<unknown>("gearmusic://overlay-state", callback),
    getOverlayInitialState: () =>
      call<unknown | null>("overlay_get_initial_state"),
    updateOverlaySettings: (settings) => {
      void call("overlay_update_settings", { settings }).catch(noop);
    },
    pauseOverlayShortcuts: (paused) => {
      void call("overlay_pause_shortcuts", { paused }).catch(noop);
    },
    getShortcutStatus: () =>
      call<Record<string, string>>("shortcuts_get_status"),
    onShortcutStatus: (callback) =>
      subscribe<Record<string, string>>(
        "gearmusic://shortcuts-status",
        callback,
      ),
    onOverlaySettingsChanged: unsubscribe,
    onOverlayVisibility: (callback) =>
      subscribe<boolean>("gearmusic://overlay-visibility", callback),
    getOverlaySize: () =>
      call<{ width: number; height: number }>("overlay_get_size"),
    onOverlaySizeChanged: (callback) =>
      subscribe<{ width: number; height: number }>(
        "gearmusic://overlay-size-changed",
        callback,
      ),
    resizeOverlay: (width, height) => {
      void call("overlay_resize_window", { width, height }).catch(noop);
    },
    // Let Windows run the resize loop so the window keeps following the mouse
    // even when the pointer leaves the webview, and so min/max sizes match the
    // native window constraints.
    startOverlayResize: () => {
      void call("overlay_start_resize").catch(noop);
    },
    getOverlayTheme: () => call<string>("overlay_get_theme"),
    onOverlayThemeChanged: (callback) =>
      subscribe<string>("gearmusic://overlay-theme-changed", callback),
    setOverlayAuthenticated: (authenticated) => {
      void call("overlay_set_authenticated", { authenticated }).catch(noop);
    },

    discordUpdateState: (state) => {
      void call("discord_update_state", { payload: state }).catch(noop);
    },
    discordUpdateSettings: (settings) => {
      void call("discord_update_settings", { settings }).catch(noop);
    },
    getDiscordStatus: () =>
      call<{
        connected: boolean;
        username?: string;
        avatarUrl?: string;
        viaArrpc?: boolean;
      }>("discord_get_status"),

    getLaunchAtLogin: () => call<boolean>("get_launch_at_login"),
    setLaunchAtLogin: (enabled) =>
      call<boolean>("set_launch_at_login", { enabled }),
    setRoomControls: (controls) => {
      void call("set_room_controls", { controls }).catch(noop);
    },

    mintPoToken: async (identifier) =>
      (
        await call<{ token: string; expiresAt: number }>(
          "youtube_worker_mint",
          {
            identifier,
          },
        )
      ).token,
    youtubeTvSession: () => call<TvSession>("youtube_worker_tv_session"),
    youtubeEvalPlayer: (output, n, sp, sig) =>
      call<{ sig?: string; n?: string }>("youtube_worker_eval_player", {
        output,
        n,
        sp,
        sig,
      }),
    youtubeSolveN: (playerId, values) =>
      call<SolveResult>("youtube_worker_solve_n", { playerId, values }),
  };

  window.gearmusicElectron = bridge as GearMusicElectronApi;

  void call<SpotifySession | null>("spotify_auth_get")
    .then((stored) => {
      if (!stored) return;
      cacheSpotifySession(stored);
      window.dispatchEvent(new Event("spotify-auth:changed"));
    })
    .catch(noop);
}

let primed = false;

/**
 * Loads the native session files before the React tree imports its stores.
 * Without this, `authSession.get()`/`youtubeAuthSession.get()` return null on
 * the first synchronous read and the app treats a signed-in user as a guest.
 */
export async function primeTauriBridge(): Promise<void> {
  if (primed) return;
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window))
    return;
  primed = true;

  const [auth, youtube, apple, spotify] = await Promise.allSettled([
    call<StoredAuthSession | null>("auth_session_get"),
    call<StoredAuthSession | null>("youtube_auth_session_get"),
    call<AppleMusicSession | null>("apple_music_get"),
    call<SpotifySession | null>("spotify_auth_get"),
  ]);
  if (auth.status === "fulfilled") mainAuthSession = auth.value;
  if (youtube.status === "fulfilled") youtubeAuthSession = youtube.value;
  if (apple.status === "fulfilled") appleMusicSession = apple.value;
  if (spotify.status === "fulfilled" && spotify.value) {
    cacheSpotifySession(spotify.value);
  }
  for (const result of [auth, youtube, apple, spotify]) {
    if (result.status === "rejected") {
      console.warn("[Tauri] session priming failed:", result.reason);
    }
  }
}
