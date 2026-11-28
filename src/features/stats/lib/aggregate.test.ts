import { describe, expect, it } from "vitest";
import {
  formatListeningTime,
  mostPlayedPlaylist,
  sortByListened,
  topTracks,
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
});
