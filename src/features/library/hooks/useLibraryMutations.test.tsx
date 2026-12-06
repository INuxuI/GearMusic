// @vitest-environment jsdom
import React, { act } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import {
  useSaveExternalItem,
  useRemoveExternalItem,
} from "./useLibraryMutations";
import { useLocalFavoritesStore } from "../store/localFavoritesStore";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@/shared/api", () => ({
  api: {
    saveCollection: vi.fn(),
    removeCollection: vi.fn(),
    deletePlaylist: vi.fn(),
  },
  toClientTrack: (track: unknown) => track,
}));

vi.mock("@/shared/storage", () => ({
  gearmusicDb: { getTrack: vi.fn() },
}));

vi.mock("./usePlaylists", () => ({
  notifyLibraryChanged: vi.fn(),
  evictPlaylistFromCache: vi.fn(),
}));

vi.mock("./useLikedTracks", () => ({
  setTrackLiked: vi.fn(),
  toggleTrackLike: vi.fn(),
}));

import { api } from "@/shared/api";

type SaveApi = ReturnType<typeof useSaveExternalItem>;
type RemoveApi = ReturnType<typeof useRemoveExternalItem>;

let saveApi: SaveApi | null = null;
let removeApi: RemoveApi | null = null;

function Probe() {
  saveApi = useSaveExternalItem();
  removeApi = useRemoveExternalItem();
  return null;
}

const artistSnapshot = {
  id: "UCrH",
  name: "Tom D.",
  title: "Tom D.",
  cover: { url: "https://img/tom.jpg" },
};

describe("library collection mutations", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    useLocalFavoritesStore.setState({ items: [] });
    vi.mocked(api.saveCollection).mockResolvedValue(undefined);
    vi.mocked(api.removeCollection).mockResolvedValue(undefined);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    saveApi = null;
    removeApi = null;
    vi.clearAllMocks();
  });

  it("saves the artist on this device even when the server rejects the request", async () => {
    vi.mocked(api.saveCollection).mockRejectedValue(new Error("401"));

    await act(async () => {
      root.render(<Probe />);
    });

    await act(async () => {
      await saveApi!.mutateAsync({
        type: "artist",
        id: "UCrH",
        snapshot: artistSnapshot,
      });
    });

    expect(useLocalFavoritesStore.getState().isSaved("artist", "UCrH")).toBe(
      true,
    );
    expect(useLocalFavoritesStore.getState().items[0]).toMatchObject({
      id: "UCrH",
      type: "artist",
      title: "Tom D.",
      coverUrl: "https://img/tom.jpg",
    });
  });

  it("removes a saved artist from the device list", async () => {
    useLocalFavoritesStore.getState().save({
      id: "UCrH",
      type: "artist",
      title: "Tom D.",
    });

    await act(async () => {
      root.render(<Probe />);
    });

    await act(async () => {
      await removeApi!.mutateAsync({ type: "artist", id: "UCrH" });
    });

    expect(useLocalFavoritesStore.getState().isSaved("artist", "UCrH")).toBe(
      false,
    );
  });
});
