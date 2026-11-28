import { useCallback, useEffect, useState } from "react";
import { getSupabase } from "./supabase";
import { normalizePinned } from "@/features/stats/store/listeningStatsStore";
import { useAuth } from "./useAuth";
import type { ListeningStatus, LinerProfile, PinnedItem } from "./types";

let friendsChannelId = 0;

export interface FriendProfile extends LinerProfile {
  status?: ListeningStatus;
}

export interface RemoteStats {
  tracks: Record<
    string,
    {
      title: string;
      artist: string;
      coverUrl: string;
      plays: number;
      lastPlayedAt?: number;
      listenedMs: number;
    }
  >;
  playlists: Record<string, { title: string; coverUrl: string; plays: number }>;
  totalMs: number;
  totalPlays: number;
  pinned: PinnedItem[];
}

export function parseRemoteStats(raw: unknown): RemoteStats | null {
  const stats = (raw ?? null) as {
    tracks?: RemoteStats["tracks"];
    playlists?: RemoteStats["playlists"];
    totalMs?: number;
    totalPlays?: number;
    pinned?: PinnedItem[] | PinnedItem | null;
  } | null;
  if (!stats) return null;
  return {
    tracks: stats.tracks ?? {},
    playlists: stats.playlists ?? {},
    totalMs: Number(stats.totalMs) || 0,
    totalPlays: Number(stats.totalPlays) || 0,
    pinned: normalizePinned(stats.pinned),
  };
}

export async function getRemoteStats(
  userId: string,
): Promise<RemoteStats | null> {
  const { data } = await getSupabase()
    .from("profiles")
    .select("stats")
    .eq("id", userId)
    .maybeSingle();
  return parseRemoteStats(data?.stats);
}

export function useFriends(statuses: ListeningStatus[]) {
  const { user } = useAuth();
  const [friends, setFriends] = useState<FriendProfile[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    const supabase = getSupabase();
    const { data: links } = await supabase
      .from("friends")
      .select("friend_id")
      .eq("user_id", user.id);
    const ids = (links ?? []).map(
      (row: { friend_id: string }) => row.friend_id,
    );
    if (ids.length === 0) {
      setFriends([]);
      return;
    }
    const { data: profiles } = await supabase
      .from("profiles")
      .select("*")
      .in("id", ids);
    setFriends(
      ((profiles ?? []) as LinerProfile[]).map((profile) => ({
        ...profile,
        status: statuses.find((s) => s.user_id === profile.id),
      })),
    );
  }, [user, statuses]);

  useEffect(() => {
    void load();
    if (!user) return;
    const supabase = getSupabase();
    // Unique topic per instance, see useLiveStatus: a reused topic returns an
    // already-subscribed channel and `.on()` throws.
    const channel = supabase
      .channel(`friends-list-${++friendsChannelId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "friends" },
        () => void load(),
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [load, user]);

  const addFriend = useCallback(
    async (username: string): Promise<string | null> => {
      const { data, error } = await getSupabase().rpc(
        "add_friend_by_username",
        { p_username: username.trim() },
      );
      if (error) return error.message;
      if (data && data !== "ok") return data as string;
      await load();
      return null;
    },
    [load],
  );

  const searchUsers = useCallback(
    async (query: string): Promise<LinerProfile[]> => {
      if (!user || query.trim().length < 2) return [];
      const { data } = await getSupabase()
        .from("profiles")
        .select("*")
        .ilike("username", `%${query.trim()}%`)
        .limit(10);
      return ((data ?? []) as LinerProfile[]).filter((p) => p.id !== user.id);
    },
    [user],
  );

  const removeFriend = useCallback(
    async (friendId: string) => {
      await getSupabase().rpc("remove_friend", { p_friend_id: friendId });
      await load();
    },
    [load],
  );

  return { friends, addFriend, removeFriend, searchUsers, loading, setLoading };
}
