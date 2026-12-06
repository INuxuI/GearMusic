import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { scopedStorage } from "@/features/social/accountScope";

export type LocalFavoriteType = "album" | "artist" | "playlist";

export interface LocalFavorite {
  id: string;
  type: LocalFavoriteType;
  title: string;
  coverUrl: string;
  subtitle?: string;
  trackCount?: number;
  savedAt: string;
}

export interface LocalFavoriteInput {
  id: string;
  type: LocalFavoriteType;
  title: string;
  coverUrl?: string;
  subtitle?: string;
  trackCount?: number;
}

interface LocalFavoritesState {
  items: LocalFavorite[];
  save: (input: LocalFavoriteInput) => void;
  remove: (type: LocalFavoriteType, id: string) => void;
  isSaved: (type: LocalFavoriteType, id: string) => boolean;
  clear: () => void;
  rehydrate: () => Promise<void>;
}

const sameFavorite = (
  item: LocalFavorite,
  type: LocalFavoriteType,
  id: string,
) => item.type === type && item.id === id;

/**
 * Saved albums / artists / playlists kept on this device, scoped by account.
 *
 * The server library endpoints are not reachable without a GearMusic account
 * session, and the app only signs in through Supabase, so these collections
 * are stored locally and merged into the library views.
 */
export const useLocalFavoritesStore = create<LocalFavoritesState>()(
  persist(
    (set, get) => ({
      items: [],
      save: (input) =>
        set((state) => {
          const exists = state.items.some((item) =>
            sameFavorite(item, input.type, input.id),
          );
          const savedAt = exists
            ? state.items.find((item) =>
                sameFavorite(item, input.type, input.id),
              )!.savedAt
            : new Date().toISOString();
          const next: LocalFavorite = {
            id: input.id,
            type: input.type,
            title: input.title,
            coverUrl: input.coverUrl ?? "",
            ...(input.subtitle ? { subtitle: input.subtitle } : {}),
            ...(input.trackCount ? { trackCount: input.trackCount } : {}),
            savedAt,
          };
          return {
            items: exists
              ? state.items.map((item) =>
                  sameFavorite(item, input.type, input.id) ? next : item,
                )
              : [next, ...state.items],
          };
        }),
      remove: (type, id) =>
        set((state) => ({
          items: state.items.filter((item) => !sameFavorite(item, type, id)),
        })),
      isSaved: (type, id) =>
        get().items.some((item) => sameFavorite(item, type, id)),
      clear: () => set({ items: [] }),
      rehydrate: async () => {
        await useLocalFavoritesStore.persist.rehydrate();
      },
    }),
    {
      name: "gearmusic_local_favorites_v1",
      storage: createJSONStorage(() => scopedStorage(localStorage)),
      partialize: (state) => ({ items: state.items }),
    },
  ),
);
