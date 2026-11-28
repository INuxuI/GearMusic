import type { Track } from "@/shared/contracts";
import { toClientTrack } from "@/shared/api";
import { useLocalPlaylistsStore } from "@/features/library/store/localPlaylistsStore";

export interface FinalizedPlaylist {
  playlistId: string;
  saved: number;
}

function uniqueTracks(tracks: Track[]): Track[] {
  return [
    ...new Map(
      tracks
        .filter((track) => Boolean(track?.id))
        .map((track) => [track.id, track] as const),
    ).values(),
  ];
}

/** Imported playlists are stored on this device, like every other playlist. */
export async function finalizeImportedPlaylist(
  title: string,
  description: string | undefined,
  tracks: Track[],
): Promise<FinalizedPlaylist> {
  const unique = uniqueTracks(tracks);
  const playlist = useLocalPlaylistsStore
    .getState()
    .create(
      title.trim().slice(0, 200) || "Imported playlist",
      unique.map((track) => toClientTrack(track)),
      description?.trim() ? description.trim().slice(0, 2000) : undefined,
    );
  return { playlistId: playlist.id, saved: unique.length };
}
