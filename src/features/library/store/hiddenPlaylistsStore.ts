import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { scopedStorage } from "@/features/social/accountScope";

interface HiddenPlaylistsState {
  hidden: string[];
  hide: (id: string) => void;
  unhide: (id: string) => void;
}

/** Locally removed playlists (hidden from the home feed and sidebar sources). */
export const useHiddenPlaylistsStore = create<HiddenPlaylistsState>()(
  persist(
    (set) => ({
      hidden: [],
      hide: (id) =>
        set((state) =>
          state.hidden.includes(id) ? state : { hidden: [...state.hidden, id] },
        ),
      unhide: (id) =>
        set((state) => ({
          hidden: state.hidden.filter((item) => item !== id),
        })),
    }),
    {
      name: "liner_hidden_playlists_v1",
      storage: createJSONStorage(() => scopedStorage(localStorage)),
    },
  ),
);
