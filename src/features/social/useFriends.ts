import { useCallback, useEffect, useMemo, useState } from "react";
import { getSupabase } from "./supabase";
import { normalizePinned } from "@/features/stats/store/listeningStatsStore";
import { useAuth } from "./useAuth";
import type { ListeningStatus, GearMusicProfile, PinnedItem } from "./types";

let friendsChannelId = 0;

export const PROFILE_COLUMNS =
  "id, username, display_name, bio, banner_url, avatar_url, links, top_artists, updated_at";

export interface FriendProfile extends GearMusicProfile {
  status?: ListeningStatus;
}

export interface FriendRequest {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string;
  direction: "incoming" | "outgoing";
  created_at: string;
}

interface FriendRequestRow {
  id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  direction: string;
  created_at: string;
}

function normalizeRequests(rows: unknown): FriendRequest[] {
  if (!Array.isArray(rows)) return [];
  return rows
    .filter(
      (row): row is FriendRequestRow => Boolean(row) && typeof row === "object",
    )
    .map((row): FriendRequest => ({
      id: String(row.id ?? ""),
      username: row.username ?? "",
      display_name: row.display_name ?? "",
      avatar_url: row.avatar_url ?? "",
      direction: row.direction === "outgoing" ? "outgoing" : "incoming",
      created_at: String(row.created_at ?? ""),
    }))
    .filter((row) => row.id);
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function normalizeTracks(value: unknown): RemoteStats["tracks"] {
  if (!isRecord(value)) return {};
  const tracks: RemoteStats["tracks"] = {};
  for (const [id, raw] of Object.entries(value)) {
    if (!isRecord(raw)) continue;
    if (typeof raw.title !== "string" || typeof raw.artist !== "string") {
      continue;
    }
    tracks[id] = {
      title: raw.title,
      artist: raw.artist,
      coverUrl: typeof raw.coverUrl === "string" ? raw.coverUrl : "",
      plays: Number(raw.plays) || 0,
      lastPlayedAt:
        typeof raw.lastPlayedAt === "number" ? raw.lastPlayedAt : undefined,
      listenedMs: Number(raw.listenedMs) || 0,
    };
  }
  return tracks;
}

function normalizePlaylists(value: unknown): RemoteStats["playlists"] {
  if (!isRecord(value)) return {};
  const playlists: RemoteStats["playlists"] = {};
  for (const [id, raw] of Object.entries(value)) {
    if (!isRecord(raw) || typeof raw.title !== "string") continue;
    playlists[id] = {
      title: raw.title,
      coverUrl: typeof raw.coverUrl === "string" ? raw.coverUrl : "",
      plays: Number(raw.plays) || 0,
    };
  }
  return playlists;
}

export function parseRemoteStats(raw: unknown): RemoteStats | null {
  if (!isRecord(raw)) return null;
  return {
    tracks: normalizeTracks(raw.tracks),
    playlists: normalizePlaylists(raw.playlists),
    totalMs: Number(raw.totalMs) || 0,
    totalPlays: Number(raw.totalPlays) || 0,
    pinned: normalizePinned(raw.pinned),
  };
}

export async function getRemoteStats(
  userId: string,
): Promise<RemoteStats | null> {
  const { data, error } = await getSupabase()
    .from("profiles")
    .select("stats")
    .eq("id", userId)
    .maybeSingle();
  if (error) {
    console.error("[friends] stats load failed", error);
    return null;
  }
  return parseRemoteStats(data?.stats);
}

export function useFriends(statuses: ListeningStatus[]) {
  const { user } = useAuth();
  const [friends, setFriends] = useState<GearMusicProfile[]>([]);
  const [requests, setRequests] = useState<FriendRequest[]>([]);
  const [loading, setLoading] = useState(false);

  const loadRequests = useCallback(async () => {
    if (!user) {
      setRequests([]);
      return;
    }
    const { data, error } = await getSupabase().rpc("friend_requests");
    if (error) {
      console.error("[friends] requests load failed", error);
      return;
    }
    setRequests(normalizeRequests(data));
  }, [user]);

  const load = useCallback(async () => {
    if (!user) {
      setFriends([]);
      setRequests([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const supabase = getSupabase();
      const [linksResult] = await Promise.all([
        supabase.from("friends").select("friend_id").eq("user_id", user.id),
        loadRequests(),
      ]);
      const { data: links, error: linksError } = linksResult;
      if (linksError) {
        console.error("[friends] links load failed", linksError);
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
        .select(PROFILE_COLUMNS)
        .in("id", ids);
      if (error) {
        console.error("[friends] profiles load failed", error);
        setFriends([]);
        return;
      }
      setFriends((profiles ?? []) as GearMusicProfile[]);
    } finally {
      setLoading(false);
    }
  }, [loadRequests, user]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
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
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "friend_requests" },
        () => void loadRequests(),
      )
      .subscribe();
    // Refresh after a sleep or a dropped websocket.
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      void supabase.removeChannel(channel);
    };
  }, [load, loadRequests, user]);

  const mergedFriends = useMemo<FriendProfile[]>(
    () =>
      friends.map((profile) => ({
        ...profile,
        status: statuses.find((status) => status.user_id === profile.id),
      })),
    [friends, statuses],
  );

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
    async (query: string): Promise<GearMusicProfile[]> => {
      if (!user) return [];
      const term = query.trim();
      if (term.length < 2) return [];
      const { data, error } = await getSupabase().rpc("search_profiles", {
        p_query: term,
      });
      if (error) {
        console.error("[friends] search failed", error);
        return [];
      }
      return (
        (data ?? []) as {
          id: string;
          username: string | null;
          display_name: string | null;
          avatar_url: string | null;
        }[]
      )
        .filter((row) => row.id !== user.id)
        .map((row) => ({
          id: row.id,
          username: row.username ?? "",
          display_name: row.display_name ?? "",
          bio: "",
          banner_url: "",
          avatar_url: row.avatar_url ?? "",
          links: [],
          top_artists: [],
          updated_at: "",
        }));
    },
    [user],
  );

  const removeFriend = useCallback(
    async (friendId: string) => {
      const { error } = await getSupabase().rpc("remove_friend", {
        p_friend_id: friendId,
      });
      if (error) console.error("[friends] remove failed", error);
      await load();
    },
    [load],
  );

  const acceptRequest = useCallback(
    async (requesterId: string) => {
      const { data, error } = await getSupabase().rpc("accept_friend_request", {
        p_requester_id: requesterId,
      });
      if (error) console.error("[friends] accept failed", error);
      else if (data && data !== "ok")
        console.error("[friends] accept failed:", data);
      await load();
    },
    [load],
  );

  const declineRequest = useCallback(
    async (requesterId: string) => {
      const { error } = await getSupabase().rpc("decline_friend_request", {
        p_requester_id: requesterId,
      });
      if (error) console.error("[friends] decline failed", error);
      await load();
    },
    [load],
  );

  const cancelRequest = useCallback(
    async (targetId: string) => {
      const { error } = await getSupabase().rpc("cancel_friend_request", {
        p_target_id: targetId,
      });
      if (error) console.error("[friends] cancel failed", error);
      await load();
    },
    [load],
  );

  return {
    friends: mergedFriends,
    requests,
    addFriend,
    removeFriend,
    acceptRequest,
    declineRequest,
    cancelRequest,
    searchUsers,
    loading,
    setLoading,
  };
}
