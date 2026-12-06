import {
  isSoundCloudCatalogId,
  isSoundCloudUrl,
  resolveSoundCloudUrl,
  soundcloudCatalog,
} from "@/shared/media/soundcloud";
import { isAbortError } from "@/shared/utils/abort";
import { log } from "@/shared/utils/logger";
import { withSoundCloudTracks } from "./catalogSearch";
import type {
  AlbumDetails,
  ArtistDetails,
  CatalogPlaylistDetails,
  RadioResponse,
  SearchResponse,
  SearchType,
  Track,
  TrackDetails,
} from "@/shared/contracts";

export function isClientCatalogId(id: string): boolean {
  return !isSoundCloudCatalogId(id);
}

type InnertubeCatalog = (typeof import(
  "@/shared/youtube/innertube/innertubeCatalog"
))["innertubeCatalog"];

let innertubeCatalogPromise: Promise<InnertubeCatalog> | null = null;

// The innertube catalog is only touched by playback and search. Importing it on
// demand keeps the YouTube client stack out of the initial shell.
function loadInnertubeCatalog(): Promise<InnertubeCatalog> {
  if (!innertubeCatalogPromise) {
    innertubeCatalogPromise = import(
      "@/shared/youtube/innertube/innertubeCatalog"
    ).then(
      (module) => module.innertubeCatalog,
      (error) => {
        innertubeCatalogPromise = null;
        throw error;
      },
    );
  }
  return innertubeCatalogPromise;
}

async function preferClient<T>(
  label: string,
  client: () => Promise<T>,
  server: () => Promise<T>,
): Promise<T> {
  try {
    return await client();
  } catch (error) {
    if (isAbortError(error)) throw error;
    log(
      "yellow",
      "catalog",
      `${label} failed on client, using server fallback`,
      error,
    );
    return server();
  }
}

const SNAPSHOT_TIMEOUT_MS = 4000;

async function resolveSnapshot(id: string): Promise<Track | undefined> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SNAPSHOT_TIMEOUT_MS);
  try {
    const details = isSoundCloudCatalogId(id)
      ? await soundcloudCatalog.getTrack(id, controller.signal)
      : await (await loadInnertubeCatalog()).getTrack(
          id,
          controller.signal,
        );
    return {
      // keep the id the caller asked for: the server files a like under the
      // snapshot id, and the heart is looked up by the playing track's id, so
      // a canonicalised id here makes the like vanish on the next refetch
      id,
      title: details.title,
      artists: details.artists,
      durationMs: details.durationMs,
      ...(details.album ? { album: details.album } : {}),
      ...(details.cover ? { cover: details.cover } : {}),
      ...(details.explicit !== undefined ? { explicit: details.explicit } : {}),
    };
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

export const clientCatalog = {
  resolveSnapshot,

  async search(
    query: string,
    type: SearchType,
    server: () => Promise<SearchResponse>,
  ): Promise<SearchResponse> {
    if (isSoundCloudUrl(query))
      return { items: await resolveSoundCloudUrl(query, type).catch(() => []) };

    // On the phone both catalogs go through the local proxy: YouTube Music
    // (client-side innertube) plus SoundCloud. Never fall back to the official
    // server here — it requires a GearMusic account.
    if (
      typeof document !== "undefined" &&
      document.documentElement.classList.contains("mobile-mode")
    ) {
      const catalog = await loadInnertubeCatalog();
      return withSoundCloudTracks(
        query,
        type,
        Promise.resolve({ items: await catalog.search(query, type) }),
      );
    }

    return withSoundCloudTracks(
      query,
      type,
      preferClient(
        "search",
        async () => {
          const catalog = await loadInnertubeCatalog();
          return { items: await catalog.search(query, type) };
        },
        server,
      ),
    );
  },

  getTrack(
    id: string,
    server: () => Promise<TrackDetails>,
  ): Promise<TrackDetails> {
    if (isSoundCloudCatalogId(id)) return soundcloudCatalog.getTrack(id);
    return preferClient(
      "track",
      async () => (await loadInnertubeCatalog()).getTrack(id),
      server,
    );
  },

  async getRadio(id: string, k: number | undefined): Promise<RadioResponse> {
    if (isSoundCloudCatalogId(id)) return soundcloudCatalog.getRadio(id, k);
    return (await loadInnertubeCatalog()).getRadio(id, { k });
  },

  getAlbum(
    id: string,
    server: () => Promise<AlbumDetails>,
  ): Promise<AlbumDetails> {
    if (isSoundCloudCatalogId(id)) return soundcloudCatalog.getAlbum(id);
    return preferClient(
      "album",
      async () => (await loadInnertubeCatalog()).getAlbum(id),
      server,
    );
  },

  async getArtistImage(id: string): Promise<string | undefined> {
    if (isSoundCloudCatalogId(id))
      return soundcloudCatalog.getArtistImage(id).catch(() => undefined);
    return (await loadInnertubeCatalog())
      .getArtistImage(id)
      .catch(() => undefined);
  },

  getArtist(
    id: string,
    server: () => Promise<ArtistDetails>,
  ): Promise<ArtistDetails> {
    if (isSoundCloudCatalogId(id)) return soundcloudCatalog.getArtist(id);
    return preferClient(
      "artist",
      async () => (await loadInnertubeCatalog()).getArtist(id),
      server,
    );
  },

  getPlaylist(
    id: string,
    server: () => Promise<CatalogPlaylistDetails>,
  ): Promise<CatalogPlaylistDetails> {
    if (isSoundCloudCatalogId(id)) return soundcloudCatalog.getPlaylist(id);
    return preferClient(
      "playlist",
      async () => (await loadInnertubeCatalog()).getPlaylist(id),
      server,
    );
  },
};
