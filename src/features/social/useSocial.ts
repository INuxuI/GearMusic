import { useCallback, useEffect, useState } from "react";
import { getSupabase } from "./supabase";
import type { Compatibility, ListeningStatus, GearMusicProfile } from "./types";
import { usePlayerStore } from "@/features/player";
import { useListeningStatsStore } from "@/features/stats/store/listeningStatsStore";
import { useAuth } from "./useAuth";
import { sanitizeLinks } from "./links";
import { topArtists } from "./topArtists";

let liveStatusChannelId = 0;
let compatibilityChannelId = 0;

/** Publish what the signed-in user listens to so friends can see it live. */
export function useLiveStatusPublisher(): void {
  const { user } = useAuth();
  const track = usePlayerStore((state) => state.currentTrack);
  const status = usePlayerStore((state) => state.status);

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
          is_playing: player.status === "playing",
          position_ms: Math.floor((player.positionMs ?? 0) / 1000) * 1000,
          duration_ms: current?.durationMs ?? 0,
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
  ]);

  // Do not leave a stale "listening" row behind after sign-out or app close.
  useEffect(() => {
    if (!user) return;
    const clear = () => {
      void getSupabase()
        .from("listening_status")
        .delete()
        .eq("user_id", user.id)
        .then(({ error }) => {
          // After logout the session is already gone and RLS rejects the
          // delete; authStore.logout removed the row before signing out.
          if (error && error.code !== "42501") {
            console.error("[live] clear failed", error);
          }
        });
    };
    window.addEventListener("pagehide", clear);
    return () => {
      window.removeEventListener("pagehide", clear);
      clear();
    };
  }, [user]);
}

/** Read friends' live statuses. */
export function useLiveStatus() {
  const [statuses, setStatuses] = useState<ListeningStatus[]>([]);
  const { user } = useAuth();

  const load = useCallback(async () => {
    if (!user) {
      setStatuses([]);
      return;
    }
    const supabase = getSupabase();
    const { data: links, error: linksError } = await supabase
      .from("friends")
      .select("friend_id")
      .eq("user_id", user.id);
    if (linksError) {
      console.error("[live] friends lookup failed", linksError);
      return;
    }
    const ids = (links ?? []).map(
      (row: { friend_id: string }) => row.friend_id,
    );
    if (ids.length === 0) {
      setStatuses([]);
      return;
    }
    const { data, error } = await supabase
      .from("listening_status")
      .select(
        "user_id, track_title, track_artist, track_cover, is_playing, position_ms, duration_ms, updated_at",
      )
      .in("user_id", ids)
      .gte("updated_at", new Date(Date.now() - 5 * 60_000).toISOString());
    if (error) {
      console.error("[live] status load failed", error);
      return;
    }
    setStatuses((data ?? []) as ListeningStatus[]);
  }, [user]);

  useEffect(() => {
    if (!user) {
      setStatuses([]);
      return;
    }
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
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "friends" },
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

/** Compatibility with friends based on shared artists from listening stats. */
export function useCompatibility(): Compatibility[] {
  const [results, setResults] = useState<Compatibility[]>([]);
  const [friendsVersion, setFriendsVersion] = useState(0);
  const stats = useListeningStatsStore((state) => state.tracks);
  const { user } = useAuth();

  useEffect(() => {
    if (!user) {
      setResults([]);
      return;
    }
    let cancelled = false;
    void (async () => {
      const supabase = getSupabase();
      const { data: links } = await supabase
        .from("friends")
        .select("friend_id")
        .eq("user_id", user.id);
      const ids = (links ?? []).map(
        (row: { friend_id: string }) => row.friend_id,
      );
      if (ids.length === 0) {
        if (!cancelled) setResults([]);
        return;
      }
      const { data } = await supabase
        .from("profiles")
        .select("id, username, display_name, top_artists")
        .in("id", ids);
      if (cancelled || !data) return;
      const mine = new Set(topArtists(stats));
      const list = (
        data as Pick<
          GearMusicProfile,
          "id" | "username" | "display_name" | "top_artists"
        >[]
      )
        .filter((p) => p.id !== user.id)
        .map((p) => {
          const theirArtists = Array.isArray(p.top_artists)
            ? p.top_artists
            : [];
          const theirs = new Set(
            theirArtists
              .filter((artist): artist is string => typeof artist === "string")
              .map((artist) => artist.trim().toLowerCase())
              .filter(Boolean),
          );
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
  }, [stats, user, friendsVersion]);

  // Adding or removing a friend changes the compatibility list even when the
  // local listening stats did not move.
  useEffect(() => {
    if (!user) return;
    const supabase = getSupabase();
    const channel = supabase
      .channel(`compatibility-${++compatibilityChannelId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "friends" },
        () => setFriendsVersion((value) => value + 1),
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [user]);

  return results;
}

export function useProfile() {
  const [profile, setProfile] = useState<GearMusicProfile | null>(null);
  const { user } = useAuth();
  const stats = useListeningStatsStore((state) => state.tracks);

  const save = useCallback(
    async (patch: Partial<GearMusicProfile>) => {
      if (!user) return false;
      const base: GearMusicProfile = profile ?? {
        id: user.id,
        username: user.email?.split("@")[0] ?? user.id,
        display_name: user.email?.split("@")[0] ?? "GearMusic",
        bio: "",
        banner_url: "",
        avatar_url: "",
        links: [],
        top_artists: [],
        updated_at: new Date().toISOString(),
      };
      const next: GearMusicProfile = {
        id: user.id,
        username: patch.username ?? base.username,
        display_name: patch.display_name ?? base.display_name,
        bio: patch.bio ?? base.bio,
        banner_url: patch.banner_url ?? base.banner_url,
        avatar_url: patch.avatar_url ?? base.avatar_url,
        links: sanitizeLinks(patch.links ?? base.links),
        top_artists: topArtists(stats),
        updated_at: new Date().toISOString(),
      };
      const { error } = await getSupabase()
        .from("profiles")
        .upsert(next, { onConflict: "id" });
      if (error) {
        console.error("[profile] save failed", error);
        return false;
      }
      setProfile(next);
      return true;
    },
    [user, profile, stats],
  );

  useEffect(() => {
    if (!user) {
      setProfile(null);
      return;
    }
    let cancelled = false;
    void getSupabase()
      .from("profiles")
      .select("*")
      .eq("id", user.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (error) {
          console.error("[profile] load failed", error);
          return;
        }
        if (!cancelled && data) setProfile(data as GearMusicProfile);
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  return { profile, save, configured: true };
}
