// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { playerEngine, usePlayerStore } from "./playerEngine";
import { useListeningStatsStore } from "@/features/stats/store/listeningStatsStore";
import type { Track } from "@/shared/types";

const track = (id: string, title: string): Track => ({
  id,
  title,
  artists: `Artist ${id}`,
  durationMs: 180_000,
  coverUrl: `${id}.jpg`,
  playCount: 0,
});

describe("recently listened order while playing", () => {
  beforeEach(async () => {
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    localStorage.clear();
    await playerEngine.stopAndClear();
    usePlayerStore.setState({
      status: "idle",
      queue: [],
      currentIndex: -1,
      currentTrack: null,
      positionMs: 0,
      durationMs: 0,
      repeat: "off",
      shuffle: false,
      autoplaySimilar: false,
      playbackContext: null,
      error: null,
    });
    useListeningStatsStore.setState({
      accountId: null,
      enabled: true,
      totalMs: 0,
      totalPlays: 0,
      playlists: {},
      tracks: {},
      trackDaily: {},
      daily: {},
      pinned: [],
      firstListenedAt: null,
      lastListenedAt: null,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("keeps the clicked track first after the previous track is flushed", async () => {
    let now = 1_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);

    const balafres = track("balafres", "BALAFRES");
    const dada = track("dada", "DADA!");
    useListeningStatsStore.setState({
      tracks: {
        balafres: {
          id: "balafres",
          title: "BALAFRES",
          artist: "Artist balafres",
          coverUrl: "balafres.jpg",
          listenedMs: 9000,
          plays: 3,
          lastPlayedAt: 500,
        },
        dada: {
          id: "dada",
          title: "DADA!",
          artist: "Artist dada",
          coverUrl: "dada.jpg",
          listenedMs: 4000,
          plays: 1,
          lastPlayedAt: 900,
        },
      },
    });

    await playerEngine.playTrack(balafres, [balafres, dada], "Home");
    usePlayerStore.setState({ status: "playing" });
    now += 2000;
    usePlayerStore.setState({ positionMs: 2000 });
    now += 1000;

    await playerEngine.playTrack(dada, [dada, balafres], "Home");

    const stats = useListeningStatsStore.getState().tracks;
    const order = Object.values(stats)
      .sort((a, b) => (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0))
      .map((stat) => stat.id);
    expect(stats.balafres.lastPlayedAt).toBeGreaterThan(1_000_000);
    expect(order[0]).toBe("dada");
    expect(stats.dada.lastPlayedAt!).toBeGreaterThan(
      stats.balafres.lastPlayedAt!,
    );
  });
});
