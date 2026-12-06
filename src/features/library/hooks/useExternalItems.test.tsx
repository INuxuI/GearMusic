// @vitest-environment jsdom
import React, { act } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { useExternalItems } from "./useExternalItems";
import { api } from "@/shared/api";
import { useLocalFavoritesStore } from "../store/localFavoritesStore";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const session = vi.hoisted(() => ({ owner: "owner-1" }));

vi.mock("@/shared/api", () => ({
  api: { listSavedCollections: vi.fn() },
  mediaUrl: (url: string) => url,
  toMaxQualityAvatarUrl: (url: string) => url,
  getAuthSession: () => null,
}));

vi.mock("@/features/home/hooks/sessionAwareLoad", () => ({
  useSessionOwner: () => session.owner,
}));

const artistsResponse = {
  items: [
    {
      savedAt: "2026-10-20T10:00:00.000Z",
      artist: { id: "a1", name: "SZA", cover: { url: "sza.jpg" } },
    },
  ],
};

let latest: ReturnType<typeof useExternalItems> | null = null;

function Probe() {
  latest = useExternalItems("artist");
  return null;
}

describe("useExternalItems", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    useLocalFavoritesStore.setState({ items: [] });
    vi.mocked(api.listSavedCollections).mockResolvedValue(
      artistsResponse as any,
    );
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    latest = null;
  });

  it("reports loading until saved artists arrive, then serves them instantly on the next open", async () => {
    await act(async () => {
      root.render(<Probe />);
    });
    expect(latest?.isLoading).toBe(false);
    expect(latest?.data.map((item) => item.title)).toEqual(["SZA"]);

    act(() => root.unmount());
    root = createRoot(container);
    vi.mocked(api.listSavedCollections).mockReturnValue(
      new Promise(() => undefined),
    );

    act(() => {
      root.render(<Probe />);
    });
    expect(latest?.isLoading).toBe(false);
    expect(latest?.data.map((item) => item.title)).toEqual(["SZA"]);
  });

  it("merges device favorites with the server list and skips duplicates", async () => {
    session.owner = "owner-merged";
    useLocalFavoritesStore.getState().save({
      id: "a1",
      type: "artist",
      title: "SZA (local)",
      coverUrl: "sza-local.jpg",
    });
    useLocalFavoritesStore.getState().save({
      id: "a2",
      type: "artist",
      title: "Tom D.",
      coverUrl: "tom.jpg",
    });

    await act(async () => {
      root.render(<Probe />);
    });

    // newest device favorite first, then the rest of the local list
    expect(latest?.data.map((item) => item.title)).toEqual([
      "Tom D.",
      "SZA (local)",
    ]);
    expect(latest?.data.filter((item) => item.id === "a1")).toHaveLength(1);
  });

  it("keeps device favorites visible when the server list fails", async () => {
    session.owner = "owner-offline";
    vi.mocked(api.listSavedCollections).mockRejectedValue(new Error("404"));
    useLocalFavoritesStore.getState().save({
      id: "a3",
      type: "artist",
      title: "Offline Artist",
      coverUrl: "offline.jpg",
    });

    await act(async () => {
      root.render(<Probe />);
    });

    expect(latest?.isLoading).toBe(false);
    expect(latest?.data.map((item) => item.title)).toEqual(["Offline Artist"]);
  });

  it("updates the list as soon as a favorite is saved on the mounted hook", async () => {
    session.owner = "owner-live";

    await act(async () => {
      root.render(<Probe />);
    });

    await act(async () => {
      useLocalFavoritesStore.getState().save({
        id: "a4",
        type: "artist",
        title: "Live Artist",
        coverUrl: "live.jpg",
      });
    });

    expect(latest?.data.map((item) => item.title)).toContain("Live Artist");

    await act(async () => {
      useLocalFavoritesStore.getState().remove("artist", "a4");
    });

    expect(latest?.data.map((item) => item.title)).not.toContain("Live Artist");
  });
});
