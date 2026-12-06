export interface AppleMusicSession {
  mediaUserToken: string;
  connectedAt: number;
}

const AUTH_CHANGED_EVENT = "apple-music-auth:changed";

function bridge() {
  if (typeof window === "undefined") return null;
  return window.gearmusicElectron?.appleMusicAuth ?? null;
}

function notifyChanged(): void {
  globalThis.dispatchEvent?.(new Event(AUTH_CHANGED_EVENT));
}

export function onAppleMusicAuthChanged(listener: () => void): () => void {
  globalThis.addEventListener?.(AUTH_CHANGED_EVENT, listener);
  return () => globalThis.removeEventListener?.(AUTH_CHANGED_EVENT, listener);
}

export function getAppleMusicSession(): AppleMusicSession | null {
  return bridge()?.get() ?? null;
}

export function getAppleMusicSessionKey(): string | null {
  const session = getAppleMusicSession();
  return session
    ? `${session.connectedAt}:${session.mediaUserToken.slice(0, 16)}`
    : null;
}

export async function signInAppleMusic(): Promise<AppleMusicSession> {
  const api = bridge();
  if (!api) {
    throw new Error(
      "Apple Music connection is not available — restart GearMusic completely.",
    );
  }
  const session = await api.signIn();
  if (!session) throw new Error("Apple Music did not return a session.");
  notifyChanged();
  return session;
}

export async function signOutAppleMusic(): Promise<void> {
  await bridge()?.signOut();
  notifyChanged();
}
