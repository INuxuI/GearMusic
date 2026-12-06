import { notifyLibraryChanged } from "../../hooks/usePlaylists";
import { runClientImportFromPlaylist } from "../import/manager/clientImportManager";
import { finalizeImportedPlaylist } from "../import/manager/finalizeImport";
import {
  fetchSpotifyAccountPlaylist,
  fetchSpotifyPlaylists,
} from "./spotifyApi";

const IMPORTED_KEY = "gearmusic_spotify_imported_playlists";

function readImported(): string[] {
  try {
    const raw = globalThis.localStorage?.getItem(IMPORTED_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === "string")
      : [];
  } catch {
    return [];
  }
}

function markImported(id: string): void {
  const imported = new Set(readImported());
  if (imported.has(id)) return;
  imported.add(id);
  try {
    globalThis.localStorage?.setItem(
      IMPORTED_KEY,
      JSON.stringify([...imported]),
    );
  } catch {}
}

export interface SpotifyImportProgress {
  done: number;
  total: number;
  title: string;
}

/** Imports the signed-in account's playlists as native, playable GearMusic playlists. */
export async function importSpotifyAccountPlaylists(
  onProgress?: (progress: SpotifyImportProgress) => void,
): Promise<number> {
  const playlists = await fetchSpotifyPlaylists();
  const imported = new Set(readImported());
  const pending = playlists.filter((playlist) => !imported.has(playlist.id));
  let count = 0;
  let done = 0;

  for (const playlist of pending) {
    try {
      const data = await fetchSpotifyAccountPlaylist(playlist.id);
      if (data.tracks.length > 0) {
        const outcome = await runClientImportFromPlaylist({
          source: "spotify",
          sourceUrl: `https://open.spotify.com/playlist/${playlist.id}`,
          title: data.title,
          ...(data.description ? { description: data.description } : {}),
          tracks: data.tracks,
        });
        if (outcome.approvedTracks.length > 0) {
          await finalizeImportedPlaylist(
            outcome.title,
            outcome.description,
            outcome.approvedTracks,
          );
          count += 1;
        }
      }
      markImported(playlist.id);
    } catch {
      // keep going: one unavailable playlist must not stop the others
    }
    done += 1;
    onProgress?.({ done, total: pending.length, title: playlist.title });
  }

  if (count > 0) notifyLibraryChanged();
  return count;
}
