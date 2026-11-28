import { useMemo } from "react";
import type { Track } from "@/shared/types";
import {
  useLocalPlaylistsStore,
  type LocalPlaylist,
} from "../store/localPlaylistsStore";

export interface LibraryPlaylistSummary {
  id: string;
  title: string;
  description?: string;
  trackCount: number;
  coverUrl: string;
  coverUrls: string[];
  updatedAt: string;
  createdAt: string;
  revision: number;
}

export interface LibraryPlaylistDetail {
  id: string;
  title: string;
  description?: string;
  trackCount: number;
  coverUrl: string;
  coverUrls: string[];
  revision: number;
  tracks: Track[];
  durationMs?: number;
  partial?: boolean;
}

function coverUrls(tracks: Track[]): string[] {
  return [
    ...new Set(tracks.map((track) => track.coverUrl).filter(Boolean)),
  ].slice(0, 4);
}

function toSummary(playlist: LocalPlaylist): LibraryPlaylistSummary {
  const covers = coverUrls(playlist.tracks);
  const createdAt = new Date(playlist.createdAt).toISOString();
  return {
    id: playlist.id,
    title: playlist.title,
    description: playlist.description,
    trackCount: playlist.tracks.length,
    coverUrl: covers[0] ?? "",
    coverUrls: covers,
    updatedAt: createdAt,
    createdAt,
    revision: 1,
  };
}

function toDetail(playlist: LocalPlaylist): LibraryPlaylistDetail {
  const covers = coverUrls(playlist.tracks);
  return {
    id: playlist.id,
    title: playlist.title,
    description: playlist.description,
    trackCount: playlist.tracks.length,
    coverUrl: covers[0] ?? "",
    coverUrls: covers,
    revision: 1,
    tracks: playlist.tracks.map((track) => ({
      ...track,
      playlistItemId: track.playlistItemId ?? track.id,
    })),
    durationMs: playlist.tracks.reduce(
      (total, track) => total + (track.durationMs ?? 0),
      0,
    ),
  };
}

export function notifyLibraryChanged() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("library:changed"));
  }
}

/** Playlists now live on this device, scoped by account. */
export function evictPlaylistFromCache(id: string) {
  useLocalPlaylistsStore.getState().remove(id);
}

/** Synchronous access to the cached playlist list, for features that only need a title/cover. */
export function getCachedPlaylists(): LibraryPlaylistSummary[] {
  return useLocalPlaylistsStore.getState().playlists.map(toSummary);
}

export function usePlaylistsList() {
  const playlists = useLocalPlaylistsStore((state) => state.playlists);
  return useMemo(
    () => ({
      data: { playlists: playlists.map(toSummary), total: playlists.length },
      error: undefined as unknown,
      isLoading: false,
    }),
    [playlists],
  );
}

/** Force a fresh read (the store is local, so this only notifies listeners). */
export function refreshPlaylists(): Promise<void> {
  notifyLibraryChanged();
  return Promise.resolve();
}

export function usePlaylist(id: string | null) {
  const playlists = useLocalPlaylistsStore((state) => state.playlists);
  const playlist = id
    ? (playlists.find((item) => item.id === id) ?? null)
    : null;
  const data = useMemo(
    () => (playlist ? toDetail(playlist) : null),
    [playlist],
  );
  const error =
    id && !playlist
      ? Object.assign(new Error("Playlist not found"), { status: 404 })
      : undefined;

  return { data, isLoading: false, error };
}
