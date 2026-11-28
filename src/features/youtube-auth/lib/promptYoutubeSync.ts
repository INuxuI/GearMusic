import { isYoutubeSignedIn, reloadYoutubeAuthSession } from "@/shared/youtube";
import { useYoutubeSyncPromptStore } from "../store/youtubeSyncPromptStore";

/**
 * Called right after a successful sign-in or account creation. If YouTube is
 * already connected there is nothing to ask: playlists are already synced.
 */
export function promptYoutubeSyncAfterAuth(): void {
  reloadYoutubeAuthSession();
  if (isYoutubeSignedIn()) return;
  useYoutubeSyncPromptStore.getState().show();
}
