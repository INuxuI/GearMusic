import { SIGNER_WASM_BASE64 } from "../../electron/signer";
import type { GearMusicElectronApi } from "../../electron/preload";

/**
 * Minimal replacement for the Electron preload bridge when GearMusic runs in a
 * plain browser (Android PWA). It provides the two things the renderer really
 * needs to talk to the official API: the HMAC signer and a few no-op desktop
 * integrations. Everything else falls back to the browser's own APIs.
 */

interface SignerWasm {
  memory: WebAssembly.Memory;
  liner_alloc(length: number): number;
  liner_dealloc(ptr: number, length: number): void;
  liner_get_result_ptr(): number;
  liner_get_result_len(): number;
  liner_sign_request(
    methodPtr: number,
    methodLen: number,
    pathPtr: number,
    pathLen: number,
    bodyPtr: number,
    bodyLen: number,
    timestamp: bigint,
    noncePtr: number,
    nonceLen: number,
  ): number;
  liner_sign_cover_url(ptr: number, length: number): number;
}

let wasm: SignerWasm | null = null;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function getWasm(): SignerWasm {
  if (wasm) return wasm;
  const binary = atob(SIGNER_WASM_BASE64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  wasm = new WebAssembly.Instance(new WebAssembly.Module(bytes), {})
    .exports as unknown as SignerWasm;
  return wasm;
}

function passString(value: string): {
  ptr: number;
  len: number;
  free: () => void;
} {
  const w = getWasm();
  const bytes = encoder.encode(value);
  const ptr = w.liner_alloc(bytes.length);
  new Uint8Array(w.memory.buffer, ptr, bytes.length).set(bytes);
  return {
    ptr,
    len: bytes.length,
    free: () => w.liner_dealloc(ptr, bytes.length),
  };
}

function readResult(): string {
  const w = getWasm();
  const ptr = w.liner_get_result_ptr();
  const len = w.liner_get_result_len();
  if (!ptr || len === 0) return "";
  return decoder.decode(new Uint8Array(w.memory.buffer, ptr, len));
}

function randomNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export interface MobileSignRequest {
  method: string;
  path: string;
  body?: string;
  timestamp?: number;
}

export function mobileSignRequest(input: MobileSignRequest) {
  const w = getWasm();
  const timestamp = input.timestamp ?? Math.floor(Date.now() / 1000);
  const nonce = randomNonce();
  const method = passString(input.method);
  const path = passString(input.path);
  const body = passString(input.body ?? "");
  const nonceBuf = passString(nonce);
  try {
    const code = w.liner_sign_request(
      method.ptr,
      method.len,
      path.ptr,
      path.len,
      body.ptr,
      body.len,
      BigInt(timestamp),
      nonceBuf.ptr,
      nonceBuf.len,
    );
    if (code !== 0) throw new Error(`WASM signer failed (${code})`);
    return { signature: readResult(), timestamp, nonce };
  } finally {
    method.free();
    path.free();
    body.free();
    nonceBuf.free();
  }
}

export function mobileSignCoverUrl(payload: string): string {
  const w = getWasm();
  const buf = passString(payload);
  try {
    const code = w.liner_sign_cover_url(buf.ptr, buf.len);
    if (code !== 0) throw new Error(`WASM cover signer failed (${code})`);
    return readResult();
  } finally {
    buf.free();
  }
}

function injectMobileStyles(): void {
  const style = document.createElement("style");
  style.id = "gearmusic-mobile-styles";
  style.textContent = `
    html.mobile-mode, html.mobile-mode body {
      margin: 0 !important;
      padding: 0 !important;
      height: 100% !important;
      overflow: hidden !important;
      background: #000 !important;
      overscroll-behavior: none;
    }
    /* Desktop px sizes are too large for a phone: scale the whole UI down a
       little while keeping the layout intact. */
    html.mobile-mode #root {
      border-radius: 0 !important;
      zoom: 0.9;
    }
    html.mobile-mode [data-window-controls] { display: none !important; }
    html.mobile-mode button { -webkit-tap-highlight-color: transparent; }

    /* Mobile search uses the Explore / Suggestions layout instead of filters. */
    html.mobile-mode [data-mobile-search-filters] { display: none !important; }

    /* With a bottom nav bar the mini player must not overlap the page. */
    html.mobile-mode [class*="-mt-[70px]"] { margin-top: 0 !important; }

    /* Mini player: the desktop 280 + 260px columns overflow a phone screen. */
    html.mobile-mode [data-mobile-mini-grid] {
      grid-template-columns: minmax(0, 1fr) !important;
    }
    html.mobile-mode [data-mobile-mini-controls] { display: none !important; }
    html.mobile-mode [data-mobile-mini-grid] > div:first-child {
      padding-left: 10px !important;
      padding-right: 108px !important;
      gap: 10px !important;
    }
    html.mobile-mode [data-mobile-mini-center] {
      justify-content: flex-end !important;
      gap: 2px !important;
      padding-right: 8px !important;
    }
    html.mobile-mode [data-mobile-mini-center] button[aria-label="Previous track"],
    html.mobile-mode [data-mobile-mini-center] button[aria-label="Next track"] {
      display: inline-flex !important;
      width: 26px !important;
      height: 26px !important;
    }
    html.mobile-mode [data-mobile-mini-center] button[aria-label="Pause"],
    html.mobile-mode [data-mobile-mini-center] button[aria-label="Play"] {
      width: 32px !important;
      height: 32px !important;
    }

    /* Settings: stack the control under the text on narrow screens and let
       descriptions wrap instead of being squeezed into a tiny column. */
    html.mobile-mode [data-mobile-setting-row] {
      flex-direction: column !important;
      align-items: stretch !important;
      gap: 10px !important;
      padding-top: 14px !important;
      padding-bottom: 14px !important;
    }
    html.mobile-mode [data-mobile-setting-row] > div:last-child {
      align-self: flex-start !important;
    }
    html.mobile-mode [data-mobile-setting-desc] {
      max-width: 100% !important;
      font-size: 13px !important;
      line-height: 1.55 !important;
      white-space: normal !important;
    }

    /* Full-screen player: use the artwork itself as the background and put
       the track info and controls at the bottom, like a mobile music app. */
    html.mobile-mode [data-mobile-fs-bg] {
      filter: blur(0) saturate(1.1) !important;
      transform: scale(1.04) !important;
      opacity: 0.92 !important;
    }
    html.mobile-mode [data-mobile-fs-tint] {
      background: linear-gradient(
        to bottom,
        rgba(0, 0, 0, 0.35) 0%,
        rgba(0, 0, 0, 0.05) 28%,
        rgba(0, 0, 0, 0.2) 52%,
        rgba(0, 0, 0, 0.82) 100%
      ) !important;
    }
    html.mobile-mode [data-mobile-fs-layout] { padding: 0 !important; }
    html.mobile-mode [data-mobile-fs-center] {
      justify-content: flex-end !important;
      width: 100% !important;
    }
    html.mobile-mode [data-mobile-fs-elements] {
      width: 100% !important;
      min-width: 0 !important;
      max-width: none !important;
    }
    html.mobile-mode [data-mobile-fs-cover] { display: none !important; }
    html.mobile-mode [data-mobile-fs-column] {
      width: 100% !important;
      min-width: 0 !important;
      padding: 0 22px 20px !important;
    }
    html.mobile-mode [data-mobile-fs-column] > div:first-child {
      margin-top: 0 !important;
    }
    /* Lyrics stay available on mobile: place them above the transport controls. */
    html.mobile-mode [data-mobile-fs-layout] > div:last-child {
      position: absolute !important;
      inset: 56px 0 260px 0 !important;
      z-index: 5 !important;
    }
    html.mobile-mode [data-mobile-fs-center] { z-index: 10 !important; }
  `;
  document.head.appendChild(style);
}

function installFetchProxy(): void {
  const nativeFetch = window.fetch.bind(window);
  const onDevServer =
    location.hostname === "localhost" ||
    location.hostname.startsWith("192.168.");
  if (!onDevServer) return;

  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    let rewritten = url;

    if (url.startsWith("https://soundcloud.com"))
      rewritten = "/mp/sc-home" + url.slice("https://soundcloud.com".length);
    else if (url.startsWith("https://a-v2.sndcdn.com/"))
      rewritten = "/mp/sndcdn/" + url.slice("https://a-v2.sndcdn.com/".length);
    else if (url.startsWith("https://api-v2.soundcloud.com/"))
      rewritten =
        "/mp/sc-api/" + url.slice("https://api-v2.soundcloud.com/".length);
    else if (url.startsWith("https://www.youtube.com/sw.js_data"))
      rewritten = "/mp/yt-sw";
    else if (url.startsWith("https://www.youtube.com/"))
      rewritten = "/mp/yt/" + url.slice("https://www.youtube.com/".length);
    else if (url.startsWith("https://music.youtube.com/"))
      rewritten = "/mp/ytm/" + url.slice("https://music.youtube.com/".length);

    if (rewritten === url) return nativeFetch(input, init);
    if (input instanceof Request)
      return nativeFetch(new Request(rewritten, input));
    return nativeFetch(rewritten, init);
  }) as typeof window.fetch;
}

export function installMobileBridge(): void {
  if (window.gearmusicElectron) return;

  document.documentElement.classList.add("mobile-mode");
  installFetchProxy();
  injectMobileStyles();

  const noop = () => {};
  const api = {
    platform: "android",
    getAppVersion: async () =>
      typeof __APP_VERSION__ === "undefined" ? "" : __APP_VERSION__,
    signRequest: async (request: MobileSignRequest) =>
      mobileSignRequest(request),
    signCoverUrl: async (payload: string) => mobileSignCoverUrl(payload),
    syncServerTime: async () => {},
    notePresence: noop,
    closeOverlay: noop,
    setOverlayAuthenticated: noop,
    getOverlaySize: async () => ({ width: 320, height: 56 }),
    updateOverlaySettings: async () => {},
    getOverlayTheme: async () => "dark",
    onOverlayState: () => noop,
    onOverlayVisibility: () => noop,
    onOverlayThemeChanged: () => noop,
    onOverlayLockState: () => noop,
    onWindowStateChange: () => noop,
    isMaximized: async () => false,
    isFullScreen: async () => false,
    onDeeplink: () => noop,
  };

  window.gearmusicElectron = api as unknown as GearMusicElectronApi;
}
