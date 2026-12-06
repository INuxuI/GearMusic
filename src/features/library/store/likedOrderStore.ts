import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { debouncedStorage } from "@/shared/utils/storage";
import { getAccountId } from "@/features/social/accountScope";
import { isYoutubeSignedIn, toVideoId } from "@/shared/youtube";
import { fetchYoutubeAccountPlaylist } from "@/shared/youtube/account/accountPlaylistDetails";
import type { Track } from "@/shared/types";

interface LikedOrderState {
  accountId: string | null;
  /** YouTube video id -> position in Liked Music. */
  order: Record<string, number>;
  /** User-defined order from drag & drop in Liked Songs. */
  customOrder: Record<string, number>;
  updatedAt: number;
  setOrder: (accountId: string | null, orderedKeys: string[]) => void;
  setCustomOrder: (orderedKeys: string[]) => void;
  clear: () => void;
}

export const useLikedOrderStore = create<LikedOrderState>()(
  persist(
    (set) => ({
      accountId: null,
      order: {},
      customOrder: {},
      updatedAt: 0,
      setOrder: (accountId, orderedKeys) =>
        set({
          accountId,
          order: Object.fromEntries(
            orderedKeys.map((key, index) => [key, index]),
          ),
          updatedAt: Date.now(),
        }),
      setCustomOrder: (orderedKeys) => {
        const id = getAccountId();
        set({
          accountId: id === "local" ? null : id,
          customOrder: Object.fromEntries(
            orderedKeys.map((key, index) => [key, index]),
          ),
          updatedAt: Date.now(),
        });
      },
      clear: () =>
        set({
          accountId: null,
          order: {},
          customOrder: {},
          updatedAt: 0,
        }),
    }),
    {
      name: "gearmusic_liked_order_v1",
      storage: createJSONStorage(() => debouncedStorage),
      partialize: (state) => ({
        accountId: state.accountId,
        order: state.order,
        customOrder: state.customOrder,
        updatedAt: state.updatedAt,
      }),
    },
  ),
);

const normalize = (value: string) =>
  value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "")
    .trim();

/** Match by title + first artist, since GearMusic ids are not always video ids. */
export function trackSignature(title: string, artist: string): string {
  return `${normalize(title)}|${normalize(artist.split(",")[0] ?? "")}`;
}

/** Builds the order keys for a YouTube playlist, in its own order. */
export function buildLikedOrderKeys(
  tracks: Array<{
    id: string;
    title: string;
    artists?: Array<{ name?: string }>;
  }>,
): string[] {
  return tracks.flatMap((track) => {
    const videoId = toVideoId(track.id);
    const signature = trackSignature(
      track.title,
      track.artists?.[0]?.name ?? "",
    );
    return [signature, videoId].filter((key): key is string => Boolean(key));
  });
}

/** Reads the current YouTube "Liked Music" order into the local store. */
export async function captureYoutubeLikedOrder(): Promise<void> {
  if (!isYoutubeSignedIn()) return;
  const details = await fetchYoutubeAccountPlaylist("LM");
  if (!details) return;
  const id = getAccountId();
  useLikedOrderStore
    .getState()
    .setOrder(id === "local" ? null : id, buildLikedOrderKeys(details.tracks));
}

/**
 * Reorders only the tracks that have a rank from YouTube. Every other track
 * (e.g. a local file) keeps its original slot.
 */
export function trackKey(track: Track): string {
  return (
    trackSignature(track.title, track.artists) ||
    toVideoId(track.id) ||
    track.id
  );
}

function applyOrder(tracks: Track[], order: Record<string, number>): Track[] {
  if (Object.keys(order).length === 0) return tracks;
  const ranked = tracks
    .map((track, index) => ({ track, index, rank: order[trackKey(track)] }))
    .filter((entry) => entry.rank !== undefined)
    .sort((a, b) => a.rank! - b.rank! || a.index - b.index);

  let cursor = 0;
  return tracks.map((track) => {
    if (order[trackKey(track)] === undefined) return track;
    const next = ranked[cursor];
    cursor += 1;
    return next?.track ?? track;
  });
}

function currentAccountId(): string | null {
  const id = getAccountId();
  return id === "local" ? null : id;
}

export function orderLikedTracks(tracks: Track[]): Track[] {
  const { order, accountId } = useLikedOrderStore.getState();
  if (accountId !== currentAccountId()) return tracks;
  return applyOrder(tracks, order);
}

export function orderLikedTracksCustom(
  tracks: Track[],
  customOrder?: Record<string, number>,
): Track[] {
  const stored = useLikedOrderStore.getState();
  if (stored.accountId !== currentAccountId()) return tracks;
  return applyOrder(tracks, customOrder ?? stored.customOrder);
}
