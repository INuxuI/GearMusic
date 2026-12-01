import { isAccountPlaylistId } from "@/shared/youtube/account/accountPlaylists";
import { getCachedSpotifyPlaylists } from "../hooks/useSpotifyLibraryItems";
import { getCachedYoutubePlaylists } from "../hooks/useYoutubeLibraryItems";
import { useLocalPlaylistsStore } from "../store/localPlaylistsStore";
import {
  usePinnedPlaylistsStore,
  type PinnedPlaylist,
} from "../store/pinnedPlaylistsStore";

export const LOCAL_PLAYLIST_PATH = "/library/playlist";
export const COLLECTION_PATH = "/collection";

export interface PlaylistHrefSources {
  localIds: ReadonlySet<string>;
  pinned: ReadonlyArray<Pick<PinnedPlaylist, "id" | "href">>;
  youtubeIds: ReadonlySet<string>;
  spotifyIds: ReadonlySet<string>;
}

export function localPlaylistHref(id: string): string {
  return `${LOCAL_PLAYLIST_PATH}?id=${encodeURIComponent(id)}`;
}

export function collectionPlaylistHref(id: string): string {
  return `${COLLECTION_PATH}?type=playlist&id=${encodeURIComponent(id)}`;
}

/**
 * Returns the collection URL for a playlist that does not live in the native
 * store (YouTube, Spotify, Liked Music), or null when it is a native playlist
 * or the special local "likes" page.
 */
export function collectionHrefForSources(
  id: string,
  sources: PlaylistHrefSources,
): string | null {
  if (!id || id === "likes" || sources.localIds.has(id)) return null;
  if (id.startsWith("spotify:") || id.startsWith("apple-music:"))
    return collectionPlaylistHref(id);
  if (sources.youtubeIds.has(id) || isAccountPlaylistId(id))
    return collectionPlaylistHref(id);
  if (sources.spotifyIds.has(id))
    return collectionPlaylistHref(`spotify:${id}`);
  return null;
}

/**
 * Resolves the right route for a playlist id. Pinned shortcuts written by
 * older builds may point a YouTube/Spotify playlist at the native playlist
 * page; those links are repaired here.
 */
export function resolvePlaylistHrefFromSources(
  id: string,
  sources: PlaylistHrefSources,
  fallback?: string,
): string {
  if (!id) return fallback ?? "/library";
  if (sources.localIds.has(id)) return localPlaylistHref(id);

  const pinned = sources.pinned.find((item) => item.id === id);
  if (pinned) {
    if (!pinned.href.startsWith(LOCAL_PLAYLIST_PATH)) return pinned.href;
    return collectionHrefForSources(id, sources) ?? pinned.href;
  }

  return (
    collectionHrefForSources(id, sources) ?? fallback ?? localPlaylistHref(id)
  );
}

function currentSources(): PlaylistHrefSources {
  return {
    localIds: new Set(
      useLocalPlaylistsStore
        .getState()
        .playlists.map((playlist) => playlist.id),
    ),
    pinned: usePinnedPlaylistsStore.getState().items,
    youtubeIds: new Set(
      getCachedYoutubePlaylists().map((playlist) => playlist.id),
    ),
    spotifyIds: new Set(
      getCachedSpotifyPlaylists().map((playlist) => playlist.id),
    ),
  };
}

export function resolvePlaylistHref(id: string, fallback?: string): string {
  return resolvePlaylistHrefFromSources(id, currentSources(), fallback);
}

/** Collection target for a stale native-playlist link, if there is one. */
export function collectionHrefForPlaylistId(id: string): string | null {
  return collectionHrefForSources(id, currentSources());
}
