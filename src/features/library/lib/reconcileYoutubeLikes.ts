import { isYoutubeSignedIn, toVideoId } from "@/shared/youtube";
import { fetchYoutubeAccountPlaylist } from "@/shared/youtube/account/accountPlaylistDetails";
import { toClientTrack } from "@/shared/api";
import { getAccountId } from "@/features/social/accountScope";
import { likedTracksSnapshot, setTrackLiked } from "../hooks/useLikedTracks";
import {
  buildLikedOrderKeys,
  useLikedOrderStore,
} from "../store/likedOrderStore";

export interface LikeReconcileResult {
  added: number;
  removed: number;
}

/** YouTube is the source of truth for the heart: align local likes to it. */
export async function reconcileLikedWithYoutube(): Promise<LikeReconcileResult> {
  const result: LikeReconcileResult = { added: 0, removed: 0 };
  if (!isYoutubeSignedIn()) return result;

  const details = await fetchYoutubeAccountPlaylist("LM");
  if (!details) return result;

  const orderedKeys = buildLikedOrderKeys(details.tracks);
  const youtubeTracks = new Map<string, (typeof details.tracks)[number]>();
  for (const track of details.tracks) {
    const videoId = toVideoId(track.id);
    if (videoId) youtubeTracks.set(videoId, track);
  }
  const youtubeIds = new Set(youtubeTracks.keys());

  const localByVideoId = new Map<string, { id: string; track: any }>();
  for (const track of likedTracksSnapshot().tracks) {
    const videoId = toVideoId(track.id);
    if (videoId) localByVideoId.set(videoId, { id: track.id, track });
  }

  const changes: Array<() => Promise<void>> = [];
  for (const [videoId, entry] of localByVideoId) {
    if (!youtubeIds.has(videoId)) {
      changes.push(async () => {
        await setTrackLiked(entry.id, false, entry.track);
        result.removed += 1;
      });
    }
  }
  for (const [videoId, track] of youtubeTracks) {
    if (!localByVideoId.has(videoId)) {
      changes.push(async () => {
        await setTrackLiked(track.id, true, toClientTrack(track));
        result.added += 1;
      });
    }
  }

  // Keep the number of parallel writes reasonable.
  for (let i = 0; i < changes.length; i += 8) {
    await Promise.allSettled(changes.slice(i, i + 8).map((run) => run()));
  }

  // Remember YouTube's order for the "Liked Songs" page.
  const accountId = getAccountId();
  useLikedOrderStore
    .getState()
    .setOrder(accountId === "local" ? null : accountId, orderedKeys);
  return result;
}
