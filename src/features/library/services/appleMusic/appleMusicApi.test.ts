import { describe, expect, it } from "vitest";
import { mapAppleMusicLibraryPlaylist } from "./appleMusicApi";

describe("mapAppleMusicLibraryPlaylist", () => {
  it("maps a library playlist and sizes its artwork", () => {
    expect(
      mapAppleMusicLibraryPlaylist({
        id: "p.abc123",
        type: "library-playlists",
        attributes: {
          name: "Piano Chill",
          artwork: {
            url: "https://is3-ssl.mzstatic.com/image/thumb/piano/{w}x{h}SC.DN01.jpeg",
          },
          trackCount: 12,
        },
      }),
    ).toEqual({
      id: "p.abc123",
      title: "Piano Chill",
      subtitle: "Apple Music",
      imageUrl:
        "https://is3-ssl.mzstatic.com/image/thumb/piano/400x400SC.DN01.jpeg",
      trackCount: 12,
    });
  });

  it("skips entries without an id or a name", () => {
    expect(
      mapAppleMusicLibraryPlaylist({ attributes: { name: "No id" } }),
    ).toBe(undefined);
    expect(
      mapAppleMusicLibraryPlaylist({ id: "p.abc123", attributes: {} }),
    ).toBe(undefined);
  });
});
