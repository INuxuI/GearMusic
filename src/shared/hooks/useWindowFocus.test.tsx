import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

interface BridgeState {
  isMaximized?: boolean;
  isFullScreen?: boolean;
  isVisible?: boolean;
  isFocused?: boolean;
}

function stubBridge(initial: BridgeState) {
  const listeners = new Set<(state: BridgeState) => void>();
  const send = (state: BridgeState) => {
    for (const listener of listeners) listener(state);
  };
  const getWindowState = vi.fn().mockResolvedValue(initial);
  vi.stubGlobal("gearmusicElectron", {
    getWindowState,
    onWindowStateChange: (cb: (state: BridgeState) => void) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  });
  return { send, getWindowState };
}

describe("useWindowFocus", () => {
  let container: HTMLDivElement;
  let root: Root;
  let latest: boolean;

  beforeEach(() => {
    vi.resetModules();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    latest = false;
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    document.documentElement.removeAttribute("data-window-inactive");
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  async function mountProbe() {
    const mod = await import("./useWindowFocus");
    function Probe() {
      latest = mod.useWindowFocus();
      return <div data-focused={String(latest)} />;
    }
    await act(async () => root.render(<Probe />));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    return mod;
  }

  it("trusts native window state over stale DOM focus in WebView2", async () => {
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    const bridge = stubBridge({ isFocused: false, isVisible: true });
    await mountProbe();

    expect(latest).toBe(false);
    expect(document.documentElement.hasAttribute("data-window-inactive")).toBe(
      true,
    );

    await act(async () => {
      bridge.send({ isFocused: true, isVisible: true });
    });
    expect(latest).toBe(true);
    expect(document.documentElement.hasAttribute("data-window-inactive")).toBe(
      false,
    );

    await act(async () => {
      bridge.send({ isFocused: false, isVisible: true });
    });
    expect(latest).toBe(false);

    // Minimized or hidden: not focused even if the DOM still claims focus.
    await act(async () => {
      bridge.send({ isFocused: true, isVisible: false });
    });
    expect(latest).toBe(false);
    expect(bridge.getWindowState).toHaveBeenCalledTimes(1);
  });

  it("notifies non-React focus subscribers of native window state changes", async () => {
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    const bridge = stubBridge({ isFocused: false, isVisible: true });
    const mod = await import("./useWindowFocus");
    const seen: boolean[] = [];
    const stop = mod.onWindowFocusChange((focused) => seen.push(focused));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(seen).toEqual([false]);
    expect(mod.isWindowFocused()).toBe(false);

    await act(async () => {
      bridge.send({ isFocused: true, isVisible: true });
    });
    expect(seen).toEqual([false, true]);
    expect(mod.isWindowFocused()).toBe(true);

    await act(async () => {
      bridge.send({ isFocused: true, isVisible: false });
    });
    expect(seen).toEqual([false, true, false]);

    stop();
    await act(async () => {
      bridge.send({ isFocused: true, isVisible: true });
    });
    expect(seen).toEqual([false, true, false]);
  });

  it("notifies non-React subscribers of DOM focus without the native bridge", async () => {
    let focused = true;
    vi.spyOn(document, "hasFocus").mockImplementation(() => focused);
    vi.stubGlobal("gearmusicElectron", undefined);
    const mod = await import("./useWindowFocus");
    const seen: boolean[] = [];
    mod.onWindowFocusChange((value) => seen.push(value));

    focused = false;
    window.dispatchEvent(new Event("blur"));
    focused = true;
    window.dispatchEvent(new Event("focus"));
    expect(seen).toEqual([false, true]);
  });

  it("falls back to DOM focus when no native window state is available", async () => {
    let focused = false;
    vi.spyOn(document, "hasFocus").mockImplementation(() => focused);
    await mountProbe();

    expect(latest).toBe(false);
    expect(document.documentElement.hasAttribute("data-window-inactive")).toBe(
      true,
    );

    focused = true;
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(latest).toBe(true);
    expect(document.documentElement.hasAttribute("data-window-inactive")).toBe(
      false,
    );

    focused = false;
    await act(async () => {
      window.dispatchEvent(new Event("blur"));
    });
    expect(latest).toBe(false);
  });
});
