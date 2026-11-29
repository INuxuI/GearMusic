import { describe, expect, it } from "vitest";
import {
  collectionHrefForSources,
  resolvePlaylistHrefFromSources,
  type PlaylistHrefSources,
} from "./playlistLinks";

function sources(overrides: Partial<PlaylistHrefSources> = {}): PlaylistHrefSources {
  return {
    localIds: new Set(),
    pinned: [],
    youtubeIds: new Set(),
    spotifyIds: new Set(),
    ...overrides,
  };
}

describe("playlist links", () => {
  it("keeps native playlists on the native page", () => {
    const local = sources({ localIds: new Set(["native-1"]) });
    expect(resolvePlaylistHrefFromSources("native-1", local)).toBe(
      "/library/playlist?id=native-1",
    );
    expect(collectionHrefForSources("native-1", local)).toBeNull();
  });

  it("keeps the special likes page local", () => {
    expect(resolvePlaylistHrefFromSources("likes", sources())).toBe(
      "/library/playlist?id=likes",
    );
    expect(collectionHrefForSources("likes", sources())).toBeNull();
  });

  it("routes Liked Music and YouTube playlists to the collection page", () => {
    expect(
      resolvePlaylistHrefFromSources("LM", sources({ youtubeIds: new Set(["LM"]) })),
    ).toBe("/collection?type=playlist&id=LM");
    expect(
      resolvePlaylistHrefFromSources(
        "PL123",
        sources({ youtubeIds: new Set(["PL123"]) }),
      ),
    ).toBe("/collection?type=playlist&id=PL123");
    // Account playlists are known before the cache has loaded.
    expect(resolvePlaylistHrefFromSources("LM", sources())).toBe(
      "/collection?type=playlist&id=LM",
    );
  });

  it("repairs pinned shortcuts written by older builds", () => {
    const pinned = sources({
      youtubeIds: new Set(["LM"]),
      pinned: [{ id: "LM", href: "/library/playlist?id=LM" }],
    });
    expect(resolvePlaylistHrefFromSources("LM", pinned)).toBe(
      "/collection?type=playlist&id=LM",
    );
  });

  it("keeps a correct pinned href", () => {
    const pinned = sources({
      pinned: [{ id: "LM", href: "/collection?type=playlist&id=LM" }],
    });
    expect(resolvePlaylistHrefFromSources("LM", pinned)).toBe(
      "/collection?type=playlist&id=LM",
    );
  });

  it("routes Spotify playlists with the spotify: prefix", () => {
    expect(
      resolvePlaylistHrefFromSources(
        "abc123",
        sources({ spotifyIds: new Set(["abc123"]) }),
      ),
    ).toBe("/collection?type=playlist&id=spotify%3Aabc123");
    expect(
      resolvePlaylistHrefFromSources("spotify:abc123", sources()),
    ).toBe("/collection?type=playlist&id=spotify%3Aabc123");
  });

  it("falls back to the native page for unknown ids", () => {
    expect(resolvePlaylistHrefFromSources("unknown", sources())).toBe(
      "/library/playlist?id=unknown",
    );
    expect(
      resolvePlaylistHrefFromSources("unknown", sources(), "/library"),
    ).toBe("/library");
  });

  it("encodes ids in both routes", () => {
    expect(
      resolvePlaylistHrefFromSources(
        "a b",
        sources({ youtubeIds: new Set(["a b"]) }),
      ),
    ).toBe("/collection?type=playlist&id=a%20b");
    expect(
      resolvePlaylistHrefFromSources("a b", sources({ localIds: new Set(["a b"]) })),
    ).toBe("/library/playlist?id=a%20b");
  });
});
