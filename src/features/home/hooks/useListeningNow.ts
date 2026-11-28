import { useMemo } from "react";
import type { Track } from "@/shared/types";
import { useListeningStatsStore } from "@/features/stats/store/listeningStatsStore";

const LISTENING_NOW_LIMIT = 10;

/** The user's own most-played tracks, from local listening stats. */
export function useListeningNow() {
  const stats = useListeningStatsStore((state) => state.tracks);

  const tracks = useMemo<Track[]>(
    () =>
      Object.values(stats)
        .sort((a, b) => b.plays - a.plays || b.listenedMs - a.listenedMs)
        .slice(0, LISTENING_NOW_LIMIT)
        .map((stat) => ({
          id: stat.id,
          title: stat.title,
          artists: stat.artist,
          coverUrl: stat.coverUrl || "",
          durationMs: 0,
          playCount: stat.plays,
        })),
    [stats],
  );

  return { tracks, isLoading: false };
}
