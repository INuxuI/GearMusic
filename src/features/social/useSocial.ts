import { useCallback, useEffect, useState } from "react";
import { getSupabase } from "./supabase";
import type { Compatibility, ListeningStatus, LinerProfile } from "./types";
import { usePlayerStore } from "@/features/player";
import { useListenTogetherStore } from "@/features/listenTogether/store";
import { useListeningStatsStore } from "@/features/stats/store/listeningStatsStore";
import { useAuth } from "./useAuth";

let liveStatusChannelId = 0;

function topArtists(
  stats: Record<string, { artist: string; plays: number }>,
): string[] {
  const counts = new Map<string, number>();
  Object.values(stats).forEach((s) => {
    s.artist.split(",").forEach((name) => {
      const key = name.trim().toLowerCase();
      if (key) counts.set(key, (counts.get(key) ?? 0) + s.plays);
    });
  });
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 20)
    .map(([name]) => name);
}

/** Publish what the signed-in user listens to so friends can see it live. */
export function useLiveStatusPublisher(): void {
  const { user } = useAuth();
  const track = usePlayerStore((state) => state.currentTrack);
  const status = usePlayerStore((state) => state.status);
  const jam = useListenTogetherStore((state) => state.code);

  useEffect(() => {
    if (!user) return;
    const publish = () => {
      const player = usePlayerStore.getState();
      const current = player.currentTrack;
      void getSupabase()
        .from("listening_status")
        .upsert({
          user_id: user.id,
          track_title: current?.title ?? "",
          track_artist: current?.artists ?? "",
          track_cover: current?.coverUrl ?? "",
          context: player.playbackContext ?? "",
          is_playing: player.status === "playing",
          position_ms: Math.floor((player.positionMs ?? 0) / 1000) * 1000,
          duration_ms: current?.durationMs ?? 0,
          jam_code: useListenTogetherStore.getState().code || null,
          updated_at: new Date().toISOString(),
        })
        .then(({ error }) => {
          if (error) console.error("[live] upsert failed", error);
        });
    };
    publish();
    // Heartbeat so the status stays fresh even while paused (position stops changing).
    const timer = window.setInterval(publish, 20_000);
    return () => window.clearInterval(timer);
  }, [
    user,
    track?.id,
    track?.title,
    track?.artists,
    track?.coverUrl,
    track?.durationMs,
    status,
    jam,
  ]);
}

/** Read friends' live statuses. */
export function useLiveStatus() {
  const [statuses, setStatuses] = useState<ListeningStatus[]>([]);
  const { user } = useAuth();

  const load = useCallback(async () => {
    const { data } = await getSupabase()
      .from("listening_status")
      .select("*")
      .gte("updated_at", new Date(Date.now() - 5 * 60_000).toISOString());
    if (data) setStatuses(data as ListeningStatus[]);
  }, []);

  useEffect(() => {
    if (!user) return;
    void load();
    // A unique topic per hook instance: supabase-js dedupes channels by topic,
    // so reusing one would return an already-subscribed channel and `.on()`
    // would throw when several components subscribe at once.
    const channel = getSupabase()
      .channel(`listening-status-${++liveStatusChannelId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "listening_status" },
        () => void load(),
      )
      .subscribe();
    const timer = window.setInterval(() => void load(), 15_000);
    return () => {
      window.clearInterval(timer);
      void getSupabase().removeChannel(channel);
    };
  }, [load, user]);

  return statuses;
}

/** Compatibility with other accounts based on shared artists from listening stats. */
export function useCompatibility(): Compatibility[] {
  const [results, setResults] = useState<Compatibility[]>([]);
  const stats = useListeningStatsStore((state) => state.tracks);
  const { user } = useAuth();

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void (async () => {
      const { data } = await getSupabase()
        .from("profiles")
        .select("*")
        .limit(50);
      if (cancelled || !data) return;
      const mine = new Set(topArtists(stats));
      const list = (data as LinerProfile[])
        .filter((p) => p.id !== user.id)
        .map((p) => {
          const theirs = new Set(p.top_artists ?? []);
          const shared = [...mine].filter((a) => theirs.has(a));
          const union = new Set([...mine, ...theirs]).size || 1;
          return {
            friendId: p.id,
            friendName: p.display_name || p.username,
            percent: Math.round((shared.length / union) * 100),
            sharedArtists: shared.slice(0, 5),
          };
        })
        .filter((c) => c.percent > 0)
        .sort((a, b) => b.percent - a.percent);
      setResults(list);
    })();
    return () => {
      cancelled = true;
    };
  }, [stats, user]);

  return results;
}

export function useProfile() {
  const [profile, setProfile] = useState<LinerProfile | null>(null);
  const { user } = useAuth();
  const stats = useListeningStatsStore((state) => state.tracks);

  const save = useCallback(
    async (patch: Partial<LinerProfile>) => {
      if (!user) return;
      const next = {
        id: user.id,
        username: user.email?.split("@")[0] ?? user.id,
        display_name: user.email?.split("@")[0] ?? "GearMusic",
        bio: "",
        banner_url: "",
        avatar_url: "",
        links: [],
        top_artists: topArtists(stats),
        ...profile,
        ...patch,
        updated_at: new Date().toISOString(),
      };
      await getSupabase().from("profiles").update(next).eq("id", user.id);
      setProfile(next as LinerProfile);
    },
    [user, profile, stats],
  );

  useEffect(() => {
    if (!user) return;
    void getSupabase()
      .from("profiles")
      .select("*")
      .eq("id", user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (data) setProfile(data as LinerProfile);
      });
  }, [user]);

  return { profile, save, configured: true };
}
