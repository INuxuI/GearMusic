import { create } from "zustand";
import {
  completeYoutubeTvSignIn,
  declineYoutubeSignIn,
  isYoutubeSignedIn,
  reloadYoutubeAuthSession,
  startYoutubeTvSignIn,
  YoutubeAuthError,
  type TvDeviceCode,
} from "@/shared/youtube";
import { isAbortError } from "@/shared/utils/abort";
import { openExternalUrl } from "@/shared/lib/openExternal";
import { playerRuntime, usePlayerStore } from "@/features/player";
import { announceYoutubeConnected } from "../lib/announceConnected";

export type SignInPhase = "requesting" | "waiting" | "error";
export type SignInReason = "playback" | "manual" | "sync";

interface YoutubeSignInState {
  open: boolean;
  phase: SignInPhase;
  code: TvDeviceCode | null;
  error: string | null;
  reason: SignInReason;
  show: (reason?: SignInReason, onSuccess?: () => void) => void;
  dismiss: () => void;
  retry: () => void;
}

let controller: AbortController | null = null;
let onSuccessCallback: (() => void) | null = null;

function resumePlayback(): void {
  const { currentTrack, positionMs } = usePlayerStore.getState();
  if (currentTrack) void playerRuntime?.loadAndPlay(currentTrack, positionMs);
}

async function waitForSignIn(
  signal: AbortSignal,
  onCode: (code: TvDeviceCode) => void,
): Promise<void> {
  for (;;) {
    const code = await startYoutubeTvSignIn(signal);
    onCode(code);
    try {
      await completeYoutubeTvSignIn(code, signal);
      return;
    } catch (error) {
      if (error instanceof YoutubeAuthError && error.code === "expired_token")
        continue;
      throw error;
    }
  }
}

export const useYoutubeSignInStore = create<YoutubeSignInState>((set, get) => {
  const run = async () => {
    controller?.abort();
    const current = new AbortController();
    controller = current;
    set({ phase: "requesting", code: null, error: null });
    try {
      await waitForSignIn(current.signal, (code) => {
        set({ phase: "waiting", code });
        // Send the user straight to Google's activation page with the code
        // already filled in, instead of asking them to copy it manually.
        openExternalUrl(code.activationUrl);
      });
      void announceYoutubeConnected();
      const { reason } = get();
      const onSuccess = onSuccessCallback;
      onSuccessCallback = null;
      set({ open: false, code: null });
      onSuccess?.();
      if (reason === "playback") resumePlayback();
    } catch (error) {
      if (isAbortError(error, current.signal)) return;
      set({
        phase: "error",
        error: error instanceof Error ? error.message : String(error),
      });
    }
  };

  return {
    open: false,
    phase: "requesting",
    code: null,
    error: null,
    reason: "playback",
    show: (reason = "playback", onSuccess) => {
      reloadYoutubeAuthSession();
      if (isYoutubeSignedIn()) {
        onSuccess?.();
        return;
      }
      if (get().open) return;
      onSuccessCallback = onSuccess ?? null;
      set({ open: true, reason });
      void run();
    },
    dismiss: () => {
      controller?.abort();
      controller = null;
      onSuccessCallback = null;
      const { reason } = get();
      set({ open: false, code: null });
      if (reason !== "playback") return;
      declineYoutubeSignIn();
      resumePlayback();
    },
    retry: () => void run(),
  };
});
