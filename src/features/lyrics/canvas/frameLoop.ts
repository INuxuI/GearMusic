import {
  isWindowFocused,
  onWindowFocusChange,
} from "@/shared/hooks/useWindowFocus";

export type FrameDemand = "animate" | "poll" | "idle";
export type FrameTick = (now: number, elapsedMs: number) => FrameDemand;

const POLL_MS = 50;

export class FrameLoop {
  private rafId: number | null = null;
  private pollId: number | null = null;
  private lastFrame = 0;
  private readonly stopWatchingFocus: () => void;

  constructor(private readonly tick: FrameTick) {
    this.stopWatchingFocus = onWindowFocusChange((focused) => {
      if (focused) this.poke();
      else this.cancel();
    });
  }

  private cancel() {
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    if (this.pollId !== null) window.clearTimeout(this.pollId);
    this.rafId = null;
    this.pollId = null;
  }

  poke() {
    if (this.pollId !== null) {
      window.clearTimeout(this.pollId);
      this.pollId = null;
    }
    if (this.rafId !== null) return;
    this.rafId = requestAnimationFrame(this.onFrame);
  }

  dispose() {
    this.cancel();
    this.stopWatchingFocus();
  }

  private readonly onFrame = (now: number) => {
    this.rafId = null;
    // Focus is rechecked here because poke() callers can run while inactive.
    if (!isWindowFocused()) return;
    const elapsed =
      this.lastFrame === 0 ? 16 : Math.min(100, now - this.lastFrame);
    this.lastFrame = now;
    const demand = this.tick(now, elapsed);
    if (demand === "animate") {
      this.rafId = requestAnimationFrame(this.onFrame);
    } else if (demand === "poll") {
      this.pollId = window.setTimeout(() => {
        this.pollId = null;
        this.poke();
      }, POLL_MS);
    }
  };
}
