import { useEffect, useMemo, useState } from "react";
import type { LibraryItemViewModel } from "../types";
import {
  fetchSpotifyPlaylists,
  type SpotifyPlaylistInfo,
} from "../services/spotify/spotifyApi";
import {
  getSpotifySessionKey,
  onSpotifyAuthChanged,
} from "../services/spotify/spotifySession";

interface LoadedPlaylists {
  key: string;
  playlists: SpotifyPlaylistInfo[];
}

let cached: LoadedPlaylists | null = null;

export function getCachedSpotifyPlaylists(): SpotifyPlaylistInfo[] {
  return cached?.playlists ?? [];
}

/** Drop the cache and ask mounted hooks to fetch Spotify playlists again. */
export function invalidateSpotifyPlaylists(): void {
  cached = null;
  if (typeof window !== "undefined")
    window.dispatchEvent(new Event("gearmusic:refresh-playlists"));
}

function spotifyHref(id: string): string {
  return `/collection?type=playlist&id=${encodeURIComponent(`spotify:${id}`)}`;
}

export function useSpotifyLibraryItems(): LibraryItemViewModel[] {
  const [key, setKey] = useState(getSpotifySessionKey);
  const [loaded, setLoaded] = useState<LoadedPlaylists | null>(cached);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(
    () => onSpotifyAuthChanged(() => setKey(getSpotifySessionKey())),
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
    fetchSpotifyPlaylists(controller.signal)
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
      id: `spotify:${playlist.id}`,
      title: playlist.title,
      subtitle: playlist.subtitle ?? "Spotify",
      imageUrl: playlist.imageUrl ?? "",
      ...(playlist.imageUrl ? { coverUrls: [playlist.imageUrl] } : {}),
      kind: "playlist" as const,
      href: spotifyHref(playlist.id),
      addedAt: new Date(Date.UTC(2000, 0, 1) - index).toISOString(),
      trackCount: playlist.trackCount,
      isOwned: false,
      source: "spotify",
    }));
  }, [key, loaded]);
}
