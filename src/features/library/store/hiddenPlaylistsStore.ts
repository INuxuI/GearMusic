import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { scopedStorage } from "@/features/social/accountScope";
import { isProtectedPlaylist } from "../lib/playlistProtection";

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
        set((state) => {
          if (isProtectedPlaylist(id) || state.hidden.includes(id)) return state;
          return { hidden: [...state.hidden, id] };
        }),
      unhide: (id) =>
        set((state) => ({
          hidden: state.hidden.filter((item) => item !== id),
        })),
    }),
    {
      name: "gearmusic_hidden_playlists_v1",
      // v0 hid playlists without confirmation and had no restore path. Clear
      // the list once so everything hidden by accident comes back; new hides
      // are confirmed and offer an undo.
      version: 1,
      migrate: () => ({ hidden: [] }) as unknown as HiddenPlaylistsState,
      storage: createJSONStorage(() => scopedStorage(localStorage)),
    },
  ),
);
