import { create } from "zustand";

interface YoutubeSyncPromptState {
  open: boolean;
  show: () => void;
  close: () => void;
}

/**
 * One-shot onboarding prompt shown after a successful sign-in/sign-up when no
 * YouTube account is connected yet. Kept separate from the device-code notice:
 * this only asks whether the user wants to sync, the notice handles the login.
 */
export const useYoutubeSyncPromptStore = create<YoutubeSyncPromptState>(
  (set) => ({
    open: false,
    show: () => set({ open: true }),
    close: () => set({ open: false }),
  }),
);
