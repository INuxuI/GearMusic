import { describe, expect, it } from "vitest";
import {
  formatListeningTime,
  mostPlayedPlaylist,
  sortByListened,
  topTracks,
  topTracksForPeriod,
  lastNDays,
} from "./aggregate";
import type {
  PlaylistListeningStat,
  TrackListeningStat,
} from "../store/listeningStatsStore";

function playlist(id: string, listenedMs: number): PlaylistListeningStat {
  return {
    id,
    title: id,
    coverUrl: "",
    listenedMs,
    plays: 1,
  };
}

function track(id: string, listenedMs: number): TrackListeningStat {
  return {
    id,
    title: id,
    artist: "Artist",
    coverUrl: "",
    listenedMs,
    plays: 1,
  };
}

describe("listening stats aggregation", () => {
  it("formats seconds, minutes and hours", () => {
    expect(formatListeningTime(0)).toBe("0 s");
    expect(formatListeningTime(30_000)).toBe("30 s");
    expect(formatListeningTime(15 * 60_000)).toBe("15 min");
    expect(formatListeningTime(2 * 3_600_000 + 5 * 60_000)).toBe("2 h 5 min");
    expect(formatListeningTime(3 * 3_600_000)).toBe("3 h");
  });

  it("sorts playlists and tracks by listened time", () => {
    const playlists = {
      a: playlist("a", 1000),
      b: playlist("b", 5000),
      c: playlist("c", 3000),
    };
    expect(sortByListened(playlists, 2).map((item) => item.id)).toEqual([
      "b",
      "c",
    ]);
    expect(mostPlayedPlaylist(playlists)?.id).toBe("b");

    const tracks = { x: track("x", 1000), y: track("y", 9000) };
    expect(topTracks(tracks).map((item) => item.id)).toEqual(["y", "x"]);
  });

  it("returns the last seven day keys with zero-filled gaps", () => {
    const days = lastNDays({}, 7);
    expect(days).toHaveLength(7);
    expect(days.every((day) => day.ms === 0)).toBe(true);
    const start = new Date();
    start.setDate(start.getDate() - 6);
    const expected = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}-${String(start.getDate()).padStart(2, "0")}`;
    expect(days[0].key).toBe(expected);
  });

  it("anchors lastNDays to the provided day", () => {
    const now = new Date(2026, 11, 18, 15, 30);
    const days = lastNDays({ "2026-12-18": 6000 }, 7, now);
    expect(days.map((day) => day.key)).toEqual([
      "2026-12-12",
      "2026-12-13",
      "2026-12-14",
      "2026-12-15",
      "2026-12-16",
      "2026-12-17",
      "2026-12-18",
    ]);
    expect(days[6].ms).toBe(6000);
  });

  describe("topTracksForPeriod", () => {
    const now = new Date(2026, 11, 18, 15, 30);
    const tracks = {
      a: { ...track("a", 9000), plays: 9 },
      b: { ...track("b", 5000), plays: 5 },
      c: { ...track("c", 2000), plays: 2 },
      d: { ...track("d", 1000), plays: 1 },
    };
    const trackDaily = {
      a: { "2026-12-18": 1, "2026-12-10": 4, "2026-10-01": 4 },
      b: { "2026-12-17": 3, "2026-12-11": 2 },
      c: { "2026-12-18": 2 },
      d: { "2026-10-05": 1 },
    };

    it("sums plays inside the 7 day window and sorts by window plays", () => {
      const result = topTracksForPeriod(tracks, trackDaily, "7d", 4, now);
      expect(result.map((item) => item.id)).toEqual(["b", "c", "a"]);
      expect(result.map((item) => item.plays)).toEqual([3, 2, 1]);
      expect(result[0].listenedMs).toBe(5000);
    });

    it("uses the 30 day window and honours the limit", () => {
      const result = topTracksForPeriod(tracks, trackDaily, "30d", 2, now);
      expect(result.map((item) => item.id)).toEqual(["a", "b"]);
      expect(result.map((item) => item.plays)).toEqual([5, 5]);
    });

    it("breaks ties on window plays by total listened time", () => {
      const result = topTracksForPeriod(tracks, trackDaily, "30d", 4, now);
      expect(result.map((item) => item.id)).toEqual(["a", "b", "c"]);
    });

    it("returns all-time ranking for the all period", () => {
      const result = topTracksForPeriod(tracks, trackDaily, "all", 2, now);
      expect(result.map((item) => item.id)).toEqual(["a", "b"]);
      expect(result.map((item) => item.plays)).toEqual([9, 5]);
    });

    it("returns an empty list when the window has no plays", () => {
      const oldDaily = { a: { "2026-01-01": 3 } };
      expect(topTracksForPeriod(tracks, oldDaily, "7d", 4, now)).toEqual([]);
    });

    it("falls back to all-time ranking when no daily history exists (legacy)", () => {
      const result = topTracksForPeriod(tracks, {}, "7d", 2, now);
      expect(result.map((item) => item.id)).toEqual(["a", "b"]);
      expect(result.map((item) => item.plays)).toEqual([9, 5]);
      const emptyMaps = { a: {}, b: {} };
      expect(
        topTracksForPeriod(tracks, emptyMaps, "7d", 2, now).map(
          (item) => item.id,
        ),
      ).toEqual(["a", "b"]);
    });

    it("ignores daily entries unknown to the track stats", () => {
      const result = topTracksForPeriod(
        tracks,
        { ghost: { "2026-12-18": 99 }, c: { "2026-12-18": 2 } },
        "7d",
        4,
        now,
      );
      expect(result.map((item) => item.id)).toEqual(["c"]);
    });
  });
});
