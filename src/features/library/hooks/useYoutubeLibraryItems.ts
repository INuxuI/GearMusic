import { useEffect, useMemo, useState } from "react";
import {
  fetchYoutubeAccountPlaylists,
  getYoutubeSessionKey,
  isAlbumPlaylistId,
  onYoutubeAuthChanged,
  reloadYoutubeAuthSession,
  useYoutubePreferences,
  type YoutubeAccountPlaylist,
} from "@/shared/youtube";
import type { LibraryItemViewModel } from "../types";

interface LoadedPlaylists {
  session: string;
  playlists: YoutubeAccountPlaylist[];
}

const YOUTUBE_ORDER_ORIGIN = Date.UTC(2000, 0, 1);

let cached: LoadedPlaylists | null = null;

/** Synchronous access to the cached YouTube playlists, for display-only features. */
export function getCachedYoutubePlaylists(): YoutubeAccountPlaylist[] {
  return cached?.playlists ?? [];
}

/** Drop the cache and ask mounted hooks to fetch YouTube playlists again. */
export function invalidateYoutubePlaylists(): void {
  cached = null;
  // Pick up a session that was saved by another window (or a previous build)
  // before asking the hooks to retry.
  reloadYoutubeAuthSession();
  if (typeof window !== "undefined")
    window.dispatchEvent(new Event("gearmusic:refresh-playlists"));
}

const currentSession = getYoutubeSessionKey;

function toLibraryItem(
  playlist: YoutubeAccountPlaylist,
  index: number,
): LibraryItemViewModel {
  const kind = isAlbumPlaylistId(playlist.id) ? "album" : "playlist";
  return {
    id: playlist.id,
    title: playlist.title,
    subtitle: playlist.subtitle ?? "YouTube Music",
    imageUrl: playlist.thumbnailUrl ?? "",
    kind,
    href: `/collection?type=${kind}&id=${encodeURIComponent(playlist.id)}`,
    addedAt: new Date(YOUTUBE_ORDER_ORIGIN - index).toISOString(),
    isOwned: false,
    source: "youtube",
  };
}

export function useYoutubeLibraryItems(): LibraryItemViewModel[] {
  const syncLibrary = useYoutubePreferences((state) => state.syncLibrary);
  const [session, setSession] = useState(currentSession);
  const [loaded, setLoaded] = useState<LoadedPlaylists | null>(cached);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    // Pick up a session saved by another window before this hook mounted.
    reloadYoutubeAuthSession();
    setSession(currentSession());
    return onYoutubeAuthChanged(() => setSession(currentSession()));
  }, []);

  // A transient failure must not permanently cache an empty playlist list.
  useEffect(() => {
    const retry = () => {
      reloadYoutubeAuthSession();
      setSession(currentSession());
      setRetryKey((key) => key + 1);
    };
    window.addEventListener("focus", retry);
    window.addEventListener("gearmusic:refresh-playlists", retry);
    return () => {
      window.removeEventListener("focus", retry);
      window.removeEventListener("gearmusic:refresh-playlists", retry);
    };
  }, []);

  useEffect(() => {
    if (!session || !syncLibrary) return;
    if (cached?.session === session && cached.playlists.length > 0) return;
    const controller = new AbortController();
    fetchYoutubeAccountPlaylists(controller.signal)
      .then((playlists) => {
        if (controller.signal.aborted) return;
        if (playlists.length === 0) {
          cached = null;
          setLoaded(null);
          return;
        }
        cached = { session, playlists };
        setLoaded(cached);
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          console.warn("[YouTube] playlist sync failed:", error);
      });
    return () => controller.abort();
  }, [session, syncLibrary, retryKey]);

  return useMemo(() => {
    if (!syncLibrary || !session || loaded?.session !== session) return [];
    return loaded.playlists.map(toLibraryItem);
  }, [loaded, session, syncLibrary]);
}
