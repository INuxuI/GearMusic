import { BrowserWindow, ipcMain, session, shell } from "electron";
import { isTrustedSender as fromApp } from "./ipc-guard.js";
import {
  readAppleMusicSession,
  writeAppleMusicSession,
  type AppleMusicSession,
} from "./appleMusicSessionStore.js";

const AUTH_PARTITION = "apple-music-auth";
const LOGIN_URL = "https://music.apple.com/login";
const SIGN_IN_TIMEOUT_MS = 5 * 60_000;
const COOKIE_POLL_MS = 800;

let activeCancel: ((error: Error) => void) | null = null;

function isSession(value: unknown): value is AppleMusicSession {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.mediaUserToken === "string" &&
    Boolean(candidate.mediaUserToken) &&
    typeof candidate.connectedAt === "number"
  );
}

function isAppleUrl(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).hostname;
    return host === "apple.com" || host.endsWith(".apple.com");
  } catch {
    return false;
  }
}

function cookieToken(value: string): string {
  const trimmed = value.trim().replace(/^"|"$/g, "");
  try {
    return decodeURIComponent(trimmed);
  } catch {
    return trimmed;
  }
}

function authorizeInAppleMusicWindow(): Promise<AppleMusicSession> {
  activeCancel?.(
    new Error("Apple Music sign-in was replaced by a newer attempt."),
  );
  activeCancel = null;

  const parent = BrowserWindow.getFocusedWindow();
  const authWindow = new BrowserWindow({
    width: 520,
    height: 760,
    minWidth: 420,
    minHeight: 600,
    ...(parent ? { parent } : {}),
    show: false,
    autoHideMenuBar: true,
    title: "Apple Music",
    webPreferences: {
      partition: AUTH_PARTITION,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  authWindow.setMenuBarVisibility(false);

  return new Promise<AppleMusicSession>((resolve, reject) => {
    let settled = false;
    let poll: ReturnType<typeof setInterval> | null = null;
    let timeout: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (poll) clearInterval(poll);
      if (timeout) clearTimeout(timeout);
      poll = null;
      timeout = null;
      if (activeCancel === fail) activeCancel = null;
      if (!authWindow.isDestroyed()) authWindow.destroy();
    };
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };
    const succeed = (value: AppleMusicSession) => {
      if (settled) return;
      settled = true;
      cleanup();
      writeAppleMusicSession(value);
      resolve(value);
    };
    const checkCookie = async () => {
      if (settled || authWindow.isDestroyed()) return;
      try {
        const cookies = await authWindow.webContents.session.cookies.get({
          name: "media-user-token",
        });
        const cookie = cookies.find((item) =>
          (item.domain ?? "").endsWith("music.apple.com"),
        );
        if (!cookie?.value) return;
        const token = cookieToken(cookie.value);
        if (!token) return;
        succeed({ mediaUserToken: token, connectedAt: Date.now() });
      } catch {
        // The window may be mid-navigation; the next poll retries.
      }
    };

    activeCancel = fail;
    authWindow.once("ready-to-show", () => authWindow.show());
    authWindow.on("closed", () => {
      if (!settled) fail(new Error("Apple Music sign-in window was closed."));
    });

    authWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (isAppleUrl(url)) return { action: "allow" };
      void shell.openExternal(url);
      return { action: "deny" };
    });
    authWindow.webContents.setUserAgent(
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 13_3_1) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.4 Safari/605.1.15",
    );
    authWindow.webContents.on("will-navigate", (event, url) => {
      if (!isAppleUrl(url)) event.preventDefault();
    });
    authWindow.webContents.on("will-redirect", (event, url) => {
      if (!isAppleUrl(url)) event.preventDefault();
    });
    authWindow.webContents.on("did-navigate", () => void checkCookie());
    authWindow.webContents.on("did-frame-navigate", () => void checkCookie());
    authWindow.webContents.on("did-finish-load", () => void checkCookie());

    poll = setInterval(() => void checkCookie(), COOKIE_POLL_MS);
    timeout = setTimeout(() => {
      fail(new Error("Apple Music sign-in timed out. Please try again."));
    }, SIGN_IN_TIMEOUT_MS);

    void authWindow.loadURL(LOGIN_URL).catch(fail);
  });
}

export function registerAppleMusicAuthIpc(): void {
  ipcMain.on("apple-music-auth:get-session", (event) => {
    event.returnValue = fromApp(event) ? readAppleMusicSession() : null;
  });

  ipcMain.handle("apple-music-auth:set-session", (event, next: unknown) => {
    if (!fromApp(event)) return null;
    writeAppleMusicSession(isSession(next) ? next : null);
    return readAppleMusicSession();
  });

  ipcMain.handle("apple-music-auth:sign-out", async (event) => {
    if (!fromApp(event)) return false;
    activeCancel?.(new Error("Apple Music sign-in was cancelled."));
    writeAppleMusicSession(null);
    try {
      await session
        .fromPartition(AUTH_PARTITION)
        .clearStorageData({ storages: ["cookies"] });
    } catch {
      // The in-memory session is already gone; stale web cookies are harmless.
    }
    return true;
  });

  ipcMain.handle("apple-music-auth:sign-in", async (event) => {
    if (!fromApp(event)) throw new Error("Unauthorized");
    return authorizeInAppleMusicWindow();
  });
}
