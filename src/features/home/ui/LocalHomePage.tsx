import { useCallback, useMemo } from "react";
import { FireFill, PlaylistFill } from "@mingcute/react";
import { LuPin, LuPinOff, LuTrash2 } from "react-icons/lu";
import { useTranslation } from "@/languages";
import { usePageBackdrop } from "@/shared/lib";
import { useToast } from "@/shared/ui";
import type { DropdownMenuItem } from "@/shared/ui/DropdownMenu";
import { useStableNavigate } from "@/shared/hooks/useStableNavigate";
import { playerEngine } from "@/features/player";
import type { Track } from "@/shared/types";
import { useListeningStatsStore } from "@/features/stats/store/listeningStatsStore";
import {
  toPinnedPlaylist,
  usePinnedPlaylistsStore,
} from "@/features/library/store/pinnedPlaylistsStore";
import { useHiddenPlaylistsStore } from "@/features/library/store/hiddenPlaylistsStore";
import { useLocalPlaylistsStore } from "@/features/library/store/localPlaylistsStore";
import { useModalStore } from "@/features/library/store/modalStore";
import { isProtectedPlaylist } from "@/features/library/lib/playlistProtection";
import { resolvePlaylistHref } from "@/features/library/lib/playlistLinks";
import { getCachedYoutubePlaylists } from "@/features/library/hooks/useYoutubeLibraryItems";
import { getCachedSpotifyPlaylists } from "@/features/library/hooks/useSpotifyLibraryItems";
import { getCachedAppleMusicPlaylists } from "@/features/library/hooks/useAppleMusicLibraryItems";
import { useListeningNow } from "../hooks/useListeningNow";
import { useDiscoverTracks } from "../hooks/useDiscoverTracks";
import CompactGridSection, { type CompactGridItem } from "./CompactGridSection";

interface LocalPlaylist {
  id: string;
  title: string;
  coverUrl: string;
  href: string;
}

function localPlaylists(
  stats: ReturnType<typeof useListeningStatsStore.getState>["playlists"],
  pinned: ReturnType<typeof usePinnedPlaylistsStore.getState>["items"],
): LocalPlaylist[] {
  const byId = new Map<string, LocalPlaylist>();
  const add = (item: LocalPlaylist) => {
    if (byId.has(item.id)) return;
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
        href: resolvePlaylistHref(id),
      });
    });

  pinned.forEach((playlist) =>
    add({
      id: playlist.id,
      title: playlist.title,
      coverUrl: playlist.coverUrls[0] ?? playlist.coverUrl ?? "",
      href: resolvePlaylistHref(playlist.id, playlist.href),
    }),
  );

  getCachedYoutubePlaylists().forEach((playlist) =>
    add({
      id: playlist.id,
      title: playlist.title,
      coverUrl: playlist.thumbnailUrl ?? "",
      href: `/collection?type=playlist&id=${encodeURIComponent(playlist.id)}`,
    }),
  );

  getCachedSpotifyPlaylists().forEach((playlist) =>
    add({
      id: playlist.id,
      title: playlist.title,
      coverUrl: playlist.imageUrl ?? "",
      href: `/collection?type=playlist&id=${encodeURIComponent(`spotify:${playlist.id}`)}`,
    }),
  );

  getCachedAppleMusicPlaylists().forEach((playlist) =>
    add({
      id: `apple-music:${playlist.id}`,
      title: playlist.title,
      coverUrl: playlist.imageUrl ?? "",
      href: `/collection?type=playlist&id=${encodeURIComponent(`apple-music:${playlist.id}`)}`,
    }),
  );

  return [...byId.values()].slice(0, 6);
}

function formatDuration(durationMs: number | undefined): string | undefined {
  if (!durationMs) return undefined;
  const minutes = Math.floor(durationMs / 60_000);
  const seconds = Math.floor((durationMs % 60_000) / 1000);
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

/** Home feed for local (no GearMusic account) mode — two matching blocks side by side. */
export function LocalHomePage() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const navigate = useStableNavigate();
  const trackStats = useListeningStatsStore((state) => state.tracks);
  const playlistStats = useListeningStatsStore((state) => state.playlists);
  const pinned = usePinnedPlaylistsStore((state) => state.items);
  const hidden = useHiddenPlaylistsStore((state) => state.hidden);
  const { tracks: mostPlayed } = useListeningNow();
  const { tracks: discover } = useDiscoverTracks();
  // The account feed may have left a bright cover backdrop behind.
  usePageBackdrop(undefined);

  const songs = useMemo<Track[]>(() => {
    const recent = Object.values(trackStats)
      .sort((a, b) => (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0))
      .slice(0, 6)
      .map((stat): Track => ({
        id: stat.id,
        title: stat.title,
        artists: stat.artist,
        coverUrl: stat.coverUrl || "",
        durationMs: 0,
        playCount: stat.plays,
      }));
    const byId = new Map<string, Track>();
    [...mostPlayed, ...recent, ...discover].forEach((track) => {
      if (!byId.has(track.id)) byId.set(track.id, track);
    });
    return [...byId.values()].slice(0, 6);
  }, [trackStats, mostPlayed, discover]);

  const songItems = useMemo<CompactGridItem[]>(
    () =>
      songs.map((track) => ({
        id: track.id,
        title: track.title,
        subtitle: track.artists,
        coverUrl: track.coverUrl,
        duration: formatDuration(track.durationMs),
        track,
      })),
    [songs],
  );

  const playlists = useMemo(
    () =>
      localPlaylists(playlistStats, pinned).filter(
        (item) => !hidden.includes(item.id),
      ),
    [playlistStats, pinned, hidden],
  );

  const playlistItems = useMemo<CompactGridItem[]>(
    () =>
      playlists.map((playlist) => ({
        id: playlist.id,
        title: playlist.title,
        coverUrl: playlist.coverUrl,
      })),
    [playlists],
  );

  const removePlaylist = useCallback(
    (item: CompactGridItem) => {
      if (isProtectedPlaylist(item.id)) {
        toast(t("common.liked_music_protected"), "info");
        return;
      }
      const playlist = playlists.find((candidate) => candidate.id === item.id);
      const isOwned = useLocalPlaylistsStore
        .getState()
        .playlists.some((local) => local.id === item.id);
      useModalStore.getState().openRemoveFromLibrary({
        id: item.id,
        title: item.title,
        coverUrl: item.coverUrl,
        type: "playlist",
        isOwned,
        hideOnly: !isOwned,
        pinned: pinned.some((pinnedItem) => pinnedItem.id === item.id),
        href: playlist?.href,
        coverUrls: item.coverUrl ? [item.coverUrl] : [],
      });
    },
    [pinned, playlists, t, toast],
  );

  const playlistMenuItems = useCallback(
    (item: CompactGridItem): DropdownMenuItem[] => {
      const playlist = playlists.find((candidate) => candidate.id === item.id);
      const isPinned = pinned.some((pinnedItem) => pinnedItem.id === item.id);
      const items: DropdownMenuItem[] = [
        {
          id: "toggle-pin-sidebar",
          label: isPinned
            ? t("common.unpin_from_sidebar")
            : t("common.pin_to_sidebar"),
          icon: isPinned ? <LuPinOff size={15} /> : <LuPin size={15} />,
          onClick: () =>
            usePinnedPlaylistsStore.getState().togglePin(
              toPinnedPlaylist({
                id: item.id,
                title: item.title,
                coverUrl: item.coverUrl,
                coverUrls: item.coverUrl ? [item.coverUrl] : [],
                href: playlist?.href ?? resolvePlaylistHref(item.id),
              }),
            ),
        },
      ];

      if (!isProtectedPlaylist(item.id)) {
        items.push({
          id: "remove-from-library",
          label: t("common.remove_from_library"),
          icon: <LuTrash2 size={15} />,
          danger: true,
          onClick: () => removePlaylist(item),
        });
      }

      return items;
    },
    [pinned, playlists, removePlaylist, t],
  );

  return (
    <div className="relative h-full w-full overflow-y-auto overflow-x-hidden bg-transparent pt-[10px] pb-(--page-inset-bottom)">
      <div className="relative z-1 flex w-full flex-col items-start">
        <div className="w-full">
          <CompactGridSection
            title={t("home.whatEveryonesOn")}
            icon={<FireFill />}
            items={songItems}
            headingMarginTop="mt-0"
            onItemClick={(item) => {
              const track = songs.find((candidate) => candidate.id === item.id);
              if (!track) return;
              void playerEngine.playTrack(track, songs, "Home", track.coverUrl);
            }}
          />
        </div>

        <div className="w-full">
          <CompactGridSection
            title={t("home.recent_playlists") || "Playlists"}
            icon={<PlaylistFill />}
            items={playlistItems}
            headingMarginTop="mt-[22px]"
            onDelete={removePlaylist}
            getMenuItems={playlistMenuItems}
            onItemClick={(item) => {
              const playlist = playlists.find(
                (candidate) => candidate.id === item.id,
              );
              if (playlist) navigate(playlist.href);
            }}
          />
        </div>
      </div>
    </div>
  );
}
