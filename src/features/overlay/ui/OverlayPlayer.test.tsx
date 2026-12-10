import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.mock("@/features/covers/ui/CoverImage", () => ({ default: () => null }));

import { OverlayPlayer } from "./OverlayPlayer";

const playingState = {
  status: "playing",
  track: { id: "a", title: "Song", artist: "Artist", durationMs: 200_000 },
  positionMs: 30_000,
  durationMs: 200_000,
  volume: 1,
  isLiked: false,
};

describe("OverlayPlayer animation loop", () => {
  let container: HTMLDivElement;
  let root: Root;
  let rafCalls: number;
  let visibility: ((visible: boolean) => void) | null;
  let pushState: ((state: unknown) => void) | null;
  let initialState: Record<string, unknown>;
  let startResizeCalls: number;

  async function mount() {
    window.gearmusicElectron = {
      platform: "win32",
      getOverlayInitialState: () => Promise.resolve(initialState),
      onOverlayState: (cb: (state: unknown) => void) => {
        pushState = cb;
        return () => {};
      },
      onOverlayVisibility: (cb: (visible: boolean) => void) => {
        visibility = cb;
        return () => {};
      },
      overlayReady: () => {},
      sendOverlayAction: () => {},
      startOverlayResize: () => {
        startResizeCalls += 1;
      },
    } as never;
    await act(async () => {
      root.render(<OverlayPlayer />);
    });
    await act(async () => {
      await Promise.resolve();
    });
  }

  async function advance(ms: number) {
    await act(async () => {
      vi.advanceTimersByTime(ms);
    });
  }

  function progressPercent() {
    const bar = Array.from(
      container.querySelectorAll<HTMLElement>("[style]"),
    ).find((el) => el.style.width.endsWith("%"));
    return bar ? parseFloat(bar.style.width) : NaN;
  }

  function coverWidth() {
    const cover = container.querySelector<HTMLElement>("[data-overlay-cover]");
    return cover ? parseFloat(cover.style.width) : NaN;
  }

  function progressWrapper() {
    const fill = Array.from(
      container.querySelectorAll<HTMLElement>("[style]"),
    ).find((el) => el.style.width.endsWith("%"));
    return fill?.parentElement ?? null;
  }

  function cardRadius() {
    const card = container.querySelector<HTMLElement>(".group.relative.flex");
    return card ? parseFloat(getComputedStyle(card).borderRadius) : NaN;
  }

  function setViewport(width: number, height: number) {
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      value: width,
    });
    Object.defineProperty(window, "innerHeight", {
      configurable: true,
      value: height,
    });
  }

  beforeEach(() => {
    vi.useFakeTimers();
    // Drive rAF timestamps from the fake clock so the frame throttle is
    // deterministic instead of depending on real elapsed time.
    vi.spyOn(performance, "now").mockImplementation(() => Date.now());
    rafCalls = 0;
    visibility = null;
    pushState = null;
    initialState = { ...playingState };
    startResizeCalls = 0;
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      rafCalls += 1;
      return setTimeout(
        () => cb(performance.now()),
        1000 / 60,
      ) as unknown as number;
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete window.gearmusicElectron;
    setViewport(1024, 768);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("does not animate while the overlay window is hidden", async () => {
    await mount();
    await advance(2_000);
    rafCalls = 0;
    await advance(10_000);
    const hidden = rafCalls;

    await act(async () => visibility?.(true));
    await act(async () => {
      await Promise.resolve();
    });
    rafCalls = 0;
    await advance(1_000);
    const shown = rafCalls;

    await act(async () => visibility?.(false));
    await advance(2_000);
    rafCalls = 0;
    await advance(10_000);
    const hiddenAgain = rafCalls;
    process.stdout.write(
      `[perf] overlay rAF calls: 10s hidden ${hidden}, 1s shown ${shown}, 10s hidden again ${hiddenAgain}\n`,
    );

    expect(hidden).toBe(0);
    expect(shown).toBeGreaterThan(10);
    expect(hiddenAgain).toBe(0);
    expect(pushState).not.toBeNull();
  });

  it("starts from the position extrapolated since the state was sampled", async () => {
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    initialState = {
      ...playingState,
      positionMs: 30_000,
      positionAt: Date.now() - 20_000,
    };
    await mount();
    await act(async () => visibility?.(true));
    await act(async () => {
      await Promise.resolve();
    });
    await advance(100);
    expect(progressPercent()).toBeGreaterThan(24.9);
    expect(progressPercent()).toBeLessThan(25.5);
  });

  it("starts a native resize from the visible bottom-right corner", async () => {
    setViewport(284, 56);
    await mount();

    const handle = container.querySelector<HTMLElement>(
      '[data-overlay-resize-handle="se"]',
    );
    expect(handle).not.toBeNull();
    expect(handle?.style.cursor).toBe("nwse-resize");

    await act(async () => {
      handle?.dispatchEvent(
        new MouseEvent("mousedown", {
          bubbles: true,
          cancelable: true,
          button: 0,
        }),
      );
    });

    expect(startResizeCalls).toBe(1);
  });

  it("grows the artwork and reflows when the overlay is resized", async () => {
    setViewport(320, 56);
    await mount();
    const compact = coverWidth();
    expect(compact).toBeGreaterThan(30);
    expect(compact).toBeLessThan(45);
    expect(cardRadius()).toBe(12);

    await act(async () => {
      setViewport(360, 360);
      window.dispatchEvent(new Event("resize"));
    });

    const expanded = coverWidth();
    expect(expanded).toBeGreaterThan(compact * 3);
    expect(cardRadius()).toBeGreaterThanOrEqual(14);
    expect(cardRadius()).toBeLessThanOrEqual(20);
    expect(container.textContent).toContain("Song");
  });

  it("washes the compact bar and keeps the thin line when expanded", async () => {
    setViewport(320, 56);
    await mount();

    const compact = progressWrapper();
    expect(compact?.className).toContain("inset-0");
    expect(compact?.style.height).toBe("");
    expect(compact?.firstElementChild?.className).toContain("h-full");

    await act(async () => {
      setViewport(360, 360);
      window.dispatchEvent(new Event("resize"));
    });

    const expanded = progressWrapper();
    expect(expanded?.className).not.toContain("inset-0");
    expect(expanded?.style.height).toBe("3px");
  });

  it("repaints the progress bar at 30 Hz while shown", async () => {
    await mount();
    await act(async () => visibility?.(true));
    await advance(100);

    const fill = progressWrapper()?.firstElementChild;
    expect(fill).not.toBeNull();

    let repaints = 0;
    const observer = new MutationObserver((records) => {
      // jsdom batches mutations per microtask checkpoint; each style write is
      // still one record, so sum the records rather than the callbacks.
      repaints += records.length;
    });
    observer.observe(fill as Element, {
      attributes: true,
      attributeFilter: ["style"],
    });

    for (let tick = 0; tick < 60; tick += 1) {
      await advance(1000 / 60);
    }
    observer.disconnect();

    // With 60 Hz ticks, the 30 Hz cap commits roughly every third tick (~20)
    // instead of every tick (~60).
    expect(repaints).toBeGreaterThan(15);
    expect(repaints).toBeLessThan(35);
  });

  it("defers cover palette extraction until the overlay is shown", async () => {
    const created: Array<{ src: string }> = [];
    const NativeImage = window.Image;
    class RecordingImage {
      crossOrigin: string | null = null;
      decoding = "";
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      src = "";
      constructor() {
        created.push(this);
      }
    }
    window.Image = RecordingImage as unknown as typeof Image;

    initialState = {
      ...playingState,
      track: {
        ...playingState.track,
        coverUrl: "https://i.ytimg.com/vi/abc/sddefault.jpg",
      },
    };

    try {
      await mount();
      await advance(500);
      expect(created).toHaveLength(0);

      await act(async () => visibility?.(true));
      await advance(500);

      expect(created).toHaveLength(1);
      // Sampling uses a reduced CDN variant, never the full-resolution cover.
      expect(created[0]?.src).toContain("hqdefault.jpg");
    } finally {
      window.Image = NativeImage;
    }
  });
});
