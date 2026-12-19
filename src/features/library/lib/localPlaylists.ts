import type { PlaylistListeningStat } from "@/features/stats/store/listeningStatsStore";
import type { PinnedPlaylist } from "@/features/library/store/pinnedPlaylistsStore";
import { isProtectedPlaylist } from "./playlistProtection";
import { resolvePlaylistHref } from "./playlistLinks";
import { getCachedYoutubePlaylists } from "@/features/library/hooks/useYoutubeLibraryItems";
import { getCachedSpotifyPlaylists } from "@/features/library/hooks/useSpotifyLibraryItems";
import { getCachedAppleMusicPlaylists } from "@/features/library/hooks/useAppleMusicLibraryItems";

export type LocalPlaylistsStats = Record<string, PlaylistListeningStat>;
export type LocalPlaylistsPinned = ReadonlyArray<PinnedPlaylist>;

export interface LocalPlaylist {
  id: string;
  title: string;
  coverUrl: string;
  coverUrls: string[];
  href: string;
  plays?: number;
  listenedMs?: number;
  lastPlayedAt?: number;
  pinned?: boolean;
  isLiked?: boolean;
}

/** Dashboard playlist list: listened playlists first, then pinned shortcuts and cached providers; hidden ids are skipped. */
export function buildLocalPlaylists(
  stats: LocalPlaylistsStats,
  pinned: LocalPlaylistsPinned,
  hidden: ReadonlyArray<string> = [],
): LocalPlaylist[] {
  const hiddenIds = new Set(hidden);
  const byId = new Map<string, LocalPlaylist>();
  const add = (item: LocalPlaylist) => {
    if (byId.has(item.id) || hiddenIds.has(item.id)) {
      return;
    }
    const sameTitle = [...byId.values()].some(
      (existing) =>
        existing.title.trim().toLowerCase() === item.title.trim().toLowerCase(),
    );
    if (!sameTitle) byId.set(item.id, item);
  };

  Object.values(stats)
    .filter((playlist) => playlist.id.startsWith("playlist:"))
    .sort((a, b) => (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0))
    .forEach((playlist) => {
      const id = playlist.id.slice("playlist:".length);
      add({
        id,
        title: playlist.title === "__unknown__" ? "Playlist" : playlist.title,
        coverUrl: playlist.coverUrl || "",
        coverUrls: playlist.coverUrl ? [playlist.coverUrl] : [],
        href: resolvePlaylistHref(id),
        plays: playlist.plays,
        listenedMs: playlist.listenedMs,
        lastPlayedAt: playlist.lastPlayedAt,
        isLiked: isProtectedPlaylist(id),
      });
    });

  pinned.forEach((playlist) => {
    const coverUrls =
      playlist.coverUrls.length > 0
        ? playlist.coverUrls
        : playlist.coverUrl
          ? [playlist.coverUrl]
          : [];
    add({
      id: playlist.id,
      title: playlist.title,
      coverUrl: coverUrls[0] ?? playlist.coverUrl ?? "",
      coverUrls,
      href: resolvePlaylistHref(playlist.id, playlist.href),
      pinned: true,
      isLiked: isProtectedPlaylist(playlist.id),
    });
  });

  getCachedYoutubePlaylists().forEach((playlist) =>
    add({
      id: playlist.id,
      title: playlist.title,
      coverUrl: playlist.thumbnailUrl ?? "",
      coverUrls: playlist.thumbnailUrl ? [playlist.thumbnailUrl] : [],
      href: `/collection?type=playlist&id=${encodeURIComponent(playlist.id)}`,
    }),
  );

  getCachedSpotifyPlaylists().forEach((playlist) =>
    add({
      id: playlist.id,
      title: playlist.title,
      coverUrl: playlist.imageUrl ?? "",
      coverUrls: playlist.imageUrl ? [playlist.imageUrl] : [],
      href: `/collection?type=playlist&id=${encodeURIComponent(`spotify:${playlist.id}`)}`,
    }),
  );

  getCachedAppleMusicPlaylists().forEach((playlist) =>
    add({
      id: `apple-music:${playlist.id}`,
      title: playlist.title,
      coverUrl: playlist.imageUrl ?? "",
      coverUrls: playlist.imageUrl ? [playlist.imageUrl] : [],
      href: `/collection?type=playlist&id=${encodeURIComponent(`apple-music:${playlist.id}`)}`,
    }),
  );

  return [...byId.values()];
}
