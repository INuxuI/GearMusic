import { useEffect, useSyncExternalStore } from "react";
import { api, toClientTrack } from "@/shared/api";
import { gearmusicDb } from "@/shared/storage";
import { showToast } from "@/shared/ui";
import { createTranslatorSync, getStoredLocale } from "@/languages";
import {
  mirrorLikeToYoutube,
  unmirrorLikeToYoutube,
} from "../lib/mirrorLikeToYoutube";
import { notifyLibraryChanged } from "./usePlaylists";
import { useLocalLikesStore } from "../store/localLikesStore";
import { useLikedOrderStore } from "../store/likedOrderStore";
import type { Track } from "@/shared/types";

type LikedData = { tracks: Track[]; total: number };
const EMPTY: LikedData = { tracks: [], total: 0 };

const optimisticOverrides = new Map<string, boolean>();
const optimisticTracks = new Map<string, Track>();
const mutationTokens = new Map<string, symbol>();
const pendingMutations = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();

let view = {
  data: EMPTY,
  isLoading: false,
  error: false as unknown,
};

function buildView(): typeof view {
  const base = useLocalLikesStore.getState().tracks;
  if (optimisticOverrides.size === 0) {
    return {
      data: { tracks: base, total: base.length },
      isLoading: false,
      error: false,
    };
  }

  let tracks = base.filter(
    (track) => optimisticOverrides.get(track.id) !== false,
  );
  for (const [id, liked] of optimisticOverrides) {
    if (liked && !tracks.some((track) => track.id === id)) {
      const known =
        optimisticTracks.get(id) ?? base.find((track) => track.id === id);
      if (known) tracks = [known, ...tracks];
    }
  }
  return {
    data: { tracks, total: tracks.length },
    isLoading: false,
    error: false,
  };
}

function emit() {
  view = buildView();
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function snapshot() {
  return view;
}

const SERVER_SNAPSHOT = {
  data: EMPTY,
  isLoading: false,
  error: false as unknown,
};

function cachedRecordToTrack(record: {
  id: string;
  title: string;
  artists: string;
  artistId?: string;
  artistList?: { id?: string; name: string }[];
  albumTitle?: string;
  albumId?: string;
  coverUrl?: string;
  durationMs: number;
}): Track {
  return {
    id: record.id,
    title: record.title,
    artists: record.artists,
    artistId: record.artistId,
    artistList: record.artistList,
    coverUrl: record.coverUrl ?? "",
    durationMs: record.durationMs,
    playCount: 0,
    ...(record.albumId || record.albumTitle
      ? {
          album: {
            id: record.albumId ?? "",
            title: record.albumTitle ?? "",
          },
        }
      : {}),
  };
}

function placeholderTrack(trackId: string): Track {
  return {
    id: trackId,
    title: "",
    artists: "",
    coverUrl: "",
    durationMs: 0,
    playCount: 0,
  };
}

async function resolveTrack(
  trackId: string,
  provided?: Track,
): Promise<Track | null> {
  if (provided) return provided;
  const known = useLocalLikesStore
    .getState()
    .tracks.find((track) => track.id === trackId);
  if (known) return known;

  try {
    const cached = await gearmusicDb.getTrack(trackId);
    if (cached) return cachedRecordToTrack(cached);
  } catch {}

  try {
    const details = await api.getTrack(trackId);
    if (details?.id) return toClientTrack(details);
  } catch {}

  return null;
}

export function isTrackLikedNow(trackId: string): boolean {
  const override = optimisticOverrides.get(trackId);
  if (override !== undefined) return override;
  return useLocalLikesStore
    .getState()
    .tracks.some((track) => track.id === trackId);
}

function showMirrorResult(trackId: string) {
  void mirrorLikeToYoutube(trackId).then((result) => {
    const t = createTranslatorSync(getStoredLocale());
    if (result.status === "synced") {
      showToast(t("player.youtube_synced"), "checkmark");
    } else if (result.status === "local") {
      showToast(
        result.error
          ? t("player.youtube_add_failed")
          : t("player.youtube_local_only"),
        "info",
        { description: result.error || result.title },
      );
    } else if (result.status === "duplicate") {
      showToast(t("player.youtube_duplicate"), "info", {
        description: result.title,
      });
    } else if (result.status === "no_target") {
      showToast(t("player.youtube_no_target"), "info");
    }
  });
}

/**
 * Likes live on this device, scoped by account. `track` is optional so older
 * callers can keep passing an id; metadata is then resolved from the local
 * cache or the public catalog.
 */
export function setTrackLiked(
  trackId: string,
  liked: boolean,
  track?: Track,
): Promise<void> {
  if (!trackId) return Promise.resolve();
  const token = Symbol(trackId);
  mutationTokens.set(trackId, token);
  optimisticOverrides.set(trackId, liked);
  if (track) optimisticTracks.set(trackId, track);
  emit();

  const isStale = () => mutationTokens.get(trackId) !== token;

  const run = async () => {
    try {
      // A newer toggle owns this track: applying this one would only add an
      // obsolete mirror call that a newer unmirror could race.
      if (isStale()) return;
      if (liked) {
        const resolved =
          (await resolveTrack(trackId, track)) ?? placeholderTrack(trackId);
        if (isStale()) return;
        useLocalLikesStore.getState().setLiked(resolved, true);
      } else {
        const existing =
          track ??
          useLocalLikesStore
            .getState()
            .tracks.find((item) => item.id === trackId) ??
          placeholderTrack(trackId);
        useLocalLikesStore.getState().setLiked(existing, false);
      }
    } finally {
      // A newer toggle for the same track owns the optimistic state now.
      if (mutationTokens.get(trackId) === token) {
        mutationTokens.delete(trackId);
        optimisticOverrides.delete(trackId);
        optimisticTracks.delete(trackId);
        emit();
      }
    }

    notifyLibraryChanged();
    if (liked) showMirrorResult(trackId);
    else void unmirrorLikeToYoutube(trackId);
  };

  // Serialize mutations per track so a slow metadata lookup cannot undo a
  // later toggle.
  const previous = pendingMutations.get(trackId) ?? Promise.resolve();
  const settled = previous.catch(() => {}).then(run);
  pendingMutations.set(trackId, settled);
  const cleanup = () => {
    if (pendingMutations.get(trackId) === settled) {
      pendingMutations.delete(trackId);
    }
  };
  settled.then(cleanup, cleanup);
  return settled;
}

export function toggleTrackLike(
  trackId: string,
  track?: Track,
): {
  liked: boolean;
  settled: Promise<void>;
} {
  const liked = !isTrackLikedNow(trackId);
  return { liked, settled: setTrackLiked(trackId, liked, track) };
}

export async function loadLikedTracks(): Promise<void> {
  try {
    await useLocalLikesStore.persist.rehydrate();
  } catch {}
  emit();
}

export function reloadLikedTracks(): Promise<void> {
  return loadLikedTracks();
}

export function applyOptimisticLike(trackId: string): () => void {
  const prev = optimisticOverrides.get(trackId);
  optimisticOverrides.set(trackId, true);
  emit();
  return () => {
    if (prev === undefined) optimisticOverrides.delete(trackId);
    else optimisticOverrides.set(trackId, prev);
    emit();
  };
}

export function applyOptimisticUnlike(trackId: string): () => void {
  const prev = optimisticOverrides.get(trackId);
  optimisticOverrides.set(trackId, false);
  emit();
  return () => {
    if (prev === undefined) optimisticOverrides.delete(trackId);
    else optimisticOverrides.set(trackId, prev);
    emit();
  };
}

if (typeof window !== "undefined") {
  useLocalLikesStore.subscribe(() => emit());
  useLikedOrderStore.subscribe(() => emit());
}

export const subscribeLikedTracks = subscribe;

export function likedTracksSnapshot(): {
  tracks: Track[];
  fromServer: boolean;
} {
  return { tracks: view.data.tracks, fromServer: true };
}

export function useLikedTracks(_params?: { limit?: number; offset?: number }) {
  const state = useSyncExternalStore(
    subscribe,
    snapshot,
    () => SERVER_SNAPSHOT,
  );
  useEffect(() => {
    void loadLikedTracks();
  }, []);
  return state;
}

export function useLikedTrackCount() {
  const { data, isLoading } = useLikedTracks();
  return { data: data.total, isLoading };
}
