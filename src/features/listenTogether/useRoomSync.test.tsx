import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  onMessage: null as ((message: unknown) => Promise<void>) | null,
  playerEngine: {
    playTrack: vi.fn().mockResolvedValue(undefined),
    stopAndClear: vi.fn().mockResolvedValue(undefined),
    seek: vi.fn(),
    togglePlayPause: vi.fn().mockResolvedValue(undefined),
    skipNext: vi.fn(),
    skipPrevious: vi.fn(),
  },
}));

vi.mock("./roomClient", () => ({
  connectToRoom: vi.fn(
    (
      _code: string,
      _clientId: string,
      onMessage: (message: unknown) => Promise<void>,
    ) => {
      mocks.onMessage = onMessage;
    },
  ),
  publishToRoom: vi.fn(),
  disconnectFromRoom: vi.fn(),
}));

vi.mock("@/features/player/engine/playerEngine", () => ({
  playerEngine: mocks.playerEngine,
  setRoomSyncPlayback: vi.fn(),
}));

vi.mock("@/features/player/engine/playerRuntime", () => ({
  playerRuntime: null,
}));

import { usePlayerStore } from "@/features/player/store/playerStore";
import type { Track } from "@/shared/types";
import { useListenTogetherStore } from "./store";
import { useRoomSync } from "./useRoomSync";

const track: Track = {
  id: "room-track",
  title: "Room Track",
  artists: "Artist",
  coverUrl: "",
  durationMs: 1000,
  playCount: 0,
};

const stateMessage = {
  type: "state",
  from: "host-1",
  hostName: "Host",
  track,
  queue: [track],
  status: "playing",
  shuffle: false,
  repeat: "off",
  positionMs: 0,
  positionAt: 0,
  permissions: {
    skipNext: false,
    skipPrevious: false,
    playPause: false,
    addToQueue: true,
    playTrack: false,
  },
  listeners: [],
};

function RoomSyncHarness() {
  useRoomSync();
  return null;
}

describe("useRoomSync", () => {
  let mounted: { container: HTMLDivElement; root: Root } | null = null;

  beforeEach(() => {
    vi.useFakeTimers();
    mocks.onMessage = null;
    mocks.playerEngine.playTrack.mockClear();
    mocks.playerEngine.stopAndClear.mockClear();
    usePlayerStore.setState({
      status: "idle",
      currentTrack: track,
      queue: [track],
      currentIndex: 0,
      positionMs: 0,
      durationMs: track.durationMs,
      volume: 1,
      error: null,
    });
  });

  afterEach(() => {
    if (mounted) {
      act(() => {
        mounted!.root.unmount();
      });
      document.body.removeChild(mounted.container);
      mounted = null;
    }
    vi.useRealTimers();
  });

  function mount() {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
      root.render(React.createElement(RoomSyncHarness));
    });
    mounted = { container, root };
  }

  it("marks a guest disconnected and stops playback when the host disappears", async () => {
    useListenTogetherStore.setState({
      role: "guest",
      code: "LNR-AAAA-BBBB-CCCC",
      name: "Guest",
      listeners: [],
      permissions: {
        skipNext: false,
        skipPrevious: false,
        playPause: false,
        addToQueue: true,
        playTrack: false,
      },
      connected: false,
      activity: null,
    });

    mount();

    // A guest must not claim to be connected before hearing from the host.
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(useListenTogetherStore.getState().connected).toBe(false);

    await act(async () => {
      await mocks.onMessage?.(stateMessage);
    });
    expect(useListenTogetherStore.getState().connected).toBe(true);
    mocks.playerEngine.stopAndClear.mockClear();

    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(useListenTogetherStore.getState().connected).toBe(false);
    expect(mocks.playerEngine.stopAndClear).toHaveBeenCalledTimes(1);
  });

  it("refreshes a listener name when the guest introduces itself again", async () => {
    useListenTogetherStore.setState({
      role: "host",
      code: "LNR-DDDD-EEEE-FFFF",
      name: "Host",
      listeners: [{ id: "guest-1", name: "Old" }],
      connected: false,
      activity: null,
    });

    mount();

    await act(async () => {
      await mocks.onMessage?.({ type: "hello", from: "guest-1", name: "New" });
    });
    expect(useListenTogetherStore.getState().listeners).toEqual([
      { id: "guest-1", name: "New" },
    ]);
  });
});
