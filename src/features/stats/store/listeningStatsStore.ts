import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { registerSignOutTask } from "@/shared/api";
import { debouncedStorage } from "@/shared/utils/storage";
import { scopedStorage, getAccountId } from "@/features/social/accountScope";
import { resolvePlaylistDisplay } from "../lib/resolvePlaylist";
import type { PinnedItem } from "@/features/social/types";
import type { Track } from "@/shared/types";

export interface ListeningEvent {
  trackId: string;
  title: string;
  artist: string;
  coverUrl: string;
  listenedMs: number;
  durationMs?: number;
  context?: { type: string; id?: string };
  completed?: boolean;
}

export interface PlaylistListeningStat {
  id: string;
  title: string;
  coverUrl: string;
  listenedMs: number;
  plays: number;
  lastPlayedAt?: number;
}

export interface TrackListeningStat {
  id: string;
  title: string;
  artist: string;
  coverUrl: string;
  listenedMs: number;
  plays: number;
  durationMs?: number;
  lastPlayedAt?: number;
}

export interface TrackTouch {
  id: string;
  title: string;
  artist: string;
  coverUrl?: string;
  durationMs?: number;
}

export interface ListeningStatsState {
  accountId: string | null;
  enabled: boolean;
  totalMs: number;
  totalPlays: number;
  playlists: Record<string, PlaylistListeningStat>;
  tracks: Record<string, TrackListeningStat>;
  /** Plays per track id per local day key (`YYYY-MM-DD`). */
  trackDaily: Record<string, Record<string, number>>;
  daily: Record<string, number>;
  pinned: PinnedItem[];
  firstListenedAt: number | null;
  lastListenedAt: number | null;
  setEnabled: (enabled: boolean) => void;
  setPinned: (pinned: PinnedItem[]) => void;
  record: (accountId: string, event: ListeningEvent) => void;
  /** Marks a track as the most recently played without touching its counters. */
  touchTrack: (accountId: string, track: TrackTouch) => void;
  clear: () => void;
  replaceRemote: (data: {
    tracks: Record<string, TrackListeningStat>;
    playlists: Record<string, PlaylistListeningStat>;
    totalMs: number;
    totalPlays: number;
    daily: Record<string, number>;
    trackDaily?: Record<string, Record<string, number>>;
    pinned?: PinnedItem[] | PinnedItem | null;
  }) => void;
}

/** Old profiles stored a single pinned item; always expose a 2-slot list. */
export function normalizePinned(value: unknown): PinnedItem[] {
  const items = Array.isArray(value) ? value : value ? [value] : [];
  return items
    .filter((item): item is PinnedItem => {
      if (!item || typeof item !== "object") return false;
      const candidate = item as PinnedItem;
      return (
        typeof candidate.title === "string" &&
        (candidate.kind === "track" || candidate.kind === "playlist")
      );
    })
    .slice(0, 2);
}

const STORAGE_KEY = "gearmusic_listening_stats_v1";
const MIN_RECORDED_MS = 1000;

function dayKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

const EMPTY = {
  accountId: null as string | null,
  totalMs: 0,
  totalPlays: 0,
  playlists: {} as Record<string, PlaylistListeningStat>,
  tracks: {} as Record<string, TrackListeningStat>,
  trackDaily: {} as Record<string, Record<string, number>>,
  daily: {} as Record<string, number>,
  pinned: [] as PinnedItem[],
  firstListenedAt: null as number | null,
  lastListenedAt: null as number | null,
};

export const useListeningStatsStore = create<ListeningStatsState>()(
  persist(
    (set) => ({
      ...EMPTY,
      enabled: true,
      setEnabled: (enabled) => set({ enabled }),
      setPinned: (pinned) => set({ pinned: pinned.slice(0, 2) }),
      record: (accountId, event) =>
        set((state) => {
          if (!state.enabled || event.listenedMs < MIN_RECORDED_MS)
            return state;
          if (state.accountId && state.accountId !== accountId) {
            return { ...EMPTY, accountId, enabled: state.enabled };
          }

          const now = Date.now();
          const context = event.context;
          const isPlaylist =
            context?.type === "playlist" && Boolean(context.id);
          const playlistId = isPlaylist
            ? `playlist:${context!.id}`
            : `context:${context?.type ?? "direct"}`;
          const resolved =
            isPlaylist && context?.id
              ? resolvePlaylistDisplay(context.id)
              : null;
          const playlistTitle = resolved?.title ?? "__unknown__";
          const playlistCover = resolved?.coverUrl ?? "";

          const prevPlaylist = state.playlists[playlistId];
          const prevTrack = state.tracks[event.trackId];
          const today = dayKey(new Date(now));
          const prevTrackDays = state.trackDaily?.[event.trackId];

          return {
            accountId,
            totalMs: state.totalMs + event.listenedMs,
            totalPlays: state.totalPlays + 1,
            firstListenedAt: state.firstListenedAt ?? now,
            lastListenedAt: now,
            daily: {
              ...state.daily,
              [today]: (state.daily[today] ?? 0) + event.listenedMs,
            },
            trackDaily: {
              ...state.trackDaily,
              [event.trackId]: {
                ...prevTrackDays,
                [today]: (prevTrackDays?.[today] ?? 0) + 1,
              },
            },
            playlists: {
              ...state.playlists,
              [playlistId]: {
                id: playlistId,
                title: playlistTitle,
                coverUrl: playlistCover || prevPlaylist?.coverUrl || "",
                listenedMs: (prevPlaylist?.listenedMs ?? 0) + event.listenedMs,
                plays: (prevPlaylist?.plays ?? 0) + 1,
                lastPlayedAt: now,
              },
            },
            tracks: {
              ...state.tracks,
              [event.trackId]: {
                id: event.trackId,
                title: event.title,
                artist: event.artist,
                coverUrl: event.coverUrl || prevTrack?.coverUrl || "",
                listenedMs: (prevTrack?.listenedMs ?? 0) + event.listenedMs,
                plays: (prevTrack?.plays ?? 0) + 1,
                durationMs: event.durationMs ?? prevTrack?.durationMs,
                lastPlayedAt: now,
              },
            },
          };
        }),
      touchTrack: (accountId, track) =>
        set((state) => {
          if (!state.enabled) return state;
          if (state.accountId && state.accountId !== accountId) return state;
          const prev = state.tracks[track.id];
          let latest = 0;
          for (const stat of Object.values(state.tracks)) {
            if ((stat.lastPlayedAt ?? 0) > latest) latest = stat.lastPlayedAt ?? 0;
          }
          return {
            accountId,
            tracks: {
              ...state.tracks,
              [track.id]: {
                id: track.id,
                title: track.title,
                artist: track.artist,
                coverUrl: track.coverUrl || prev?.coverUrl || "",
                listenedMs: prev?.listenedMs ?? 0,
                plays: prev?.plays ?? 0,
                durationMs: track.durationMs ?? prev?.durationMs,
                lastPlayedAt: Math.max(Date.now(), latest + 1),
              },
            },
          };
        }),
      clear: () => set({ ...EMPTY }),
      replaceRemote: (data) =>
        set({
          ...data,
          trackDaily: data.trackDaily ?? {},
          pinned: normalizePinned(data.pinned),
          accountId: getAccountId(),
          firstListenedAt: null,
          lastListenedAt: Date.now(),
        }),
    }),
    {
      name: STORAGE_KEY,
      storage: createJSONStorage(() => scopedStorage(debouncedStorage)),
      partialize: (state) => ({
        accountId: state.accountId,
        enabled: state.enabled,
        totalMs: state.totalMs,
        totalPlays: state.totalPlays,
        playlists: state.playlists,
        tracks: state.tracks,
        trackDaily: state.trackDaily,
        daily: state.daily,
        pinned: state.pinned,
        firstListenedAt: state.firstListenedAt,
        lastListenedAt: state.lastListenedAt,
      }),
      merge: (persisted, current) => {
        const state = persisted as Partial<ListeningStatsState>;
        return {
          ...current,
          ...state,
          trackDaily: state.trackDaily ?? {},
          pinned: normalizePinned(state.pinned),
        };
      },
    },
  ),
);

/** Called by the playback telemetry tracker when a track segment is flushed. */
export function recordListening(event: ListeningEvent) {
  if (!useListeningStatsStore.getState().enabled) return;
  useListeningStatsStore.getState().record(getAccountId(), event);
}

/** Promotes a track as soon as playback starts so Recently listened stays in sync. */
export function markTrackRecent(track: Track) {
  const artist = track.artistList?.length
    ? track.artistList.map((entry) => entry.name).join(", ")
    : track.artists;
  useListeningStatsStore.getState().touchTrack(getAccountId(), {
    id: track.id,
    title: track.title,
    artist,
    coverUrl: track.coverUrl,
    durationMs: track.durationMs,
  });
}

if (typeof window !== "undefined") {
  registerSignOutTask(async () => {
    useListeningStatsStore.getState().clear();
  });

  window.addEventListener("auth:changed", () => {
    const accountId = getAccountId();
    if (useListeningStatsStore.getState().accountId !== accountId) {
      useListeningStatsStore.getState().clear();
    }
  });
}
