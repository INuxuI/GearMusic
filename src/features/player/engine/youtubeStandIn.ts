import { toVideoId } from "@/shared/youtube";
import { findCatalogMatch } from "@/shared/media/matching";
import type { PlayableTrack } from "./playbackStream";
import { getTrackSourceOverride } from "../store/trackSourceOverrideStore";

const matchedVideoIds = new Map<string, string>();

export function clearYoutubeStandInCache(): void {
  matchedVideoIds.clear();
}

/** Forget a single track so a manual version choice can take effect. */
export function forgetYoutubeStandIn(trackId: string): void {
  matchedVideoIds.delete(trackId);
}

export async function findYoutubeStandIn(
  track: PlayableTrack,
  signal?: AbortSignal,
): Promise<string | null> {
  const override = getTrackSourceOverride(track.id);
  if (override) return override.videoId;

  const remembered = matchedVideoIds.get(track.id);
  if (remembered) return remembered;
  const artist = track.artists.trim();
  if (!track.title.trim()) return null;
  const outcome = await findCatalogMatch(
    {
      sourceId: track.id,
      title: track.title,
      artists: artist ? [artist] : [],
      ...(track.durationMs > 0 ? { durationMs: track.durationMs } : {}),
    },
    signal,
  );
  if (outcome.status !== "approved") return null;
  const videoId = toVideoId(outcome.track.id);
  if (videoId) matchedVideoIds.set(track.id, videoId);
  return videoId;
}
