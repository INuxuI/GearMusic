import { useCallback, useState } from "react";
import { api, toClientTrack } from "@/shared/api";
import { gearmusicDb } from "@/shared/storage";
import type { Track } from "@/shared/types";
import { notifyLibraryChanged, evictPlaylistFromCache } from "./usePlaylists";
import { setTrackLiked, toggleTrackLike } from "./useLikedTracks";
import {
  useLocalPlaylistsStore,
  type LocalPlaylist,
} from "../store/localPlaylistsStore";
import { useLocalFavoritesStore } from "../store/localFavoritesStore";
import { isProtectedPlaylist } from "../lib/playlistProtection";

type Options = {
  onSuccess?: (...args: any[]) => void;
  onError?: (error: unknown) => void;
  onSettled?: () => void;
};

function snapshotText(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function snapshotCoverUrl(
  snapshot?: Record<string, unknown>,
): string | undefined {
  const cover = snapshot?.cover;
  if (!cover || typeof cover !== "object") return undefined;
  return snapshotText((cover as { url?: unknown }).url);
}

function useMutation<T, R = unknown>(action: (input: T) => Promise<R>) {
  const [isPending, setIsPending] = useState(false);
  const mutateAsync = useCallback(
    async (input: T): Promise<R> => {
      setIsPending(true);
      try {
        const result = await action(input);
        notifyLibraryChanged();
        return result;
      } finally {
        setIsPending(false);
      }
    },
    [action],
  );
  const mutate = useCallback(
    (input: T, options?: Options) => {
      void mutateAsync(input)
        .then((value) => options?.onSuccess?.(value))
        .catch((error) => options?.onError?.(error))
        .finally(() => options?.onSettled?.());
    },
    [mutateAsync],
  );
  return { mutate, mutateAsync, isPending };
}

function findLocalPlaylist(playlistId: string): LocalPlaylist | undefined {
  return useLocalPlaylistsStore
    .getState()
    .playlists.find((playlist) => playlist.id === playlistId);
}

async function resolveTrack(trackId: string, track?: Track): Promise<Track> {
  if (track) return track;
  try {
    const cached = await gearmusicDb.getTrack(trackId);
    if (cached) {
      return {
        id: cached.id,
        title: cached.title,
        artists: cached.artists,
        artistId: cached.artistId,
        artistList: cached.artistList,
        coverUrl: cached.coverUrl ?? "",
        durationMs: cached.durationMs,
        playCount: 0,
        ...(cached.albumId || cached.albumTitle
          ? {
              album: {
                id: cached.albumId ?? "",
                title: cached.albumTitle ?? "",
              },
            }
          : {}),
      };
    }
  } catch {}

  try {
    const details = await api.getTrack(trackId);
    if (details?.id) return toClientTrack(details);
  } catch {}

  return {
    id: trackId,
    title: "",
    artists: "",
    coverUrl: "",
    durationMs: 0,
    playCount: 0,
  };
}

export function useAddPlaylistTracks() {
  return useMutation(
    async ({
      playlistId,
      trackId,
      track,
    }: {
      playlistId: string;
      trackId: string;
      track?: Track;
    }) => {
      const playlist = findLocalPlaylist(playlistId);
      if (playlist) {
        const alreadyThere = playlist.tracks.some(
          (item) => item.id === trackId,
        );
        if (alreadyThere) {
          throw Object.assign(new Error("Track already in playlist"), {
            status: 409,
          });
        }
        const resolved = await resolveTrack(trackId, track);
        useLocalPlaylistsStore.getState().addTracks(playlistId, [resolved]);
        return;
      }
      return api.addPlaylistTrack(playlistId, trackId);
    },
  );
}

export function useRemovePlaylistTracks() {
  return useMutation(
    async ({ playlistId, itemId }: { playlistId: string; itemId: string }) => {
      if (findLocalPlaylist(playlistId)) {
        useLocalPlaylistsStore.getState().removeTrack(playlistId, itemId);
        return;
      }
      return api.removePlaylistItem(playlistId, itemId);
    },
  );
}

export function useReorderPlaylistTracks() {
  return useMutation(
    async ({
      playlistId,
      itemId,
      beforeItemId,
    }: {
      playlistId: string;
      itemId: string;
      beforeItemId: string | null;
      revision: number;
    }) => {
      if (findLocalPlaylist(playlistId)) {
        useLocalPlaylistsStore
          .getState()
          .reorderTracks(playlistId, itemId, beforeItemId);
        return;
      }
      return api.movePlaylistItem(playlistId, itemId, beforeItemId, 1);
    },
  );
}

export function useCreatePlaylist() {
  return useMutation(
    ({
      title,
      description,
      tracks,
    }: {
      title: string;
      description?: string;
      tracks?: Track[];
    }): Promise<LocalPlaylist> =>
      Promise.resolve(
        useLocalPlaylistsStore
          .getState()
          .create(title, tracks ?? [], description),
      ),
  );
}

export function useDeletePlaylist() {
  return useMutation(async ({ playlistId }: { playlistId: string }) => {
    if (isProtectedPlaylist(playlistId)) return;
    evictPlaylistFromCache(playlistId);
    if (playlistId.startsWith("local:")) return;
    await api.deletePlaylist(playlistId).catch(() => {});
  });
}

export function useSaveExternalItem() {
  return useMutation(
    ({
      type,
      id,
      snapshot,
    }: {
      type: "album" | "artist" | "playlist";
      id: string;
      snapshot?: Record<string, unknown>;
    }) => {
      const title =
        snapshotText(snapshot?.title) ?? snapshotText(snapshot?.name) ?? id;
      const coverUrl = snapshotCoverUrl(snapshot);
      const trackCount =
        typeof snapshot?.trackCount === "number"
          ? snapshot.trackCount
          : undefined;

      useLocalFavoritesStore.getState().save({
        id,
        type,
        title,
        ...(coverUrl ? { coverUrl } : {}),
        ...(trackCount ? { trackCount } : {}),
      });

      // The server collection routes need a GearMusic account session, which
      // the app does not create today. Keep the sync attempt best-effort so
      // the local save always succeeds.
      void api
        .saveCollection(
          `${type}s` as "albums" | "artists" | "playlists",
          id,
          snapshot,
        )
        .catch(() => {});
      return Promise.resolve();
    },
  );
}

export function useRemoveExternalItem() {
  return useMutation(
    async ({
      type,
      id,
      isOwned,
    }: {
      type: "album" | "artist" | "playlist";
      id: string;
      isOwned?: boolean;
    }) => {
      if (type === "playlist") {
        if (isProtectedPlaylist(id)) return;
        evictPlaylistFromCache(id);
        if (id.startsWith("local:")) {
          useLocalFavoritesStore.getState().remove("playlist", id);
          return;
        }
        if (isOwned === false) {
          useLocalFavoritesStore.getState().remove("playlist", id);
          await api.removeCollection("playlists", id).catch(() => {});
          return;
        }
        try {
          const res = await api.deletePlaylist(id);
          useLocalFavoritesStore.getState().remove("playlist", id);
          // purge any saved collection reference in case it was both created and saved
          await api.removeCollection("playlists", id).catch(() => {});
          return res;
        } catch (err: unknown) {
          if (isOwned === true) {
            throw err;
          }
          useLocalFavoritesStore.getState().remove("playlist", id);
          // fall back to removing from saved collections if playlist was not owned
          return api.removeCollection("playlists", id).catch(() => {});
        }
      }
      useLocalFavoritesStore.getState().remove(type, id);
      await api
        .removeCollection(`${type}s` as "albums" | "artists", id)
        .catch(() => {});
    },
  );
}

type TrackMutationInput =
  string | { trackId: string; track?: Track; [key: string]: unknown };

const trackIdFrom = (input: TrackMutationInput) =>
  typeof input === "string" ? input : input.trackId;
const trackFrom = (input: TrackMutationInput): Track | undefined =>
  typeof input === "string" ? undefined : input.track;

function useTrackLikeMutation(liked: boolean) {
  const mutateAsync = useCallback(
    (input: TrackMutationInput) =>
      setTrackLiked(trackIdFrom(input), liked, trackFrom(input)),
    [liked],
  );
  const mutate = useCallback(
    (input: TrackMutationInput, options?: Options) => {
      void mutateAsync(input)
        .then((value) => options?.onSuccess?.(value))
        .catch((error) => options?.onError?.(error))
        .finally(() => options?.onSettled?.());
    },
    [mutateAsync],
  );
  return { mutate, mutateAsync, isPending: false };
}

export function useLikeTrack() {
  return useTrackLikeMutation(true);
}

export function useUnlikeTrack() {
  return useTrackLikeMutation(false);
}

export function useToggleTrackLike() {
  return useCallback(
    (
      input: string | Track,
      options?: {
        onSuccess?: (liked: boolean) => void;
        onError?: (error: unknown) => void;
      },
    ): boolean => {
      const trackId = typeof input === "string" ? input : input.id;
      const track = typeof input === "string" ? undefined : input;
      const { liked, settled } = toggleTrackLike(trackId, track);
      settled.then(
        () => options?.onSuccess?.(liked),
        (error) => options?.onError?.(error),
      );
      return liked;
    },
    [],
  );
}
