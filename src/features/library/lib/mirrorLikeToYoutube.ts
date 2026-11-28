import { clientCatalog } from "@/shared/api/clientCatalog";
import {
  addVideoToYoutubePlaylist,
  likeYoutubeVideo,
  removeYoutubeLike,
  searchRaw,
  toVideoId,
} from "@/shared/youtube";
import { getCachedYoutubePlaylists } from "../hooks/useYoutubeLibraryItems";
import {
  localEntryKey,
  useYoutubeLikeMirrorStore,
} from "../store/youtubeLikeMirrorStore";
import { captureYoutubeLikedOrder } from "../store/likedOrderStore";

export type MirrorResult = {
  status: "synced" | "local" | "duplicate" | "no_target" | "no_info";
  playlistId?: string;
  videoId?: string | null;
  title?: string;
  artists?: string;
  coverUrl?: string;
  durationMs?: number;
  error?: string;
};

const normalize = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .trim();

/** YouTube results expose artists as an array, a string, or not at all. */
function readArtists(value: unknown): string {
  if (typeof value === "string") return value;
  if (!Array.isArray(value)) return "";
  return value
    .map((item) => {
      if (typeof item === "string") return item;
      if (item && typeof item === "object" && "name" in item) {
        return String((item as { name?: unknown }).name ?? "");
      }
      return "";
    })
    .filter(Boolean)
    .join(" ");
}

function resolveTargetPlaylistId(): string | null {
  const playlists = getCachedYoutubePlaylists();
  const stored = useYoutubeLikeMirrorStore.getState().targetPlaylistId;
  if (stored && playlists.some((playlist) => playlist.id === stored)) {
    return stored;
  }
  return (
    playlists.find((playlist) => playlist.id === "LM")?.id ??
    playlists.find(
      (playlist) => playlist.title.trim().toLowerCase() === "cooked",
    )?.id ??
    playlists[0]?.id ??
    null
  );
}

/** Finds the YouTube video for a catalog track, if one exists. */
export async function findYoutubeVideoForTrack(
  title: string,
  artist: string,
  durationMs: number,
): Promise<string | null> {
  try {
    const queries = [
      `${artist} ${title}`.trim(),
      `${title} ${artist}`.trim(),
      title.trim(),
    ].filter(Boolean);
    const batches = await Promise.all(
      queries.flatMap((query) => [
        searchRaw(query, "track"),
        searchRaw(query, "video"),
      ]),
    );
    const results = batches.flat();
    const wantedTitle = normalize(title);
    const wantedArtist = normalize(artist);
    let best: { id: string; score: number } | null = null;

    for (const row of results) {
      if (row.type !== "track") continue;
      const videoId = toVideoId(row.id);
      if (!videoId) continue;
      const rowTitle = normalize(String(row.title ?? ""));
      const rowArtist = normalize(readArtists(row.artists));
      const titleExact = rowTitle === wantedTitle;
      const titleContains =
        rowTitle.includes(wantedTitle) || wantedTitle.includes(rowTitle);
      const hasArtist = wantedArtist.length > 0;
      const artistExact = hasArtist && rowArtist === wantedArtist;
      const artistContains = hasArtist && rowArtist.includes(wantedArtist);
      const rowDuration = row.durationMs ?? 0;
      const delta = rowDuration > 0 ? Math.abs(rowDuration - durationMs) : -1;

      // Only accept a confident match: exact title + artist, or a clearly
      // matching title with the same artist and a close duration. Anything
      // looser risks adding a different song with the same title.
      if (!titleExact && !(titleContains && hasArtist && artistContains)) {
        continue;
      }
      if (hasArtist && !artistContains) continue;
      if (durationMs > 0 && rowDuration > 0 && delta > 10000) continue;

      let score = 0;
      if (titleExact) score += 4;
      else score += 2;
      if (artistExact) score += 3;
      else if (artistContains) score += 2;
      if (delta >= 0 && delta < 2000) score += 2;
      else if (delta >= 0) score += 1;
      if (!best || score > best.score) best = { id: videoId, score };
    }
    return best?.id ?? null;
  } catch {
    return null;
  }
}

export interface TrackInfo {
  title: string;
  artists: string;
  coverUrl: string;
  durationMs: number;
}

/**
 * Shared by likes and "Add to playlist": searches YouTube for the track, adds
 * it to the playlist for real when found, otherwise mirrors it locally.
 */
export async function addTrackToYoutubePlaylist(
  trackId: string,
  playlistId: string,
  info: TrackInfo,
): Promise<MirrorResult> {
  const videoId = await findYoutubeVideoForTrack(
    info.title,
    info.artists,
    info.durationMs,
  );
  let editError: string | undefined;
  let synced = false;
  if (videoId) {
    try {
      if (playlistId === "LM") {
        // YouTube's "Liked Music" is fed by the like action, not playlist edits.
        await likeYoutubeVideo(videoId);
      } else {
        await addVideoToYoutubePlaylist(playlistId, videoId);
      }
      synced = true;
    } catch (error) {
      editError = error instanceof Error ? error.message : String(error);
      console.error("[GearMusic] YouTube playlist edit failed:", editError);
    }
  }

  const entry = {
    trackId,
    title: info.title,
    artist: info.artists,
    coverUrl: info.coverUrl,
    durationMs: info.durationMs,
    videoId: videoId ?? null,
    addedAt: Date.now(),
  };

  // Don't write a second local copy when the track is already in the mirror.
  const alreadyMirrored = (
    useYoutubeLikeMirrorStore.getState().entries[playlistId] ?? []
  ).some((item) => localEntryKey(item) === localEntryKey(entry));
  if (alreadyMirrored) {
    if (synced && playlistId === "LM") void captureYoutubeLikedOrder();
    return { status: "duplicate", playlistId, videoId, ...info };
  }

  // Keep a local copy so the track shows up immediately, even if YouTube's
  // catalog hasn't refreshed yet.
  useYoutubeLikeMirrorStore.getState().addLocal(playlistId, entry);

  if (synced) {
    if (playlistId === "LM") void captureYoutubeLikedOrder();
    return { status: "synced", playlistId, videoId, ...info };
  }
  return { status: "local", playlistId, videoId, error: editError, ...info };
}

/**
 * Called after a like. Tries to add the track to the chosen YouTube playlist
 * for real; if YouTube doesn't have it (or rejects the edit), keeps it in a
 * local-only mirror so it still shows up in the playlist in this app.
 */
export async function mirrorLikeToYoutube(
  trackId: string,
): Promise<MirrorResult> {
  const playlistId = resolveTargetPlaylistId();
  if (!playlistId) return { status: "no_target" };

  const snapshot = await clientCatalog.resolveSnapshot(trackId);
  if (!snapshot?.title) return { status: "no_info", playlistId };

  return addTrackToYoutubePlaylist(trackId, playlistId, {
    title: snapshot.title,
    artists: (snapshot.artists ?? []).map((artist) => artist.name).join(", "),
    coverUrl: snapshot.cover?.url ?? "",
    durationMs: snapshot.durationMs ?? 0,
  });
}

/** Called after an unlike: removes the mirror and the YouTube like. */
export async function unmirrorLikeToYoutube(trackId: string): Promise<void> {
  const playlistId = resolveTargetPlaylistId();
  if (!playlistId) return;

  const state = useYoutubeLikeMirrorStore.getState();
  const existing = (state.entries[playlistId] ?? []).find(
    (entry) => entry.trackId === trackId,
  );

  let videoId = existing?.videoId ?? null;
  if (!videoId) {
    const snapshot = await clientCatalog.resolveSnapshot(trackId);
    if (snapshot?.title) {
      videoId = await findYoutubeVideoForTrack(
        snapshot.title,
        (snapshot.artists ?? []).map((artist) => artist.name).join(", "),
        snapshot.durationMs ?? 0,
      );
    }
  }

  if (videoId && playlistId === "LM") {
    try {
      await removeYoutubeLike(videoId);
    } catch (error) {
      console.error(
        "[GearMusic] YouTube unlike failed:",
        error instanceof Error ? error.message : error,
      );
    }
  }

  useYoutubeLikeMirrorStore.getState().removeLocal(playlistId, trackId);
  if (playlistId === "LM") void captureYoutubeLikedOrder();
}
