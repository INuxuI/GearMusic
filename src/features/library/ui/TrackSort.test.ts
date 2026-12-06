import { describe, expect, it } from "vitest";
import { sortOptionsFor, sortTracks } from "./TrackSort";

const track = (title: string, addedAt?: string) => ({
  title,
  durationMs: 0,
  addedAt,
});

describe("sort by date added", () => {
  it("puts the most recently added tracks first", () => {
    const tracks = [
      track("old", "2026-01-01T00:00:00Z"),
      track("newest", "2026-10-20T00:00:00Z"),
      track("middle", "2026-05-01T00:00:00Z"),
    ];
    expect(sortTracks(tracks, "added").map((t) => t.title)).toEqual([
      "newest",
      "middle",
      "old",
    ]);
  });

  it("keeps tracks without a date at the end in their original order", () => {
    const tracks = [
      track("a"),
      track("dated", "2026-03-01T00:00:00Z"),
      track("b"),
    ];
    expect(sortTracks(tracks, "added").map((t) => t.title)).toEqual([
      "dated",
      "a",
      "b",
    ]);
  });

  it("only offers the option when the list has dates", () => {
    expect(sortOptionsFor([track("album track")])).not.toContain("added");
    expect(
      sortOptionsFor([track("playlist track", "2026-03-01T00:00:00Z")]),
    ).toContain("added");
  });
});

describe("sort menu contents", () => {
  it("keeps Default first and folds YouTube order into it", () => {
    const tracks = [track("playlist track", "2026-03-01T00:00:00Z")];
    expect(sortOptionsFor(tracks)).toEqual([
      "default",
      "manual",
      "added",
      "title",
      "duration",
    ]);
    // Liked Music can fetch the live order, so it still gets the entry.
    expect(sortOptionsFor(tracks, ["youtube"])).toEqual([
      "default",
      "youtube",
      "manual",
      "added",
      "title",
      "duration",
    ]);
  });

  it("no longer offers a popularity sort", () => {
    expect(sortOptionsFor([track("a"), track("b")])).not.toContain(
      "popularity",
    );
  });
});

describe("sort direction", () => {
  it("starts from the other end when the same option is selected again", () => {
    const tracks = [
      track("b", "2026-03-01T00:00:00Z"),
      track("a", "2026-03-02T00:00:00Z"),
      track("c", "2026-03-03T00:00:00Z"),
    ];
    expect(sortTracks(tracks, "title", true).map((t) => t.title)).toEqual([
      "c",
      "b",
      "a",
    ]);
    expect(sortTracks(tracks, "added", true).map((t) => t.title)).toEqual([
      "b",
      "a",
      "c",
    ]);
  });

  it("keeps tracks without a date at the end when reversed", () => {
    const tracks = [
      track("a"),
      track("dated", "2026-03-01T00:00:00Z"),
      track("b"),
    ];
    expect(sortTracks(tracks, "added", true).map((t) => t.title)).toEqual([
      "dated",
      "a",
      "b",
    ]);
  });

  it("reverses duration", () => {
    const tracks = [
      { ...track("short"), durationMs: 1_000 },
      { ...track("long"), durationMs: 9_000 },
      { ...track("medium"), durationMs: 5_000 },
    ];
    expect(sortTracks(tracks, "duration", true).map((t) => t.title)).toEqual([
      "long",
      "medium",
      "short",
    ]);
  });

  it("leaves non-directional options untouched", () => {
    const tracks = [track("b"), track("a")];
    expect(sortTracks(tracks, "default", true).map((t) => t.title)).toEqual([
      "b",
      "a",
    ]);
    expect(sortTracks(tracks, "manual", true).map((t) => t.title)).toEqual([
      "b",
      "a",
    ]);
  });
});
