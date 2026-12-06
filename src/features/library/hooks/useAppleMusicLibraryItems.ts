import { useEffect, useMemo, useState } from "react";
import type { LibraryItemViewModel } from "../types";
import {
  fetchAppleMusicPlaylists,
  type AppleMusicPlaylistInfo,
} from "../services/appleMusic/appleMusicApi";
import {
  getAppleMusicSessionKey,
  onAppleMusicAuthChanged,
} from "../services/appleMusic/appleMusicSession";

interface LoadedPlaylists {
  key: string;
  playlists: AppleMusicPlaylistInfo[];
}

let cached: LoadedPlaylists | null = null;

export function getCachedAppleMusicPlaylists(): AppleMusicPlaylistInfo[] {
  return cached?.playlists ?? [];
}

/** Drop the cache and ask mounted hooks to fetch Apple Music playlists again. */
export function invalidateAppleMusicPlaylists(): void {
  cached = null;
  if (typeof window !== "undefined")
    window.dispatchEvent(new Event("gearmusic:refresh-playlists"));
}

function appleMusicHref(id: string): string {
  return `/collection?type=playlist&id=${encodeURIComponent(`apple-music:${id}`)}`;
}

export function useAppleMusicLibraryItems(): LibraryItemViewModel[] {
  const [key, setKey] = useState(getAppleMusicSessionKey);
  const [loaded, setLoaded] = useState<LoadedPlaylists | null>(cached);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(
    () => onAppleMusicAuthChanged(() => setKey(getAppleMusicSessionKey())),
    [],
  );

  useEffect(() => {
    const retry = () => setRetryKey((value) => value + 1);
    window.addEventListener("focus", retry);
    window.addEventListener("gearmusic:refresh-playlists", retry);
    return () => {
      window.removeEventListener("focus", retry);
      window.removeEventListener("gearmusic:refresh-playlists", retry);
    };
  }, []);

  useEffect(() => {
    if (!key) return;
    if (cached?.key === key && cached.playlists.length > 0) return;
    const controller = new AbortController();
    fetchAppleMusicPlaylists(controller.signal)
      .then((playlists) => {
        if (controller.signal.aborted) return;
        if (playlists.length === 0) {
          cached = null;
          setLoaded(null);
          return;
        }
        cached = { key, playlists };
        setLoaded(cached);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [key, retryKey]);

  return useMemo(() => {
    if (!key || loaded?.key !== key) return [];
    return loaded.playlists.map((playlist, index) => ({
      id: `apple-music:${playlist.id}`,
      title: playlist.title,
      subtitle: playlist.subtitle ?? "Apple Music",
      imageUrl: playlist.imageUrl ?? "",
      ...(playlist.imageUrl ? { coverUrls: [playlist.imageUrl] } : {}),
      kind: "playlist" as const,
      href: appleMusicHref(playlist.id),
      addedAt: new Date(Date.UTC(2000, 0, 1) - index).toISOString(),
      trackCount: playlist.trackCount,
      isOwned: false,
      source: "apple_music",
    }));
  }, [key, loaded]);
}
