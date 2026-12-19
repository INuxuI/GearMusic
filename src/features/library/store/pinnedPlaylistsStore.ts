import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { debouncedStorage } from "@/shared/utils/storage";
import { scopedStorage } from "@/features/social/accountScope";

/** A small snapshot so the sidebar can render the shortcut without waiting for the library. */
export interface PinnedPlaylist {
  id: string;
  title: string;
  coverUrl: string;
  coverUrls: string[];
  href: string;
  pinnedAt: number;
}

export type PinnedPlaylistInput = Omit<PinnedPlaylist, "pinnedAt">;

export interface PinnedPlaylistsState {
  items: PinnedPlaylist[];
  pin: (playlist: PinnedPlaylistInput) => void;
  unpin: (id: string) => void;
  togglePin: (playlist: PinnedPlaylistInput) => void;
}

const PINNED_PLAYLISTS_STORAGE_KEY = "gearmusic_pinned_playlists_v1";

export function toPinnedPlaylist(input: {
  id: string;
  title: string;
  coverUrl?: string;
  coverUrls?: string[];
  href: string;
}): PinnedPlaylistInput {
  const coverUrls =
    input.coverUrls && input.coverUrls.length > 0
      ? input.coverUrls
      : input.coverUrl
        ? [input.coverUrl]
        : [];

  return {
    id: input.id,
    title: input.title,
    coverUrl: input.coverUrl ?? coverUrls[0] ?? "",
    coverUrls,
    href: input.href,
  };
}

export const usePinnedPlaylistsStore = create<PinnedPlaylistsState>()(
  persist(
    (set, get) => ({
      items: [],
      pin: (playlist) =>
        set((state) => ({
          items: state.items.some((item) => item.id === playlist.id)
            ? state.items
            : [...state.items, { ...playlist, pinnedAt: Date.now() }],
        })),
      unpin: (id) =>
        set((state) => ({
          items: state.items.filter((item) => item.id !== id),
        })),
      togglePin: (playlist) => {
        if (get().items.some((item) => item.id === playlist.id)) {
          get().unpin(playlist.id);
        } else {
          get().pin(playlist);
        }
      },
    }),
    {
      name: PINNED_PLAYLISTS_STORAGE_KEY,
      storage: createJSONStorage(() => scopedStorage(debouncedStorage)),
      partialize: (state) => ({
        items: state.items,
      }),
    },
  ),
);
