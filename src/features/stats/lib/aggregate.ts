import type {
  PlaylistListeningStat,
  TrackListeningStat,
} from "../store/listeningStatsStore";

export function formatListeningTime(ms: number): string {
  const totalMinutes = Math.floor(Math.max(0, ms) / 60_000);
  if (totalMinutes < 1) {
    return `${Math.round(Math.max(0, ms) / 1000)} s`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes} min`;
  return minutes > 0 ? `${hours} h ${minutes} min` : `${hours} h`;
}

export function sortByListened<T extends { listenedMs: number }>(
  items: Record<string, T>,
  limit = 5,
): T[] {
  return Object.values(items)
    .sort((a, b) => b.listenedMs - a.listenedMs)
    .slice(0, limit);
}

export function mostPlayedPlaylist(
  playlists: Record<string, PlaylistListeningStat>,
): PlaylistListeningStat | null {
  return sortByListened(playlists, 1)[0] ?? null;
}

export function topTracks(
  tracks: Record<string, TrackListeningStat>,
  limit = 5,
): TrackListeningStat[] {
  return sortByListened(tracks, limit);
}

export interface DayListening {
  key: string;
  ms: number;
}

export function lastNDays(
  daily: Record<string, number>,
  days = 7,
  now: Date = new Date(),
): DayListening[] {
  const result: DayListening[] = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const date = new Date(now);
    date.setDate(date.getDate() - offset);
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    result.push({ key, ms: daily[key] ?? 0 });
  }
  return result;
}

export type TopTracksPeriod = "7d" | "30d" | "all";

/** Rank tracks by plays inside a rolling window; falls back to all-time stats when no daily history exists. */
export function topTracksForPeriod(
  tracks: Record<string, TrackListeningStat>,
  trackDaily: Record<string, Record<string, number>> | undefined,
  period: TopTracksPeriod,
  limit = 4,
  now: Date = new Date(),
): TrackListeningStat[] {
  if (period === "all") return topTracks(tracks, limit);
  const daily = trackDaily ?? {};
  const hasHistory = Object.values(daily).some(
    (days) => days && Object.keys(days).length > 0,
  );
  if (!hasHistory) return topTracks(tracks, limit);

  const windowKeys = new Set(
    lastNDays({}, period === "7d" ? 7 : 30, now).map((day) => day.key),
  );
  return Object.values(tracks)
    .map((track) => {
      const days = daily[track.id] ?? {};
      let plays = 0;
      for (const [key, value] of Object.entries(days)) {
        if (windowKeys.has(key)) plays += value;
      }
      return { ...track, plays };
    })
    .filter((track) => track.plays > 0)
    .sort((a, b) => b.plays - a.plays || b.listenedMs - a.listenedMs)
    .slice(0, limit);
}

export function formatCount(value: number): string {
  return value.toLocaleString();
}
