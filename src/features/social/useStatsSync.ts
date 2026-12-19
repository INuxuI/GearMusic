import { useEffect, useRef } from "react";
import { getSupabase } from "./supabase";
import { topArtists } from "./topArtists";
import { useAuth } from "./useAuth";
import {
  normalizePinned,
  useListeningStatsStore,
  type PlaylistListeningStat,
  type TrackListeningStat,
} from "@/features/stats/store/listeningStatsStore";
import type { PinnedItem } from "./types";

/** Upload the account's listening stats to Supabase and load them on login. */
export function useStatsSync(): void {
  const { user } = useAuth();
  const applying = useRef(false);
  const loaded = useRef(false);

  useEffect(() => {
    if (!user) return;
    const supabase = getSupabase();
    let cancelled = false;
    let timer: number | undefined;
    loaded.current = false;

    const upload = (delay = 4000) => {
      if (applying.current || !loaded.current) return;
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (cancelled) return;
        const state = useListeningStatsStore.getState();
        void supabase
          .from("profiles")
          .update({
            stats: {
              tracks: state.tracks,
              playlists: state.playlists,
              totalMs: state.totalMs,
              totalPlays: state.totalPlays,
              trackDaily: state.trackDaily,
              daily: state.daily,
              pinned: state.pinned,
            },
            top_artists: topArtists(state.tracks),
            updated_at: new Date().toISOString(),
          })
          .eq("id", user.id)
          .then(({ error }) => {
            if (error) console.error("[stats] upload failed", error);
          });
      }, delay);
    };

    void (async () => {
      const { data } = await supabase
        .from("profiles")
        .select("stats")
        .eq("id", user.id)
        .maybeSingle();
      const remote = (data?.stats ?? null) as {
        tracks?: Record<string, TrackListeningStat>;
        playlists?: Record<string, PlaylistListeningStat>;
        totalMs?: number;
        totalPlays?: number;
        daily?: Record<string, number>;
        trackDaily?: Record<string, Record<string, number>>;
        pinned?: PinnedItem[] | PinnedItem | null;
      } | null;
      if (cancelled) return;
      if (remote?.tracks) {
        applying.current = true;
        useListeningStatsStore.getState().replaceRemote({
          tracks: remote.tracks ?? {},
          playlists: remote.playlists ?? {},
          totalMs: Number(remote.totalMs) || 0,
          totalPlays: Number(remote.totalPlays) || 0,
          daily: remote.daily ?? {},
          trackDaily: remote.trackDaily ?? {},
          pinned: normalizePinned(remote.pinned),
        });
        applying.current = false;
        loaded.current = true;
        // Keep compatibility data fresh even for accounts that do not play
        // anything during this session.
        void supabase
          .from("profiles")
          .update({ top_artists: topArtists(remote.tracks ?? {}) })
          .eq("id", user.id)
          .then(({ error }) => {
            if (error)
              console.error("[stats] top_artists update failed", error);
          });
      } else {
        // New account (or first run): push whatever local stats we have.
        loaded.current = true;
        upload(500);
      }
    })();

    const unsubscribe = useListeningStatsStore.subscribe(() => upload());
    return () => {
      cancelled = true;
      unsubscribe();
      if (timer) window.clearTimeout(timer);
    };
  }, [user]);
}
