/**
 * YouTube's "Liked Music" playlist is generated from the like action; it is not
 * a real, editable playlist. Deleting or hiding it would remove the user's only
 * entry point to their likes, so every destructive path must refuse it.
 */
export const LIKED_MUSIC_PLAYLIST_ID = "LM";

export function isProtectedPlaylist(id: string | null | undefined): boolean {
  return id === LIKED_MUSIC_PLAYLIST_ID;
}
