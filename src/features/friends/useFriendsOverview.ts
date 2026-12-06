import { useCallback, useEffect, useState } from "react";
import { getSupabase } from "@/features/social/supabase";
import { useAuth } from "@/features/social/useAuth";
import {
  parseRemoteStats,
  PROFILE_COLUMNS,
  type RemoteStats,
} from "@/features/social/useFriends";
import type { GearMusicProfile } from "@/features/social/types";

export interface FriendOverview {
  profile: GearMusicProfile;
  stats: RemoteStats | null;
}

type ProfileRow = GearMusicProfile & { stats?: unknown };

let overviewChannelId = 0;

/** Loads every friend with their shared stats. Live status is merged at render. */
export function useFriendsOverview() {
  const { user } = useAuth();
  const [friends, setFriends] = useState<FriendOverview[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(
    async (silent = false) => {
      if (!user) {
        setFriends([]);
        setLoading(false);
        return;
      }
      if (!silent) setLoading(true);
      try {
        const supabase = getSupabase();
        const { data: links, error: linksError } = await supabase
          .from("friends")
          .select("friend_id")
          .eq("user_id", user.id);
        if (linksError) {
          console.error("[friends] overview links failed", linksError);
          setFriends([]);
          return;
        }
        const ids = (links ?? []).map(
          (row: { friend_id: string }) => row.friend_id,
        );
        if (ids.length === 0) {
          setFriends([]);
          return;
        }
        const { data: profiles, error } = await supabase
          .from("profiles")
          .select(`${PROFILE_COLUMNS}, stats`)
          .in("id", ids);
        if (error) {
          console.error("[friends] overview profiles failed", error);
          setFriends([]);
          return;
        }
        const rows = (profiles ?? []) as ProfileRow[];
        setFriends(
          rows.map((row) => ({
            profile: row,
            stats: parseRemoteStats(row.stats),
          })),
        );
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [user],
  );

  useEffect(() => {
    void load();
  }, [load]);

  // The rail must follow the same friendship rows as the Social panel; without
  // this subscription it keeps the list loaded on mount.
  useEffect(() => {
    if (!user) return;
    const supabase = getSupabase();
    const channel = supabase
      .channel(`friends-overview-${++overviewChannelId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "friends" },
        () => void load(true),
      )
      .subscribe();
    // Refresh after a sleep or a dropped websocket.
    const onFocus = () => void load(true);
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      void supabase.removeChannel(channel);
    };
  }, [load, user]);

  return { friends, loading, reload: load };
}
