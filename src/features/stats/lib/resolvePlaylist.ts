import { getCachedPlaylists } from "@/features/library/hooks/usePlaylists";
import { getCachedYoutubePlaylists } from "@/features/library/hooks/useYoutubeLibraryItems";
import { usePinnedPlaylistsStore } from "@/features/library/store/pinnedPlaylistsStore";

export interface PlaylistDisplay {
  title: string;
  coverUrl: string;
}

/** The stats key is `playlist:<id>`; recover the raw id for lookups. */
export function rawPlaylistId(key: string): string | null {
  return key.startsWith("playlist:") ? key.slice("playlist:".length) : null;
}

/**
 * Resolve a playlist name/cover from every local source. Playlist ids from
 * YouTube or collection pages are not present in the native playlist cache,
 * so pinned snapshots and the YouTube library cache are checked as well.
 */
export function resolvePlaylistDisplay(id: string): PlaylistDisplay | null {
  if (!id) return null;

  const native = getCachedPlaylists().find((playlist) => playlist.id === id);
  if (native) {
    return {
      title: native.title,
      coverUrl: native.coverUrls[0] ?? native.coverUrl ?? "",
    };
  }

  const pinned = usePinnedPlaylistsStore
    .getState()
    .items.find((item) => item.id === id);
  if (pinned) {
    return {
      title: pinned.title,
      coverUrl: pinned.coverUrls[0] ?? pinned.coverUrl ?? "",
    };
  }

  const youtube = getCachedYoutubePlaylists().find(
    (playlist) => playlist.id === id,
  );
  if (youtube) {
    return { title: youtube.title, coverUrl: youtube.thumbnailUrl ?? "" };
  }

  return null;
}
