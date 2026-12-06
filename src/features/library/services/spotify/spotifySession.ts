export interface SpotifySession {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  clientId: string;
  scope?: string;
}

const AUTH_CHANGED_EVENT = "spotify-auth:changed";
const REFRESH_MARGIN_MS = 60_000;

let pendingRefresh: Promise<SpotifySession | null> | null = null;

function bridge() {
  if (typeof window === "undefined") return null;
  return window.gearmusicElectron?.spotifyAuth ?? null;
}

function notifyChanged(): void {
  globalThis.dispatchEvent?.(new Event(AUTH_CHANGED_EVENT));
}

export function onSpotifyAuthChanged(listener: () => void): () => void {
  globalThis.addEventListener?.(AUTH_CHANGED_EVENT, listener);
  return () => globalThis.removeEventListener?.(AUTH_CHANGED_EVENT, listener);
}

export function getSpotifySession(): SpotifySession | null {
  return bridge()?.get() ?? null;
}

export function getSpotifySessionKey(): string | null {
  const session = getSpotifySession();
  return session ? `${session.refreshToken}:${session.clientId}` : null;
}

export async function signInSpotify(clientId: string): Promise<SpotifySession> {
  const api = bridge();
  if (!api) {
    throw new Error(
      "Spotify connection is not available — restart GearMusic completely.",
    );
  }
  const session = await api.signIn(clientId);
  if (!session) throw new Error("Spotify did not return a session.");
  notifyChanged();
  return session;
}

export async function setSpotifySession(
  session: SpotifySession | null,
): Promise<void> {
  await bridge()?.set(session);
  notifyChanged();
}

export async function signOutSpotify(): Promise<void> {
  await bridge()?.signOut();
  pendingRefresh = null;
  notifyChanged();
}

async function refreshSession(
  current: SpotifySession,
  signal?: AbortSignal,
): Promise<SpotifySession | null> {
  try {
    const response = await fetch("https://accounts.spotify.com/api/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: current.refreshToken,
        client_id: current.clientId,
      }),
      signal,
    });
    if (!response.ok) {
      if (response.status === 400 || response.status === 401)
        await signOutSpotify();
      return null;
    }
    const data = (await response.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
    };
    const next: SpotifySession = {
      ...current,
      accessToken: data.access_token,
      refreshToken: data.refresh_token || current.refreshToken,
      expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
      ...(data.scope ? { scope: data.scope } : {}),
    };
    await setSpotifySession(next);
    return next;
  } catch {
    return null;
  }
}

/** Ignores the expiry cache and refreshes the token right away. */
export async function forceRefreshSpotifyAuthorization(
  signal?: AbortSignal,
): Promise<string | null> {
  const current = getSpotifySession();
  if (!current) return null;
  const next = await refreshSession(current, signal);
  return next ? `Bearer ${next.accessToken}` : null;
}

export async function getSpotifyAuthorization(
  signal?: AbortSignal,
): Promise<string | null> {
  const current = getSpotifySession();
  if (!current) return null;
  if (current.expiresAt - REFRESH_MARGIN_MS > Date.now())
    return `Bearer ${current.accessToken}`;
  pendingRefresh ??= refreshSession(current, signal).finally(() => {
    pendingRefresh = null;
  });
  const next = await pendingRefresh;
  return next ? `Bearer ${next.accessToken}` : null;
}
