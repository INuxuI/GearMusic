import type { ClientImportedTrack } from "../import";
import { importSpotify } from "../import/sources/spotify/spotifySource";
import {
  forceRefreshSpotifyAuthorization,
  getSpotifyAuthorization,
} from "./spotifySession";

export interface SpotifyPlaylistInfo {
  id: string;
  title: string;
  subtitle?: string;
  imageUrl?: string;
  trackCount?: number;
}

interface SpotifyPaged<T> {
  items?: T[] | null;
  next?: string | null;
}

interface SpotifyPlaylistItem {
  id?: string;
  name?: string;
  description?: string;
  images?: { url?: string }[];
  owner?: { display_name?: string };
  tracks?: { total?: number };
}

interface SpotifyTrackItem {
  track?: {
    id?: string;
    name?: string;
    duration_ms?: number;
    artists?: { name?: string }[];
    album?: {
      name?: string;
      images?: { url?: string }[];
    };
  };
}

async function spotifyFetch<T>(
  url: string,
  signal?: AbortSignal,
  allowRefresh = true,
): Promise<T> {
  const authorization = await getSpotifyAuthorization(signal);
  if (!authorization)
    throw new Error("Sign in to Spotify to load your playlists.");
  const response = await fetch(url, {
    headers: { authorization },
    signal,
  });
  if (response.status === 403 && allowRefresh) {
    // The token may have been revoked server-side; retry once with a fresh one.
    const refreshed = await forceRefreshSpotifyAuthorization(signal);
    if (refreshed) return spotifyFetch<T>(url, signal, false);
  }
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    const path = new URL(url).pathname;
    throw new Error(
      `Spotify API ${path} failed with HTTP ${response.status}${detail ? `: ${detail.slice(0, 400)}` : ""}`,
    );
  }
  return (await response.json()) as T;
}

export async function fetchSpotifyPlaylists(
  signal?: AbortSignal,
): Promise<SpotifyPlaylistInfo[]> {
  const playlists: SpotifyPlaylistInfo[] = [];
  let url: string | null = "https://api.spotify.com/v1/me/playlists?limit=50";
  while (url) {
    const page: SpotifyPaged<SpotifyPlaylistItem> = await spotifyFetch<
      SpotifyPaged<SpotifyPlaylistItem>
    >(url, signal);
    for (const item of page.items ?? []) {
      if (!item.id || !item.name) continue;
      playlists.push({
        id: item.id,
        title: item.name,
        subtitle: item.owner?.display_name
          ? `Spotify · ${item.owner.display_name}`
          : "Spotify",
        imageUrl: item.images?.[0]?.url ?? undefined,
        trackCount: item.tracks?.total,
      });
    }
    url = page.next ?? null;
  }
  return playlists;
}

export interface SpotifyAccountPlaylist {
  title: string;
  description?: string;
  tracks: ClientImportedTrack[];
}

export async function fetchSpotifyAccountPlaylist(
  playlistId: string,
  signal?: AbortSignal,
): Promise<SpotifyAccountPlaylist> {
  const encoded = encodeURIComponent(playlistId);
  const playlist = await spotifyFetch<SpotifyPlaylistItem>(
    `https://api.spotify.com/v1/playlists/${encoded}`,
    signal,
  );
  let tracks: ClientImportedTrack[] = [];
  // Some Spotify apps reject the `fields` projection on /tracks with 403 —
  // request the full page, and fall back to the guest-token importer.
  const tracksUrl = `https://api.spotify.com/v1/playlists/${encoded}/tracks?limit=100`;
  try {
    let url: string | null = tracksUrl;
    while (url) {
      const page: SpotifyPaged<SpotifyTrackItem> = await spotifyFetch<
        SpotifyPaged<SpotifyTrackItem>
      >(url, signal);
      for (const item of page.items ?? []) {
        const track = item.track;
        if (!track?.id || !track.name) continue;
        tracks.push({
          sourceId: track.id,
          title: track.name,
          artists: (track.artists ?? [])
            .map((artist: { name?: string }) => artist.name)
            .filter((name: string | undefined): name is string =>
              Boolean(name),
            ),
          ...(track.album?.name ? { album: track.album.name } : {}),
          ...(track.duration_ms ? { durationMs: track.duration_ms } : {}),
          ...(track.album?.images?.[0]?.url
            ? { coverUrl: track.album.images[0].url }
            : {}),
        });
      }
      url = page.next ?? null;
    }
  } catch {
    const imported = await importSpotify(
      `https://open.spotify.com/playlist/${playlistId}`,
      signal,
    );
    tracks = imported.tracks;
  }
  return {
    title: playlist.name || "Spotify playlist",
    ...(playlist.description ? { description: playlist.description } : {}),
    tracks,
  };
}
