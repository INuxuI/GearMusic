import { useCallback, useEffect, useState } from "react";
import { getSupabase } from "@/features/social/supabase";
import { useAuth } from "@/features/social/useAuth";
import {
  parseRemoteStats,
  type RemoteStats,
} from "@/features/social/useFriends";
import type { LinerProfile } from "@/features/social/types";

export interface FriendOverview {
  profile: LinerProfile;
  stats: RemoteStats | null;
}

type ProfileRow = LinerProfile & { stats?: unknown };

/** Loads every friend with their shared stats. Live status is merged at render. */
export function useFriendsOverview() {
  const { user } = useAuth();
  const [friends, setFriends] = useState<FriendOverview[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!user) {
      setFriends([]);
      setLoading(false);
      return;
    }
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
      setLoading(false);
      return;
    }
    const { data: profiles } = await supabase
      .from("profiles")
      .select("*")
      .in("id", ids);
    const rows = (profiles ?? []) as ProfileRow[];
    setFriends(
      rows.map((row) => ({
        profile: row,
        stats: parseRemoteStats(row.stats),
      })),
    );
    setLoading(false);
  }, [user]);

  useEffect(() => {
    void load();
  }, [load]);

  return { friends, loading, reload: load };
}
