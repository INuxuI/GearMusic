import { DIAG_ENDPOINTS } from "./diagnostics";
import type { ConnectionProbe } from "./classify";

const API_PROBE_TIMEOUT_MS = 6000;

async function probeApi(): Promise<ConnectionProbe["api"]> {
  try {
    const res = await fetch(`${DIAG_ENDPOINTS.api}/health`, {
      cache: "no-store",
      signal: AbortSignal.timeout(API_PROBE_TIMEOUT_MS),
    });
    return { ok: res.ok, status: res.status };
  } catch {
    return { ok: false };
  }
}

export async function probeConnection(): Promise<ConnectionProbe> {
  const deviceOnline =
    typeof navigator === "undefined" ? true : navigator.onLine;

  // On the mobile PWA the desktop health probe is not meaningful (CORS / no
  // native network diagnostics). Trust the browser's own online state instead
  // of showing a misleading "no connection" banner.
  if (
    typeof document !== "undefined" &&
    document.documentElement.classList.contains("mobile-mode")
  ) {
    return {
      deviceOnline,
      api: { ok: true, status: 200 },
      internet: deviceOnline,
      youtube: null,
      country: null,
    };
  }

  const bridge =
    typeof window !== "undefined" ? window.gearmusicElectron?.probeNetwork : null;
  const [api, net] = await Promise.all([
    probeApi(),
    bridge ? bridge().catch(() => null) : Promise.resolve(null),
  ]);
  return {
    deviceOnline,
    api,
    internet: net ? net.internet : null,
    youtube: net ? net.youtube : null,
    youtubeFailure: net?.youtubeFailure ?? null,
    country: net?.country ?? null,
  };
}
