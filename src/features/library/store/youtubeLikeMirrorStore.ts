import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { debouncedStorage } from "@/shared/utils/storage";

import { trackSignature } from "./likedOrderStore";

export interface LocalYoutubeEntry {
  trackId: string;
  title: string;
  artist: string;
  coverUrl: string;
  durationMs: number;
  videoId: string | null;
  addedAt: number;
}

interface YoutubeLikeMirrorState {
  /** YouTube playlist chosen as the like destination. */
  targetPlaylistId: string | null;
  /** Entries that could not be synced to YouTube, kept on this device only. */
  entries: Record<string, LocalYoutubeEntry[]>;
  /** Synced tracks the user removed from a playlist — hidden on this device. */
  hidden: Record<string, string[]>;
  setTarget: (playlistId: string | null) => void;
  addLocal: (playlistId: string, entry: LocalYoutubeEntry) => void;
  removeLocal: (playlistId: string, trackId: string) => void;
  hideTrack: (playlistId: string, trackId: string) => void;
}

export function localEntryKey(entry: {
  title: string;
  artist: string;
  videoId: string | null;
}): string {
  return (
    (entry.videoId ? `yt:${entry.videoId}` : "") ||
    trackSignature(entry.title, entry.artist) ||
    entry.title
  );
}

export const useYoutubeLikeMirrorStore = create<YoutubeLikeMirrorState>()(
  persist(
    (set) => ({
      targetPlaylistId: null,
      entries: {},
      hidden: {},
      setTarget: (targetPlaylistId) => set({ targetPlaylistId }),
      addLocal: (playlistId, entry) =>
        set((state) => {
          const current = state.entries[playlistId] ?? [];
          const key = localEntryKey(entry);
          if (current.some((item) => localEntryKey(item) === key)) {
            return state;
          }
          return {
            entries: {
              ...state.entries,
              [playlistId]: [entry, ...current],
            },
          };
        }),
      removeLocal: (playlistId, trackId) =>
        set((state) => ({
          entries: {
            ...state.entries,
            [playlistId]: (state.entries[playlistId] ?? []).filter(
              (item) => item.trackId !== trackId,
            ),
          },
        })),
      hideTrack: (playlistId, trackId) =>
        set((state) => {
          const current = state.hidden[playlistId] ?? [];
          if (current.includes(trackId)) return state;
          return {
            hidden: { ...state.hidden, [playlistId]: [...current, trackId] },
          };
        }),
    }),
    {
      name: "gearmusic_youtube_like_mirror_v1",
      storage: createJSONStorage(() => debouncedStorage),
      partialize: (state) => ({
        targetPlaylistId: state.targetPlaylistId,
        entries: state.entries,
        hidden: state.hidden,
      }),
    },
  ),
);
