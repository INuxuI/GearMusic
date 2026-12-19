// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import {
  toPinnedPlaylist,
  usePinnedPlaylistsStore,
} from "./pinnedPlaylistsStore";

const playlist = (id: string) =>
  toPinnedPlaylist({
    id,
    title: id,
    coverUrl: "",
    coverUrls: [],
    href: `/library/playlist?id=${id}`,
  });

describe("usePinnedPlaylistsStore", () => {
  beforeEach(() => {
    localStorage.clear();
    usePinnedPlaylistsStore.setState({ items: [] });
  });

  it("pins a playlist without touching the other pinned ones", () => {
    usePinnedPlaylistsStore.getState().pin(playlist("p1"));
    usePinnedPlaylistsStore.getState().pin(playlist("p2"));

    expect(
      usePinnedPlaylistsStore.getState().items.map((item) => item.id),
    ).toEqual(["p1", "p2"]);
  });

  it("does not duplicate an already pinned playlist", () => {
    usePinnedPlaylistsStore.getState().pin(playlist("p1"));
    usePinnedPlaylistsStore.getState().pin(playlist("p1"));

    expect(
      usePinnedPlaylistsStore.getState().items.map((item) => item.id),
    ).toEqual(["p1"]);
  });

  it("unpins only the requested playlist", () => {
    usePinnedPlaylistsStore.getState().pin(playlist("p1"));
    usePinnedPlaylistsStore.getState().pin(playlist("p2"));
    usePinnedPlaylistsStore.getState().unpin("p1");

    expect(
      usePinnedPlaylistsStore.getState().items.map((item) => item.id),
    ).toEqual(["p2"]);
  });

  it("toggles a single playlist on and off", () => {
    usePinnedPlaylistsStore.getState().togglePin(playlist("p1"));
    expect(
      usePinnedPlaylistsStore.getState().items.map((item) => item.id),
    ).toEqual(["p1"]);

    usePinnedPlaylistsStore.getState().togglePin(playlist("p1"));
    expect(usePinnedPlaylistsStore.getState().items).toEqual([]);
  });
});
