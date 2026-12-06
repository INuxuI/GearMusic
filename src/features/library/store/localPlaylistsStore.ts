import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { scopedStorage } from "@/features/social/accountScope";
import type { Track } from "@/shared/types";

export interface LocalPlaylist {
  id: string;
  title: string;
  description?: string;
  tracks: Track[];
  createdAt: number;
}

interface LocalPlaylistsState {
  playlists: LocalPlaylist[];
  create: (
    title: string,
    tracks: Track[],
    description?: string,
  ) => LocalPlaylist;
  update: (id: string, patch: { title?: string; description?: string }) => void;
  remove: (id: string) => void;
  addTracks: (id: string, tracks: Track[]) => void;
  removeTrack: (id: string, trackId: string) => void;
  reorderTracks: (
    id: string,
    trackId: string,
    beforeTrackId: string | null,
  ) => void;
  rehydrate: () => Promise<void>;
}

/** Playlists kept on device when no GearMusic account is signed in. */
export const useLocalPlaylistsStore = create<LocalPlaylistsState>()(
  persist(
    (set) => ({
      playlists: [],
      create: (title, tracks, description) => {
        const playlist: LocalPlaylist = {
          id: `local:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
          title,
          ...(description ? { description } : {}),
          tracks,
          createdAt: Date.now(),
        };
        set((state) => ({ playlists: [playlist, ...state.playlists] }));
        return playlist;
      },
      update: (id, patch) =>
        set((state) => ({
          playlists: state.playlists.map((playlist) =>
            playlist.id === id
              ? {
                  ...playlist,
                  ...(patch.title !== undefined ? { title: patch.title } : {}),
                  ...(patch.description !== undefined
                    ? { description: patch.description || undefined }
                    : {}),
                }
              : playlist,
          ),
        })),
      remove: (id) =>
        set((state) => ({
          playlists: state.playlists.filter((playlist) => playlist.id !== id),
        })),
      addTracks: (id, tracks) =>
        set((state) => ({
          playlists: state.playlists.map((playlist) =>
            playlist.id === id
              ? { ...playlist, tracks: [...playlist.tracks, ...tracks] }
              : playlist,
          ),
        })),
      removeTrack: (id, trackId) =>
        set((state) => ({
          playlists: state.playlists.map((playlist) =>
            playlist.id === id
              ? {
                  ...playlist,
                  tracks: playlist.tracks.filter(
                    (track) =>
                      track.id !== trackId && track.playlistItemId !== trackId,
                  ),
                }
              : playlist,
          ),
        })),
      reorderTracks: (id, trackId, beforeTrackId) =>
        set((state) => ({
          playlists: state.playlists.map((playlist) => {
            if (playlist.id !== id) return playlist;
            const moving = playlist.tracks.find(
              (track) =>
                track.id === trackId || track.playlistItemId === trackId,
            );
            if (!moving) return playlist;
            const rest = playlist.tracks.filter((track) => track !== moving);
            const index = beforeTrackId
              ? rest.findIndex(
                  (track) =>
                    track.id === beforeTrackId ||
                    track.playlistItemId === beforeTrackId,
                )
              : -1;
            const next = [...rest];
            next.splice(index < 0 ? next.length : index, 0, moving);
            return { ...playlist, tracks: next };
          }),
        })),
      rehydrate: async () => {
        await useLocalPlaylistsStore.persist.rehydrate();
      },
    }),
    {
      name: "gearmusic_local_playlists_v1",
      storage: createJSONStorage(() => scopedStorage(localStorage)),
    },
  ),
);
