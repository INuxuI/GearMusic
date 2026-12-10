import type { AlbumDetails, CatalogPlaylistDetails } from "@/shared/contracts";
import { isYoutubeSignedIn } from "../auth/youtubeAuthSession";
import { fetchYoutubeAccountPlaylist } from "../account/accountPlaylistDetails";
import { isAccountPlaylistId } from "../account/accountPlaylists";
import { InnertubeError, postInnertube } from "./innertubeClient";
import {
  mapInnertubeAlbumDetails,
  mapInnertubeAlbumPlaylistDetails,
  mapInnertubePlaylistDetails,
} from "./innertubeCollectionMapper";

const ALBUM_PLAYLIST_PREFIX = "OLAK5uy_";
const PL_ALBUM_PLAYLIST_PREFIX = `PL${ALBUM_PLAYLIST_PREFIX}`;
const ALBUM_BROWSE_ID = /MPREb_[\w-]+/;

function browse(browseId: string, signal?: AbortSignal): Promise<unknown> {
  return postInnertube("browse", { browseId }, { signal });
}

function notFound(entity: string): InnertubeError {
  return new InnertubeError(`${entity} was not found.`, 404);
}

export function normalizeAlbumPlaylistId(id: string): string {
  return id.startsWith(PL_ALBUM_PLAYLIST_PREFIX) ? id.slice(2) : id;
}

export function isAlbumPlaylistId(id: string): boolean {
  return normalizeAlbumPlaylistId(id).startsWith(ALBUM_PLAYLIST_PREFIX);
}

async function resolveAlbumBrowseId(
  albumId: string,
  signal?: AbortSignal,
): Promise<string> {
  if (!isAlbumPlaylistId(albumId)) return albumId;
  const body = await browse(`VL${normalizeAlbumPlaylistId(albumId)}`, signal);
  const browseId = JSON.stringify(body).match(ALBUM_BROWSE_ID)?.[0];
  if (!browseId) throw notFound("Album");
  return browseId;
}

export async function getAlbum(
  albumId: string,
  signal?: AbortSignal,
): Promise<AlbumDetails> {
  const browseId = await resolveAlbumBrowseId(albumId, signal);
  const album = mapInnertubeAlbumDetails(
    browseId,
    await browse(browseId, signal),
  );
  if (!album) throw notFound("Album");
  return album;
}

export async function getPlaylist(
  playlistId: string,
  signal?: AbortSignal,
): Promise<CatalogPlaylistDetails> {
  if (isYoutubeSignedIn() && isAccountPlaylistId(playlistId)) {
    const playlist = await fetchYoutubeAccountPlaylist(playlistId, signal);
    if (playlist) return playlist;
  }
  // Album playlists (OLAK5uy_) have no header of their own: YouTube only
  // returns the track shelf, so map them through the album page instead.
  if (isAlbumPlaylistId(playlistId)) {
    const albumId = await resolveAlbumBrowseId(playlistId, signal);
    const playlist = mapInnertubeAlbumPlaylistDetails(
      playlistId,
      albumId,
      await browse(albumId, signal),
    );
    if (!playlist) throw notFound("Playlist");
    return playlist;
  }
  const browseId = /^(VL|MPRE|UC|FE)/.test(playlistId)
    ? playlistId
    : `VL${playlistId}`;
  const playlist = mapInnertubePlaylistDetails(
    playlistId,
    await browse(browseId, signal),
  );
  if (!playlist) throw notFound("Playlist");
  return playlist;
}
