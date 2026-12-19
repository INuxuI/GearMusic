import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface BridgeState {
  isFocused?: boolean;
  isVisible?: boolean;
}

function stubBridge(initial: BridgeState) {
  const listeners = new Set<(state: BridgeState) => void>();
  const send = (state: BridgeState) => {
    for (const listener of listeners) listener(state);
  };
  vi.stubGlobal("gearmusicElectron", {
    getWindowState: vi.fn().mockResolvedValue(initial),
    onWindowStateChange: (cb: (state: BridgeState) => void) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  });
  return { send };
}

describe("FrameLoop", () => {
  let frames: Map<number, FrameRequestCallback>;
  let nextId: number;

  beforeEach(() => {
    vi.resetModules();
    frames = new Map();
    nextId = 1;
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      const id = nextId++;
      frames.set(id, cb);
      return id;
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => {
      frames.delete(id);
    });
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  function flushFrame(now: number) {
    const entries = [...frames.entries()];
    frames.clear();
    for (const [, cb] of entries) cb(now);
  }

  it("stops ticking when the visible window loses focus and resumes on focus", async () => {
    const bridge = stubBridge({ isFocused: true, isVisible: true });
    const { FrameLoop } = await import("./frameLoop");
    const ticks: number[] = [];
    const loop = new FrameLoop((now) => {
      ticks.push(now);
      return "animate";
    });

    loop.poke();
    flushFrame(16);
    flushFrame(32);
    expect(ticks).toEqual([16, 32]);
    expect(frames.size).toBe(1);

    bridge.send({ isFocused: false, isVisible: true });
    expect(frames.size).toBe(0);
    flushFrame(48);
    expect(ticks).toEqual([16, 32]);

    // A poke while unfocused must not draw either.
    loop.poke();
    flushFrame(64);
    expect(ticks).toEqual([16, 32]);
    expect(frames.size).toBe(0);

    bridge.send({ isFocused: true, isVisible: true });
    expect(frames.size).toBe(1);
    flushFrame(80);
    expect(ticks).toEqual([16, 32, 80]);

    // Hidden (minimized / tray) also counts as inactive.
    bridge.send({ isFocused: true, isVisible: false });
    expect(frames.size).toBe(0);
    flushFrame(96);
    expect(ticks).toEqual([16, 32, 80]);

    loop.dispose();
  });

  it("cancels the poll timer while unfocused and resumes on focus", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const bridge = stubBridge({ isFocused: true, isVisible: true });
    const { FrameLoop } = await import("./frameLoop");
    const ticks: number[] = [];
    const loop = new FrameLoop((now) => {
      ticks.push(now);
      return "poll";
    });

    loop.poke();
    // Let the initial native window state hydrate before driving focus.
    await Promise.resolve();
    await Promise.resolve();
    flushFrame(16);
    expect(ticks).toEqual([16]);

    bridge.send({ isFocused: false, isVisible: true });
    await vi.advanceTimersByTimeAsync(200);
    expect(ticks).toEqual([16]);
    expect(frames.size).toBe(0);

    bridge.send({ isFocused: true, isVisible: true });
    expect(frames.size).toBe(1);
    flushFrame(1000);
    expect(ticks).toEqual([16, 1000]);

    loop.dispose();
  });
});
