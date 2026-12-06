import { describe, expect, it } from "vitest";
import { canReorderRow, resolveBeforeItemId } from "./reorderPolicy";

const base = {
  isLikesMode: false,
  isFiltering: false,
  hasPlaylistItemId: true,
  hasPlaylist: true,
} as const;

describe("canReorderRow", () => {
  it("allows dragging in the default order", () => {
    expect(canReorderRow({ ...base, sortOption: "default" })).toBe(true);
  });

  it("keeps manual mode draggable", () => {
    expect(canReorderRow({ ...base, sortOption: "manual" })).toBe(true);
  });

  it("blocks dragging while a computed sort is active", () => {
    for (const sortOption of [
      "title",
      "duration",
      "added",
      "youtube",
    ] as const) {
      expect(canReorderRow({ ...base, sortOption })).toBe(false);
    }
  });

  it("requires a playlist item id on regular playlists", () => {
    expect(
      canReorderRow({
        ...base,
        sortOption: "manual",
        hasPlaylistItemId: false,
      }),
    ).toBe(false);
  });

  it("only allows the manual order in Liked Music", () => {
    expect(
      canReorderRow({ ...base, isLikesMode: true, sortOption: "manual" }),
    ).toBe(true);
    expect(
      canReorderRow({ ...base, isLikesMode: true, sortOption: "default" }),
    ).toBe(false);
  });

  it("blocks reordering while filtering or without a playlist", () => {
    expect(
      canReorderRow({ ...base, sortOption: "manual", isFiltering: true }),
    ).toBe(false);
    expect(
      canReorderRow({ ...base, sortOption: "manual", hasPlaylist: false }),
    ).toBe(false);
  });
});

describe("resolveBeforeItemId", () => {
  it("anchors on the next item", () => {
    expect(
      resolveBeforeItemId(
        [
          { playlistItemId: "a" },
          { playlistItemId: "b" },
          { playlistItemId: "c" },
        ],
        0,
      ),
    ).toBe("b");
  });

  it("skips local rows without an item id", () => {
    expect(
      resolveBeforeItemId(
        [{ playlistItemId: "a" }, {}, { playlistItemId: "c" }],
        0,
      ),
    ).toBe("c");
  });

  it("returns null when the drop lands at the end", () => {
    expect(
      resolveBeforeItemId(
        [{ playlistItemId: "a" }, { playlistItemId: "b" }],
        1,
      ),
    ).toBeNull();
  });
});
