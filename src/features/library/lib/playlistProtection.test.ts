import { beforeEach, describe, expect, it } from "vitest";
import { isProtectedPlaylist } from "./playlistProtection";
import { useHiddenPlaylistsStore } from "../store/hiddenPlaylistsStore";

describe("playlist protection", () => {
  beforeEach(() => {
    useHiddenPlaylistsStore.setState({ hidden: [] });
  });

  it("protects Liked Music only", () => {
    expect(isProtectedPlaylist("LM")).toBe(true);
    expect(isProtectedPlaylist("local:abc123")).toBe(false);
    expect(isProtectedPlaylist("PL123")).toBe(false);
  });

  it("refuses to hide Liked Music", () => {
    useHiddenPlaylistsStore.getState().hide("LM");
    expect(useHiddenPlaylistsStore.getState().hidden).toEqual([]);
  });

  it("still hides regular playlists", () => {
    useHiddenPlaylistsStore.getState().hide("PL123");
    expect(useHiddenPlaylistsStore.getState().hidden).toEqual(["PL123"]);
  });
});
