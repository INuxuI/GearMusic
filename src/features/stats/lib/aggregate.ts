import type {
  PlaylistListeningStat,
  TrackListeningStat,
} from "../store/listeningStatsStore";

export function formatListeningTime(ms: number): string {
  const totalMinutes = Math.floor(Math.max(0, ms) / 60_000);
  if (totalMinutes < 1) {
    return `${Math.max(1, Math.round(Math.max(0, ms) / 1000))} s`;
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
): DayListening[] {
  const result: DayListening[] = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const date = new Date();
    date.setDate(date.getDate() - offset);
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    result.push({ key, ms: daily[key] ?? 0 });
  }
  return result;
}

export function formatCount(value: number): string {
  return value.toLocaleString();
}
