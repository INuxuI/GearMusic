import {
  postInnertube,
  InnertubeError,
  WEB_ACCOUNT_PROFILE,
  WEB_REMIX_ACCOUNT_PROFILE,
  type InnertubeProfile,
} from "../innertube/innertubeClient";
import { TV_ACCOUNT_PROFILE } from "../innertube/playbackProfiles";
import { isYoutubeSignedIn } from "../auth/youtubeAuthSession";

function readParams(response: unknown): string | undefined {
  if (!response || typeof response !== "object") return undefined;
  const row = response as Record<string, any>;
  return (
    row?.addToPlaylistEndpoint?.params ??
    row?.playlistEditEndpoint?.params ??
    row?.endpoint?.playlistEditEndpoint?.params ??
    row?.params
  );
}

/**
 * Adds a video to a YouTube playlist. Tries the known client variants because
 * YouTube accepts playlist edits from slightly different Innertube contexts.
 */
export async function addVideoToYoutubePlaylist(
  playlistId: string,
  videoId: string,
): Promise<void> {
  if (!isYoutubeSignedIn()) {
    throw new Error("Sign in to YouTube to sync playlist changes.");
  }

  const profiles: InnertubeProfile[] = [
    WEB_ACCOUNT_PROFILE,
    WEB_REMIX_ACCOUNT_PROFILE,
    TV_ACCOUNT_PROFILE,
  ];

  let lastError: unknown;
  const attempts: string[] = [];
  for (const profile of profiles) {
    try {
      // Some YouTube clients require the params returned by its own
      // "add to playlist" menu endpoint.
      let params: string | undefined;
      try {
        const menu = await postInnertube(
          "playlist/get_add_to_playlist",
          {
            videoIds: [videoId],
            playlistId,
            excludeWatchLater: false,
          },
          { profile },
        );
        params = readParams(menu);
      } catch {
        // optional, continue without params
      }

      const response = await postInnertube(
        "browse/edit_playlist",
        {
          playlistId,
          actions: [{ action: "ACTION_ADD_VIDEO", addedVideoId: videoId }],
          ...(params ? { params } : {}),
        },
        { profile },
      );

      if (response && typeof response === "object") {
        const error = (
          response as { error?: { message?: string; code?: number } }
        ).error;
        if (error) {
          throw new Error(error.message ?? `YouTube error ${error.code ?? ""}`);
        }
      }
      return;
    } catch (error) {
      lastError = error;
      attempts.push(
        `${profile.clientName}: ${error instanceof Error ? error.message : error}`,
      );
    }
  }

  console.error(
    "[GearMusic] YouTube playlist edit failed for all profiles:",
    attempts.join(" | "),
  );
  throw lastError instanceof Error
    ? lastError
    : new Error("YouTube playlist edit failed.");
}

/**
 * "Liked Music" is YouTube's auto-generated playlist: it is filled by liking
 * the video, not by editing a playlist.
 */
export async function likeYoutubeVideo(videoId: string): Promise<void> {
  if (!isYoutubeSignedIn()) {
    throw new Error("Sign in to YouTube to sync likes.");
  }
  await postInnertube(
    "like/like",
    { status: "LIKE", target: { videoId } },
    { profile: TV_ACCOUNT_PROFILE },
  );
}

/** Removes a YouTube like (and therefore the track from "Liked Music"). */
export async function removeYoutubeLike(videoId: string): Promise<void> {
  if (!isYoutubeSignedIn()) {
    throw new Error("Sign in to YouTube to sync likes.");
  }
  await postInnertube(
    "like/removelike",
    { status: "INDIFFERENT", target: { videoId } },
    { profile: TV_ACCOUNT_PROFILE },
  );
}

export function isYoutubeEditError(error: unknown): boolean {
  return error instanceof Error || error instanceof InnertubeError;
}
