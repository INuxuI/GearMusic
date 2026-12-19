import { getTvSession } from "./tv-session";
import { solveN } from "./n-solver";
import { mintWebPoToken } from "./web-minter";
import { evalPlayerScript } from "./eval-player";

interface WebviewMessageEvent {
  data: unknown;
}

interface ChromeWebview {
  postMessage: (message: unknown) => void;
  addEventListener?: (
    type: "message",
    listener: (event: WebviewMessageEvent) => void,
  ) => void;
}

interface WorkerScope {
  chrome?: { webview?: ChromeWebview };
  __gearmusicYoutubeWorker?: {
    handle: (
      id: number,
      method: string,
      payload: Record<string, unknown>,
    ) => void;
  };
}

interface WorkerRequest {
  type?: string;
  id?: number;
  method?: string;
  payload?: Record<string, unknown>;
}

const scope = globalThis as WorkerScope;
const webview = scope.chrome?.webview;

function post(message: unknown): void {
  try {
    // Tauri's own WebView2 IPC handler reads messages as strings and aborts
    // the event chain on objects, so the worker always sends JSON text.
    webview?.postMessage(JSON.stringify(message));
  } catch {
    // The host is gone; nothing left to report to.
  }
}

async function run(method: string, payload: Record<string, unknown>) {
  if (method === "mint") {
    return mintWebPoToken(String(payload.identifier));
  }
  if (method === "tv-session") {
    return (await getTvSession()).session;
  }
  if (method === "solve-n") {
    return solveN(
      String(payload.playerId),
      Array.isArray(payload.values) ? payload.values.map(String) : [],
    );
  }
  if (method === "eval-player") {
    const text = (value: unknown) =>
      typeof value === "string" ? value : undefined;
    return evalPlayerScript(String(payload.output ?? ""), {
      n: text(payload.n),
      sp: text(payload.sp),
      sig: text(payload.sig),
    });
  }
  throw new Error(`unknown YouTube worker method ${method}`);
}

async function handle(
  id: number,
  method: string,
  payload: Record<string, unknown>,
): Promise<void> {
  try {
    const value = await run(method, payload);
    post({ id, ok: true, value });
  } catch (error) {
    post({
      id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

scope.__gearmusicYoutubeWorker = { handle };

// The Rust side may install its message handler after this script runs, so the
// readiness signal is repeated until the host acknowledges it.
let readyTimer: ReturnType<typeof setInterval> | undefined;
const announce = () => post({ type: "ready" });
announce();
readyTimer = setInterval(announce, 500);

webview?.addEventListener?.("message", (event) => {
  const data = event.data as WorkerRequest | undefined;
  if (!data || typeof data !== "object") return;
  if (data.type === "ack") {
    if (readyTimer !== undefined) clearInterval(readyTimer);
    readyTimer = undefined;
    return;
  }
  if (typeof data.id === "number" && typeof data.method === "string") {
    void handle(data.id, data.method, data.payload ?? {});
  }
});
