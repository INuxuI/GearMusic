import { describe, expect, it, vi } from "vitest";

vi.mock("@/features/library/lib/playlistLinks", () => ({
  resolvePlaylistHref: (id: string, fallback?: string) =>
    fallback ?? `/library/playlist?id=${encodeURIComponent(id)}`,
}));

vi.mock("@/features/library/hooks/useYoutubeLibraryItems", () => ({
  getCachedYoutubePlaylists: () => [
    { id: "yt1", title: "YT List", thumbnailUrl: "yt.jpg" },
  ],
}));

vi.mock("@/features/library/hooks/useSpotifyLibraryItems", () => ({
  getCachedSpotifyPlaylists: () => [
    { id: "s1", title: "SP", imageUrl: "sp.jpg" },
  ],
}));

vi.mock("@/features/library/hooks/useAppleMusicLibraryItems", () => ({
  getCachedAppleMusicPlaylists: () => [
    { id: "am1", title: "AM", imageUrl: "am.jpg" },
  ],
}));

import {
  buildLocalPlaylists,
  type LocalPlaylistsStats,
  type LocalPlaylistsPinned,
} from "./localPlaylists";

const stats: LocalPlaylistsStats = {
  "playlist:b": {
    id: "playlist:b",
    title: "Beta",
    coverUrl: "b.jpg",
    listenedMs: 3000,
    plays: 5,
    lastPlayedAt: 200,
  },
  "playlist:a": {
    id: "playlist:a",
    title: "Alpha",
    coverUrl: "a.jpg",
    listenedMs: 9000,
    plays: 9,
    lastPlayedAt: 100,
  },
  "playlist:LM": {
    id: "playlist:LM",
    title: "Liked Music",
    coverUrl: "lm.jpg",
    listenedMs: 50000,
    plays: 386,
    lastPlayedAt: 300,
  },
  "context:direct": {
    id: "context:direct",
    title: "__unknown__",
    coverUrl: "",
    listenedMs: 1,
    plays: 1,
  },
};

const pinned: LocalPlaylistsPinned = [
  {
    id: "p1",
    title: "Pinned",
    coverUrl: "p.jpg",
    coverUrls: ["p.jpg", "p2.jpg"],
    href: "/custom/pinned",
    pinnedAt: 1,
  },
  {
    id: "b",
    title: "Beta",
    coverUrl: "b.jpg",
    coverUrls: [],
    href: "/dupe",
    pinnedAt: 2,
  },
];

describe("buildLocalPlaylists", () => {
  it("merges stats playlists (most recent first), pinned shortcuts and cached providers", () => {
    const result = buildLocalPlaylists(stats, pinned);
    expect(result.map((item) => item.id)).toEqual([
      "LM",
      "b",
      "a",
      "p1",
      "yt1",
      "s1",
      "apple-music:am1",
    ]);
    expect(result[0]).toMatchObject({
      title: "Liked Music",
      plays: 386,
      isLiked: true,
      href: "/library/playlist?id=LM",
    });
    expect(result[1]).toMatchObject({
      title: "Beta",
      plays: 5,
      coverUrl: "b.jpg",
    });
    expect(result[3]).toMatchObject({
      title: "Pinned",
      pinned: true,
      coverUrl: "p.jpg",
      coverUrls: ["p.jpg", "p2.jpg"],
      href: "/custom/pinned",
    });
    expect(result[3].plays).toBeUndefined();
    expect(result[4]).toMatchObject({
      id: "yt1",
      coverUrl: "yt.jpg",
      href: "/collection?type=playlist&id=yt1",
    });
    expect(result[5]).toMatchObject({
      id: "s1",
      coverUrl: "sp.jpg",
      href: "/collection?type=playlist&id=spotify%3As1",
    });
    expect(result[6]).toMatchObject({
      id: "apple-music:am1",
      coverUrl: "am.jpg",
      href: "/collection?type=playlist&id=apple-music%3Aam1",
    });
  });

  it("filters hidden playlists", () => {
    const result = buildLocalPlaylists(stats, pinned, ["p1", "LM"]);
    expect(result.map((item) => item.id)).toEqual([
      "b",
      "a",
      "yt1",
      "s1",
      "apple-music:am1",
    ]);
  });

  it("handles missing playlists and unknown titles", () => {
    const result = buildLocalPlaylists(
      {
        "playlist:x": {
          id: "playlist:x",
          title: "__unknown__",
          coverUrl: "",
          listenedMs: 1000,
          plays: 1,
        },
      },
      [],
      ["yt1", "s1", "apple-music:am1"],
    );
    expect(result).toHaveLength(1);
    expect(result[0].title).toBe("Playlist");
    expect(result[0].isLiked).toBe(false);
    expect(result[0].coverUrls).toEqual([]);
  });
});
