import { beforeEach, describe, expect, it } from "vitest";
import {
  useListeningStatsStore,
  type ListeningEvent,
  type TrackListeningStat,
} from "./listeningStatsStore";

function localDayKey(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function event(overrides: Partial<ListeningEvent> = {}): ListeningEvent {
  return {
    trackId: "t1",
    title: "Track 1",
    artist: "Artist",
    coverUrl: "cover.jpg",
    listenedMs: 5000,
    ...overrides,
  };
}

function trackStat(
  overrides: Partial<TrackListeningStat> = {},
): TrackListeningStat {
  return {
    id: "t1",
    title: "Track 1",
    artist: "Artist",
    coverUrl: "cover.jpg",
    listenedMs: 5000,
    plays: 1,
    ...overrides,
  };
}

describe("listeningStatsStore trackDaily", () => {
  beforeEach(() => {
    localStorage.clear();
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

  it("records the track's play count per local day and keeps durationMs", () => {
    const store = useListeningStatsStore.getState();
    store.record("acc", event({ durationMs: 180_000 }));
    store.record("acc", event({ listenedMs: 4000 }));

    const state = useListeningStatsStore.getState();
    const today = localDayKey();
    expect(state.trackDaily).toEqual({ t1: { [today]: 2 } });
    expect(state.tracks.t1.plays).toBe(2);
    expect(state.tracks.t1.durationMs).toBe(180_000);
    expect(state.totalPlays).toBe(2);
  });

  it("prefers the latest known durationMs when an event omits it", () => {
    const store = useListeningStatsStore.getState();
    store.record("acc", event({ durationMs: 200_000 }));
    store.record("acc", event({ durationMs: 210_000 }));
    store.record("acc", event());
    const stat = useListeningStatsStore.getState().tracks.t1;
    expect(stat.durationMs).toBe(210_000);
  });

  it("resets trackDaily when switching accounts", () => {
    const store = useListeningStatsStore.getState();
    store.record("acc1", event({ trackId: "a" }));
    store.record("acc2", event({ trackId: "b" }));
    // The event that reveals a new account clears old stats first.
    expect(useListeningStatsStore.getState().trackDaily).toEqual({});
    expect(useListeningStatsStore.getState().tracks).toEqual({});
    useListeningStatsStore.getState().record("acc2", event({ trackId: "b" }));
    const today = localDayKey();
    expect(useListeningStatsStore.getState().trackDaily).toEqual({
      b: { [today]: 1 },
    });
  });

  it("clears trackDaily with clear()", () => {
    const store = useListeningStatsStore.getState();
    store.record("acc", event());
    store.clear();
    expect(useListeningStatsStore.getState().trackDaily).toEqual({});
  });

  it("persists trackDaily and restores legacy persisted state with an empty map", () => {
    const options = useListeningStatsStore.persist.getOptions();
    const store = useListeningStatsStore.getState();
    store.record("acc", event());

    const partial = options.partialize!(useListeningStatsStore.getState()) as Record<
      string,
      unknown
    >;
    expect(partial.trackDaily).toEqual({ t1: { [localDayKey()]: 1 } });

    const merge = options.merge!;
    const merged = merge(
      { totalMs: 1000, tracks: { t1: trackStat() } } as never,
      store,
    );
    expect(merged.trackDaily).toEqual({});
    expect(merged.tracks.t1.id).toBe("t1");
  });

  it("replaces trackDaily from remote data and defaults missing remote history", () => {
    const store = useListeningStatsStore.getState();
    store.replaceRemote({
      tracks: {},
      playlists: {},
      totalMs: 0,
      totalPlays: 0,
      daily: {},
      trackDaily: { t1: { "2026-12-18": 3 } },
    });
    expect(useListeningStatsStore.getState().trackDaily).toEqual({
      t1: { "2026-12-18": 3 },
    });

    store.replaceRemote({
      tracks: {},
      playlists: {},
      totalMs: 0,
      totalPlays: 0,
      daily: {},
    });
    expect(useListeningStatsStore.getState().trackDaily).toEqual({});
  });
});

describe("listeningStatsStore touchTrack", () => {
  beforeEach(() => {
    localStorage.clear();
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

  it("moves a track ahead of every other track without changing its counters", () => {
    useListeningStatsStore.setState({
      tracks: {
        old: trackStat({ id: "old", lastPlayedAt: 5_000 }),
        clicked: trackStat({ id: "clicked", plays: 3, listenedMs: 12_000, lastPlayedAt: 100 }),
      },
    });
    const store = useListeningStatsStore.getState();
    store.touchTrack("acc", {
      id: "clicked",
      title: "Clicked",
      artist: "Artist",
      coverUrl: "cover.jpg",
    });

    const state = useListeningStatsStore.getState();
    expect(state.tracks.clicked.lastPlayedAt).toBeGreaterThan(
      state.tracks.old.lastPlayedAt!,
    );
    expect(state.tracks.clicked.lastPlayedAt).toBeGreaterThanOrEqual(5_001);
    expect(state.tracks.clicked.plays).toBe(3);
    expect(state.tracks.clicked.listenedMs).toBe(12_000);
    expect(state.totalPlays).toBe(0);
  });

  it("adds an entry for a track that has no stats yet, with zero counters", () => {
    const store = useListeningStatsStore.getState();
    store.touchTrack("acc", {
      id: "fresh",
      title: "Fresh",
      artist: "Artist",
      coverUrl: "fresh.jpg",
      durationMs: 120_000,
    });
    const stat = useListeningStatsStore.getState().tracks.fresh;
    expect(stat).toMatchObject({
      id: "fresh",
      title: "Fresh",
      artist: "Artist",
      coverUrl: "fresh.jpg",
      durationMs: 120_000,
      plays: 0,
      listenedMs: 0,
    });
    expect(stat.lastPlayedAt).toBeTypeOf("number");
  });

  it("does nothing when listening stats are disabled", () => {
    useListeningStatsStore.setState({
      enabled: false,
      tracks: { old: trackStat({ id: "old", lastPlayedAt: 5_000 }) },
    });
    useListeningStatsStore.getState().touchTrack("acc", {
      id: "clicked",
      title: "Clicked",
      artist: "Artist",
    });
    const state = useListeningStatsStore.getState();
    expect(state.tracks.clicked).toBeUndefined();
    expect(state.tracks.old.lastPlayedAt).toBe(5_000);
  });
});
