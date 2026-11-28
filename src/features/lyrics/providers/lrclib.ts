import type { LyricsCandidate } from "@/shared/contracts/lyrics";

const API_BASE = "https://lrclib.net/api";

interface LrclibRow {
  id: number;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

export interface LrclibLyricsResult {
  candidate: LyricsCandidate | null;
  instrumental: boolean;
}

function normalize(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function cleanTitle(title: string): string {
  return title
    .replace(/\((?:official|lyrics?|audio|video|visualizer|clip)[^)]*\)/gi, "")
    .replace(/\[(?:official|lyrics?|audio|video|visualizer|clip)[^\]]*\]/gi, "")
    .replace(/\s+-\s+(?:official|lyrics?|audio|video|visualizer|clip).*$/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

function quality(synced: boolean): LyricsCandidate["quality"] {
  const total = synced ? 84 : 58;
  return {
    total,
    match: 72,
    content: synced ? 88 : 58,
    sync: synced ? 92 : 0,
    source: 68,
    reasons: ["lrclib"],
  };
}

function toCandidate(row: LrclibRow): LyricsCandidate | null {
  const synced = row.syncedLyrics?.trim();
  const plain = row.plainLyrics?.trim();
  const content = synced || plain;
  if (!content) return null;
  return {
    provider: "LRCLIB",
    matchedTrack: {
      title: row.trackName,
      artists: row.artistName ? [row.artistName] : undefined,
      durationMs: row.duration ? row.duration * 1000 : undefined,
    },
    lyrics: {
      format: synced ? "lrc" : "plain",
      content,
    },
    contentKind: synced ? "line_synced" : "plain",
    syncLevel: synced ? "line_level" : "plain",
    quality: quality(Boolean(synced)),
  };
}

function scoreRow(
  row: LrclibRow,
  title: string,
  artist: string,
  durationMs?: number,
): number {
  const wantedTitle = normalize(title);
  const wantedArtist = normalize(artist);
  const rowTitle = normalize(row.trackName ?? "");
  const rowArtist = normalize(row.artistName ?? "");
  let score = 0;

  if (rowTitle === wantedTitle) score += 6;
  else if (rowTitle.includes(wantedTitle) || wantedTitle.includes(rowTitle))
    score += 2;
  else return -1;

  if (wantedArtist) {
    if (rowArtist === wantedArtist) score += 4;
    else if (
      rowArtist.includes(wantedArtist) ||
      wantedArtist.includes(rowArtist)
    )
      score += 2;
    else score -= 3;
  }

  if (durationMs && row.duration) {
    const delta = Math.abs(row.duration * 1000 - durationMs);
    if (delta <= 2_000) score += 3;
    else if (delta <= 5_000) score += 1;
    else if (delta > 15_000) score -= 3;
  }

  if (row.syncedLyrics?.trim()) score += 4;
  else if (row.plainLyrics?.trim()) score += 1;
  if (row.instrumental) score -= 2;
  return score;
}

function pickBest(
  rows: LrclibRow[],
  title: string,
  artist: string,
  durationMs?: number,
): { row: LrclibRow; score: number } | null {
  let best: { row: LrclibRow; score: number } | null = null;
  for (const row of rows) {
    const score = scoreRow(row, title, artist, durationMs);
    if (score < 0) continue;
    if (!best || score > best.score) best = { row, score };
  }
  return best;
}

async function search(
  params: Record<string, string>,
  signal?: AbortSignal,
): Promise<LrclibRow[]> {
  const query = new URLSearchParams(params);
  const response = await fetch(`${API_BASE}/search?${query.toString()}`, {
    signal,
    headers: { Accept: "application/json" },
    cache: "no-store",
  });
  if (response.status === 429) {
    throw Object.assign(new Error("LRCLIB rate limited"), { status: 429 });
  }
  if (!response.ok) {
    throw Object.assign(
      new Error(`LRCLIB search failed (${response.status})`),
      {
        status: response.status,
      },
    );
  }
  const data = (await response.json()) as unknown;
  return Array.isArray(data) ? (data as LrclibRow[]) : [];
}

/**
 * Looks up lyrics on LRCLIB, the free community lyrics database. No account is
 * required, which keeps lyrics working in local mode and with Supabase auth.
 */
export async function fetchLrclibLyrics(
  hint: { title: string; artist: string; durationMs?: number },
  signal?: AbortSignal,
): Promise<LrclibLyricsResult> {
  const title = hint.title.trim();
  if (!title) return { candidate: null, instrumental: false };

  const attempts: Record<string, string>[] = [];
  const primary: Record<string, string> = { track_name: title };
  if (hint.artist) primary.artist_name = hint.artist;
  attempts.push(primary);

  const cleaned = cleanTitle(title);
  if (cleaned && cleaned !== title) {
    const fallback: Record<string, string> = { track_name: cleaned };
    if (hint.artist) fallback.artist_name = hint.artist;
    attempts.push(fallback);
  }

  const query = [hint.artist, title].filter(Boolean).join(" ").trim();
  if (query) attempts.push({ q: query });

  for (const params of attempts) {
    let rows: LrclibRow[];
    try {
      rows = await search(params, signal);
    } catch (error) {
      if (signal?.aborted) throw error;
      continue;
    }
    if (rows.length === 0) continue;

    const best = pickBest(
      rows,
      params.track_name ?? title,
      params.artist_name ?? hint.artist,
      hint.durationMs,
    );
    if (!best) continue;

    const candidate = toCandidate(best.row);
    if (candidate) return { candidate, instrumental: false };
    if (best.row.instrumental) {
      return { candidate: null, instrumental: true };
    }
  }

  return { candidate: null, instrumental: false };
}
