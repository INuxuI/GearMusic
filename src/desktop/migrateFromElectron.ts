import { tauriCall } from "./tauriIpc";

/**
 * One-time import of the Electron profile into the Tauri webview.
 *
 * Electron and WebView2 keep localStorage in separate Chromium profiles, so
 * the React app would otherwise start on the onboarding screen even though the
 * user already has an account, playlists, likes and a queue. The Electron side
 * is exported ahead of time (see scripts/export-electron-data.cjs) into
 * `<userData>/migration/localstorage.json`; the Rust command hands the JSON
 * over once and removes it.
 */
const MIGRATION_FLAG = "gearmusic_tauri_migrated_v1";

// The Electron build persisted its settings under a different app slug. This
// prefix is only read while importing an existing profile; everything written
// by the Tauri app uses the GearMusic names.
const LEGACY_APP_SLUG = "liner";

function remapLegacyKey(key: string): string {
  const underscore = `${LEGACY_APP_SLUG}_`;
  if (key.startsWith(underscore)) {
    return `gearmusic_${key.slice(underscore.length)}`;
  }
  const colon = `${LEGACY_APP_SLUG}:`;
  if (key.startsWith(colon)) {
    return `gearmusic:${key.slice(colon.length)}`;
  }
  return key;
}

function runningInTauri(): boolean {
  return (
    typeof window !== "undefined" &&
    "__TAURI_INTERNALS__" in (window as unknown as Record<string, unknown>)
  );
}

export async function migrateFromElectron(): Promise<void> {
  if (!runningInTauri()) return;
  try {
    if (localStorage.getItem(MIGRATION_FLAG) === "1") return;
  } catch {
    return;
  }

  try {
    const raw = await tauriCall<string | null>("migration_take_localstorage");
    let imported = 0;
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        for (const [legacyKey, value] of Object.entries(
          parsed as Record<string, unknown>,
        )) {
          if (typeof value !== "string") continue;
          const key = remapLegacyKey(legacyKey);
          // Never overwrite something the user already changed in Tauri.
          if (localStorage.getItem(key) !== null) continue;
          localStorage.setItem(key, value);
          imported += 1;
        }
      }
    }
    localStorage.setItem(MIGRATION_FLAG, "1");
    if (imported > 0) {
      console.info(`[migration] imported ${imported} localStorage keys`);
    }
  } catch (err) {
    console.warn("[migration] Electron profile import failed", err);
  }
}
