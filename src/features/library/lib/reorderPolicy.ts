import type { TrackSortOption } from "../ui/TrackSort";

interface ReorderRowContext {
  /** true when the row belongs to the Liked Music playlist */
  isLikesMode: boolean;
  /** true when a search filters the list; reordering would be ambiguous */
  isFiltering: boolean;
  sortOption: TrackSortOption;
  /** playlist rows can only be reordered through their backend item id */
  hasPlaylistItemId: boolean;
  /** false while the playlist is still loading or was not found */
  hasPlaylist: boolean;
}

/**
 * Whether a playlist row can be picked up and dragged.
 *
 * Computed sorts (title, duration, date added, YouTube order) display an order
 * that does not match the stored one, so dragging is ambiguous and stays off.
 * "default" and "manual" both keep the stored order and remain draggable — the
 * Manual menu entry explicitly promises drag-to-reorder.
 */
export function canReorderRow({
  isLikesMode,
  isFiltering,
  sortOption,
  hasPlaylistItemId,
  hasPlaylist,
}: ReorderRowContext): boolean {
  if (!hasPlaylist || isFiltering) return false;
  if (isLikesMode) return sortOption === "manual";
  return (
    hasPlaylistItemId && (sortOption === "default" || sortOption === "manual")
  );
}

interface ReorderableEntry {
  playlistItemId?: string;
}

/**
 * Backend anchor for a track dropped at `toIndex`: the next row that actually
 * has an item id. Local-mirror rows are prepended to the list and cannot be
 * addressed by the playlist API, so they are skipped instead of turning the
 * drop into "move to the end". `null` means the track becomes last.
 */
export function resolveBeforeItemId(
  entries: ReorderableEntry[],
  toIndex: number,
): string | null {
  for (let index = toIndex + 1; index < entries.length; index += 1) {
    const id = entries[index]?.playlistItemId;
    if (id) return id;
  }
  return null;
}
