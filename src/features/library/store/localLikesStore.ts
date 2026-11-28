import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { scopedStorage } from "@/features/social/accountScope";
import type { Track } from "@/shared/types";

interface LocalLikesState {
  tracks: Track[];
  setLiked: (track: Track, liked: boolean) => void;
  replace: (tracks: Track[]) => void;
  isLiked: (trackId: string) => boolean;
  clear: () => void;
  rehydrate: () => Promise<void>;
}

/** Liked tracks kept on this device, scoped by account. */
export const useLocalLikesStore = create<LocalLikesState>()(
  persist(
    (set, get) => ({
      tracks: [],
      setLiked: (track, liked) =>
        set((state) => {
          const exists = state.tracks.some((item) => item.id === track.id);
          if (liked) {
            if (exists) {
              return {
                tracks: state.tracks.map((item) =>
                  item.id === track.id ? { ...item, ...track } : item,
                ),
              };
            }
            return { tracks: [track, ...state.tracks] };
          }
          if (!exists) return state;
          return {
            tracks: state.tracks.filter((item) => item.id !== track.id),
          };
        }),
      replace: (tracks) => set({ tracks }),
      isLiked: (trackId) =>
        get().tracks.some((track) => track.id === trackId),
      clear: () => set({ tracks: [] }),
      rehydrate: async () => {
        await useLocalLikesStore.persist.rehydrate();
      },
    }),
    {
      name: "liner_local_likes_v1",
      storage: createJSONStorage(() => scopedStorage(localStorage)),
      partialize: (state) => ({ tracks: state.tracks }),
    },
  ),
);
