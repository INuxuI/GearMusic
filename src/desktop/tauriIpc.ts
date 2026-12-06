/**
 * Tauri IPC helper shared by the renderer bridge and the desktop workers.
 *
 * The webview runs with web security disabled so the renderer can talk to the
 * GearMusic API and the media hosts exactly like the Electron build does (Electron
 * rewrites CORS headers in the main process). Chromium then stops sending the
 * `Origin` header on the custom-protocol IPC request, which Tauri rejects.
 *
 * Tauri's own fallback (window.ipc.postMessage) does not need that header, but
 * it needs the runtime invoke key and the public `invoke` helper is frozen.
 * The key travels in the first custom-protocol request, so it is captured once
 * at boot and every call below uses the postMessage path instead.
 */
interface TauriInternals {
  invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
  metadata?: {
    currentWebview?: { label?: string };
    currentWindow?: { label?: string };
  };
  transformCallback?: (
    callback: (payload: unknown) => void,
    once?: boolean,
  ) => number;
  unregisterCallback?: (id: number) => void;
}

interface TauriWindow extends Window {
  __TAURI_INTERNALS__?: TauriInternals;
  ipc?: { postMessage: (message: string) => void };
}

let invokeKey: string | null = null;
let keyWaiters: Array<(key: string | null) => void> = [];

export function tauriInternals(): TauriInternals | null {
  return (window as TauriWindow).__TAURI_INTERNALS__ ?? null;
}

function resolveKeyWaiters(): void {
  if (!invokeKey || keyWaiters.length === 0) return;
  const waiters = keyWaiters;
  keyWaiters = [];
  for (const resolve of waiters) resolve(invokeKey);
}

function waitForInvokeKey(timeoutMs: number): Promise<string | null> {
  if (invokeKey) return Promise.resolve(invokeKey);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (key: string | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(key);
    };
    const timer = setTimeout(() => {
      keyWaiters = keyWaiters.filter((waiter) => waiter !== finish);
      finish(null);
    }, timeoutMs);
    keyWaiters.push(finish);
  });
}

function captureInvokeKey(): void {
  const api = tauriInternals();
  if (!api || invokeKey) return;

  // Keep this wrapper installed: the first `ipc.localhost` request can happen
  // after `api.invoke` returns (Chromium schedules it), and restoring the
  // wrapper immediately was what made the key capture intermittent.
  const originalFetch = window.fetch;
  window.fetch = function (input: RequestInfo | URL, init?: RequestInit) {
    if (!invokeKey) {
      try {
        const url =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.href
              : input.url;
        if (url.includes("ipc.localhost")) {
          const headers = new Headers(
            init?.headers ??
              (input instanceof Request ? input.headers : undefined),
          );
          const key = headers.get("Tauri-Invoke-Key");
          if (key) {
            invokeKey = key;
            resolveKeyWaiters();
          }
        }
      } catch {
        // header lookup is best effort, the fallback below keeps working
      }
    }
    return originalFetch.call(window, input, init);
  };

  // The executor usually runs synchronously, but retry a few times in case the
  // first request is delayed by the webview boot sequence.
  let attempts = 0;
  const ping = () => {
    if (invokeKey || attempts >= 6) return;
    attempts += 1;
    void api.invoke("get_app_version").catch(() => {});
    setTimeout(ping, 250);
  };
  ping();
}

export function prepareTauriIpc(): void {
  captureInvokeKey();
}

/**
 * Tauri wraps replies that go through its Channel optimisation (arrays, objects
 * and raw byte payloads on Windows) as `{ message, index }`. The official
 * `invoke` helper unwraps this inside `Channel`; our direct callback has to do
 * it here.
 */
function unwrapChannelValue(value: unknown): unknown {
  if (
    value !== null &&
    typeof value === "object" &&
    "message" in value &&
    "index" in value &&
    typeof (value as { index?: unknown }).index === "number" &&
    !("end" in value)
  ) {
    return (value as { message: unknown }).message;
  }
  return value;
}

export async function tauriCall<T>(
  command: string,
  args?: Record<string, unknown>,
): Promise<T> {
  const api = tauriInternals();
  const ipc = (window as TauriWindow).ipc;

  if (api && ipc) {
    // Give the boot-time key capture a short window before falling back to
    // `api.invoke`, which hangs when web security is disabled.
    const key = invokeKey ?? (await waitForInvokeKey(2000));
    if (key && api.transformCallback) {
      return new Promise<T>((resolve, reject) => {
        let errorId: number | undefined;
        const callbackId = api.transformCallback!((value) => {
          resolve(unwrapChannelValue(value) as T);
          if (errorId !== undefined) api.unregisterCallback?.(errorId);
        }, true);
        errorId = api.transformCallback!((value) => {
          reject(value);
          api.unregisterCallback?.(callbackId);
        }, true);

        try {
          ipc.postMessage(
            JSON.stringify({
              cmd: command,
              callback: callbackId,
              error: errorId,
              payload: args ?? {},
              __TAURI_INVOKE_KEY__: key,
            }),
          );
        } catch (err) {
          api.unregisterCallback?.(callbackId);
          if (errorId !== undefined) api.unregisterCallback?.(errorId);
          reject(err);
        }
      });
    }
  }

  if (!api) return Promise.reject(new Error("Tauri IPC unavailable"));
  return api.invoke(command, args) as Promise<T>;
}
