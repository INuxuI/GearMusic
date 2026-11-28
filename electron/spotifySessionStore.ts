import fs from "node:fs";
import path from "node:path";
import { app, safeStorage } from "electron";

export interface SpotifySession {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  clientId: string;
  scope?: string;
}

const SESSION_FILE = path.join(
  app.getPath("userData"),
  "auth",
  "spotify-session.json",
);

function isSession(value: unknown): value is SpotifySession {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.accessToken === "string" &&
    Boolean(candidate.accessToken) &&
    typeof candidate.refreshToken === "string" &&
    Boolean(candidate.refreshToken) &&
    typeof candidate.clientId === "string" &&
    Boolean(candidate.clientId) &&
    typeof candidate.expiresAt === "number"
  );
}

export function readSpotifySession(): SpotifySession | null {
  try {
    if (!fs.existsSync(SESSION_FILE)) return null;
    const raw = fs.readFileSync(SESSION_FILE);
    const text = safeStorage.isEncryptionAvailable()
      ? safeStorage.decryptString(raw)
      : raw.toString("utf8");
    const parsed: unknown = JSON.parse(text);
    return isSession(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function writeSpotifySession(next: SpotifySession | null): void {
  try {
    fs.mkdirSync(path.dirname(SESSION_FILE), { recursive: true });
    if (!next) {
      fs.rmSync(SESSION_FILE, { force: true });
      return;
    }
    const text = JSON.stringify(next);
    const data = safeStorage.isEncryptionAvailable()
      ? safeStorage.encryptString(text)
      : Buffer.from(text, "utf8");
    fs.writeFileSync(SESSION_FILE, data);
  } catch (error) {
    console.error("[Spotify] saving the session failed:", error);
  }
}
