import {
  asArray,
  asRecord,
  type JsonRecord,
  numberValue,
  stringValue,
  trimmedString,
} from "@/shared/utils/json";
import type { ClientImportedTrack } from "../import";
import {
  appendAppleMusicTracks,
  appleMusicPlaylistMeta,
} from "../import/sources/appleMusic/appleMusicTracks";
import { getAppleMusicWebToken } from "../import/sources/appleMusic/appleMusicToken";
import { getAppleMusicSession } from "./appleMusicSession";

const APPLE_MUSIC_API = "https://api.music.apple.com";
const MAX_PAGES = 50;

export interface AppleMusicPlaylistInfo {
  id: string;
  title: string;
  subtitle?: string;
  imageUrl?: string;
  trackCount?: number;
}

export interface AppleMusicAccountPlaylist {
  title: string;
  description?: string;
  tracks: ClientImportedTrack[];
}

function playlistArtwork(
  attributes: JsonRecord | undefined,
): string | undefined {
  return stringValue(asRecord(attributes?.artwork)?.url)
    ?.replace("{w}", "400")
    .replace("{h}", "400");
}

export function mapAppleMusicLibraryPlaylist(
  raw: unknown,
): AppleMusicPlaylistInfo | undefined {
  const item = asRecord(raw);
  const attributes = asRecord(item?.attributes);
  const id = trimmedString(item?.id);
  const title = trimmedString(attributes?.name);
  if (!id || !title) return undefined;
  const imageUrl = playlistArtwork(attributes);
  const trackCount = numberValue(attributes?.trackCount);
  return {
    id,
    title,
    subtitle: "Apple Music",
    ...(imageUrl ? { imageUrl } : {}),
    ...(trackCount !== undefined ? { trackCount } : {}),
  };
}

async function appleMusicFetch(
  rawUrl: string,
  signal?: AbortSignal,
): Promise<JsonRecord> {
  const session = getAppleMusicSession();
  if (!session)
    throw new Error("Sign in to Apple Music to load your playlists.");
  let token = await getAppleMusicWebToken(false, signal);
  const request = () =>
    fetch(rawUrl, {
      headers: {
        authorization: `Bearer ${token}`,
        "music-user-token": session.mediaUserToken,
      },
      signal,
    });

  let response = await request();
  if (response.status === 401) {
    token = await getAppleMusicWebToken(true, signal);
    response = await request();
  }
  if (response.status === 401 || response.status === 403) {
    throw new Error(
      "Apple Music rejected the connection. Reconnect your Apple Music account.",
    );
  }
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    const path = new URL(rawUrl).pathname;
    throw new Error(
      `Apple Music API ${path} failed with HTTP ${response.status}${detail ? `: ${detail.slice(0, 400)}` : ""}`,
    );
  }
  const body = asRecord(await response.json().catch(() => null));
  if (!body) throw new Error("Apple Music returned an invalid response.");
  return body;
}

function absoluteAppleUrl(url: string): string {
  return url.startsWith("http") ? url : `${APPLE_MUSIC_API}${url}`;
}

function nextPage(body: JsonRecord): string | null {
  const next = stringValue(body.next);
  return next ? absoluteAppleUrl(next) : null;
}

export async function fetchAppleMusicPlaylists(
  signal?: AbortSignal,
): Promise<AppleMusicPlaylistInfo[]> {
  const playlists: AppleMusicPlaylistInfo[] = [];
  let url: string | null =
    `${APPLE_MUSIC_API}/v1/me/library/playlists?limit=100`;
  let pages = 0;
  while (url && pages < MAX_PAGES) {
    const page = await appleMusicFetch(url, signal);
    for (const item of asArray(page.data)) {
      const playlist = mapAppleMusicLibraryPlaylist(item);
      if (playlist) playlists.push(playlist);
    }
    url = nextPage(page);
    pages += 1;
  }
  return playlists;
}

export async function fetchAppleMusicAccountPlaylist(
  playlistId: string,
  signal?: AbortSignal,
): Promise<AppleMusicAccountPlaylist> {
  const encoded = encodeURIComponent(playlistId);
  const metaBody = await appleMusicFetch(
    `${APPLE_MUSIC_API}/v1/me/library/playlists/${encoded}`,
    signal,
  );
  const tracks: ClientImportedTrack[] = [];
  let url: string | null =
    `${APPLE_MUSIC_API}/v1/me/library/playlists/${encoded}/tracks?limit=100`;
  let pages = 0;
  while (url && pages < MAX_PAGES) {
    const page = await appleMusicFetch(url, signal);
    appendAppleMusicTracks(tracks, asArray(page.data));
    url = nextPage(page);
    pages += 1;
  }

  if (tracks.length === 0)
    throw new Error("No tracks found in the Apple Music playlist.");
  const resource = asRecord(asArray(metaBody.data)[0]);
  const meta = resource
    ? appleMusicPlaylistMeta(resource)
    : { title: "Apple Music playlist" };
  return { ...meta, tracks };
}
