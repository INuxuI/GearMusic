import fs from "node:fs";
import path from "node:path";
import { app, safeStorage } from "electron";

export interface AppleMusicSession {
  mediaUserToken: string;
  connectedAt: number;
}

const SESSION_FILE = path.join(
  app.getPath("userData"),
  "auth",
  "apple-music-session.json",
);

function isSession(value: unknown): value is AppleMusicSession {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.mediaUserToken === "string" &&
    Boolean(candidate.mediaUserToken) &&
    typeof candidate.connectedAt === "number"
  );
}

export function readAppleMusicSession(): AppleMusicSession | null {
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

export function writeAppleMusicSession(next: AppleMusicSession | null): void {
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
    console.error("[Apple Music] saving the session failed:", error);
  }
}
