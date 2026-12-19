import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getTrack: vi.fn(),
}));

vi.mock("@/shared/storage", () => ({
  gearmusicDb: { getTrack: mocks.getTrack },
}));

vi.mock("@/shared/api", () => ({
  api: { getTrack: vi.fn() },
  toClientTrack: (track: unknown) => track,
}));

vi.mock("../lib/mirrorLikeToYoutube", () => ({
  mirrorLikeToYoutube: vi.fn().mockResolvedValue({ status: "local" }),
  unmirrorLikeToYoutube: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/shared/ui", () => ({ showToast: vi.fn() }));

vi.mock("@/languages", () => ({
  createTranslatorSync: () => (key: string) => key,
  getStoredLocale: () => "en",
}));

vi.mock("./usePlaylists", () => ({ notifyLibraryChanged: vi.fn() }));

import {
  mirrorLikeToYoutube,
  unmirrorLikeToYoutube,
} from "../lib/mirrorLikeToYoutube";
import { likedTracksSnapshot, setTrackLiked, toggleTrackLike } from "./useLikedTracks";
import { useLocalLikesStore } from "../store/localLikesStore";
import type { Track } from "@/shared/types";

const track: Track = {
  id: "new-track",
  title: "New Track",
  artists: "Artist",
  durationMs: 1000,
  coverUrl: "",
  playCount: 0,
};

describe("useLikedTracks mutations", () => {
  beforeEach(() => {
    useLocalLikesStore.setState({ tracks: [] });
    mocks.getTrack.mockReset();
  });

  it("keeps the final unlike when the metadata lookup of an earlier like is still pending", async () => {
    let resolveLookup: (value: null) => void = () => {};
    mocks.getTrack.mockReturnValue(
      new Promise<null>((resolve) => {
        resolveLookup = resolve;
      }),
    );

    const like = setTrackLiked(track.id, true);
    await vi.waitFor(() => expect(mocks.getTrack).toHaveBeenCalledTimes(1));
    const unlike = setTrackLiked(track.id, false);

    resolveLookup(null);
    await Promise.all([like, unlike]);

    expect(
      useLocalLikesStore.getState().tracks.some((item) => item.id === track.id),
    ).toBe(false);
    // The superseded like must not touch the YouTube mirror: its async
    // unmirror could otherwise finish first and leave the video liked.
    expect(mirrorLikeToYoutube).not.toHaveBeenCalled();
    expect(unmirrorLikeToYoutube).toHaveBeenCalledTimes(1);
  });

  it("shows a track immediately when it is liked before it exists in the store", async () => {
    const { settled } = toggleTrackLike(track.id, track);

    expect(likedTracksSnapshot().tracks.map((item) => item.id)).toContain(
      track.id,
    );

    await settled;
    expect(likedTracksSnapshot().tracks.map((item) => item.id)).toContain(
      track.id,
    );
  });
});
