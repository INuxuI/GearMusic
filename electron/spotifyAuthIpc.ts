import http from "node:http";
import crypto from "node:crypto";
import { ipcMain, shell } from "electron";
import { isTrustedSender as fromApp } from "./ipc-guard.js";
import {
  readSpotifySession,
  writeSpotifySession,
  type SpotifySession,
} from "./spotifySessionStore.js";

const REDIRECT_PORT = 43175;
const REDIRECT_URI = `http://127.0.0.1:${REDIRECT_PORT}/callback`;
const SCOPES = "playlist-read-private playlist-read-collaborative";
const SIGN_IN_TIMEOUT_MS = 5 * 60_000;

interface ActiveSignIn {
  server: http.Server;
  cancel: (reason: string) => void;
}

let activeSignIn: ActiveSignIn | null = null;

interface TokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
}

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

async function exchangeCode(
  code: string,
  verifier: string,
  clientId: string,
): Promise<SpotifySession> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: REDIRECT_URI,
    client_id: clientId,
    code_verifier: verifier,
  });
  const response = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });
  const data = (await response
    .json()
    .catch(() => null)) as TokenResponse | null;
  if (!response.ok || !data?.access_token || !data.refresh_token) {
    throw new Error(
      `Spotify authorization failed: ${data?.error ?? `HTTP ${response.status}`}`,
    );
  }
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
    clientId,
    ...(data.scope ? { scope: data.scope } : {}),
  };
}

async function authorizeInBrowser(
  clientId: string,
): Promise<{ code: string; verifier: string }> {
  // A previous attempt may still be waiting for a browser callback on the
  // fixed redirect port. Cancel it before binding again.
  activeSignIn?.cancel("Spotify sign-in was replaced by a newer attempt.");
  activeSignIn = null;

  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto
    .createHash("sha256")
    .update(verifier)
    .digest("base64url");
  const state = crypto.randomBytes(16).toString("base64url");

  const authorizeUrl = new URL("https://accounts.spotify.com/authorize");
  authorizeUrl.searchParams.set("client_id", clientId);
  authorizeUrl.searchParams.set("response_type", "code");
  authorizeUrl.searchParams.set("redirect_uri", REDIRECT_URI);
  authorizeUrl.searchParams.set("scope", SCOPES);
  authorizeUrl.searchParams.set("state", state);
  authorizeUrl.searchParams.set("code_challenge_method", "S256");
  authorizeUrl.searchParams.set("code_challenge", challenge);

  return new Promise<{ code: string; verifier: string }>((resolve, reject) => {
    let settled = false;
    let cleanup: () => void = () => {};
    const server = http.createServer((req, res) => {
      const url = new URL(req.url ?? "/", `http://127.0.0.1:${REDIRECT_PORT}`);
      if (url.pathname !== "/callback") {
        res.writeHead(404).end("Not found");
        return;
      }
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(
        "<!doctype html><html><body style='font-family:sans-serif;background:#121212;color:#fff;display:grid;place-items:center;height:100vh;margin:0'><div><h1>Connecté à Spotify</h1><p>Tu peux fermer cette page et revenir sur GearMusic.</p></div></body></html>",
      );
      if (settled) return;
      settled = true;
      cleanup();
      const error = url.searchParams.get("error");
      if (error) {
        reject(new Error(`Spotify sign-in was refused: ${error}`));
        return;
      }
      if (url.searchParams.get("state") !== state) {
        reject(new Error("Spotify sign-in check failed, please retry."));
        return;
      }
      const code = url.searchParams.get("code");
      if (!code) {
        reject(new Error("Spotify sign-in returned no code."));
        return;
      }
      resolve({ code, verifier });
    });

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error("Spotify sign-in timed out. Please try again."));
    }, SIGN_IN_TIMEOUT_MS);
    cleanup = () => {
      clearTimeout(timer);
      if (activeSignIn?.server === server) activeSignIn = null;
      if (server.listening) server.close();
    };
    activeSignIn = {
      server,
      cancel: (reason) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error(reason));
      },
    };

    server.on("error", (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    });
    server.listen(REDIRECT_PORT, "127.0.0.1", () => {
      void shell.openExternal(authorizeUrl.toString()).catch((error) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error);
      });
    });
  });
}

export function registerSpotifyAuthIpc(): void {
  ipcMain.on("spotify-auth:get-session", (event) => {
    event.returnValue = fromApp(event) ? readSpotifySession() : null;
  });

  ipcMain.handle("spotify-auth:set-session", (event, next: unknown) => {
    if (!fromApp(event)) return null;
    writeSpotifySession(isSession(next) ? next : null);
    return readSpotifySession();
  });

  ipcMain.handle("spotify-auth:sign-out", (event) => {
    if (!fromApp(event)) return false;
    writeSpotifySession(null);
    return true;
  });

  ipcMain.handle("spotify-auth:sign-in", async (event, clientId: unknown) => {
    if (!fromApp(event)) throw new Error("Unauthorized");
    if (typeof clientId !== "string" || !clientId.trim()) {
      throw new Error("A Spotify Client ID is required.");
    }
    const id = clientId.trim();
    const { code, verifier } = await authorizeInBrowser(id);
    const session = await exchangeCode(code, verifier, id);
    writeSpotifySession(session);
    return session;
  });
}
