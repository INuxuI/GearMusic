import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

interface LyricsVisibilityState {
  visible: boolean;
  toggle: () => void;
  setVisible: (visible: boolean) => void;
}

/** User choice for showing synced lyrics in the full-screen player. */
export const useLyricsVisibilityStore = create<LyricsVisibilityState>()(
  persist(
    (set) => ({
      visible: true,
      toggle: () => set((state) => ({ visible: !state.visible })),
      setVisible: (visible) => set({ visible }),
    }),
    {
      name: "gearmusic_lyrics_visible",
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({ visible: state.visible }),
    },
  ),
);
