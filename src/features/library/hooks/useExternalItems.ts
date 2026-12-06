import { useEffect, useMemo } from "react";
import { api, mediaUrl, toMaxQualityAvatarUrl } from "@/shared/api";
import {
  freshFor,
  revalidateResource,
  useCachedResource,
} from "@/shared/cache/useCachedResource";
import { useSessionOwner } from "@/features/home/hooks/sessionAwareLoad";
import type { LibraryItemViewModel } from "../types";
import {
  useLocalFavoritesStore,
  type LocalFavorite,
} from "../store/localFavoritesStore";

export type EntityType = "album" | "artist" | "playlist";

const EMPTY_ITEMS: LibraryItemViewModel[] = [];
const SAVED_ITEMS_POLICY = { isFresh: freshFor(5 * 60_000) };

function favoriteToItem(item: LocalFavorite): LibraryItemViewModel {
  const cover =
    item.type === "artist"
      ? toMaxQualityAvatarUrl(item.coverUrl)
      : item.coverUrl;
  const subtitle =
    item.type === "artist"
      ? "Artist"
      : item.type === "playlist"
        ? item.subtitle || "Playlist"
        : item.subtitle || (item.trackCount ? `${item.trackCount} tracks` : "");
  return {
    id: item.id,
    title: item.title,
    subtitle,
    imageUrl: cover,
    kind: item.type,
    href:
      item.type === "artist"
        ? `/artist?id=${encodeURIComponent(item.id)}`
        : item.type === "playlist"
          ? `/collection?type=playlist&id=${encodeURIComponent(item.id)}`
          : `/collection?type=album&id=${encodeURIComponent(item.id)}`,
    addedAt: item.savedAt,
    ...(item.trackCount ? { trackCount: item.trackCount } : {}),
    isOwned: false,
  };
}

async function loadSavedItems(
  type: EntityType,
): Promise<LibraryItemViewModel[]> {
  const collectionType =
    type === "album" ? "albums" : type === "artist" ? "artists" : "playlists";
  const response = await api.listSavedCollections(collectionType);
  return response.items.map((entry: any) => {
    const value = entry[type];
    const rawCover = value.cover ? mediaUrl(value.cover.url) : "";
    const cover =
      type === "artist" ? toMaxQualityAvatarUrl(rawCover) : rawCover;
    const rawSourceUrl = [
      value.sourceUrl,
      value.externalUrl,
      value.spotifyUrl,
    ].find((candidate) => typeof candidate === "string");
    return {
      id: value.id,
      title: type === "artist" ? value.name : value.title,
      subtitle:
        type === "artist"
          ? "Artist"
          : type === "playlist"
            ? value.author ||
              (value.trackCount ? `${value.trackCount} tracks` : "Playlist")
            : [
                value.year,
                value.trackCount ? `${value.trackCount} tracks` : undefined,
              ]
                .filter(Boolean)
                .join(" • "),
      imageUrl: cover,
      kind: type,
      href:
        type === "artist"
          ? `/artist?id=${encodeURIComponent(value.id)}`
          : type === "playlist"
            ? `/collection?type=playlist&id=${encodeURIComponent(value.id)}`
            : `/collection?type=album&id=${encodeURIComponent(value.id)}`,
      addedAt: entry.savedAt,
      trackCount: value.trackCount,
      isOwned: false,
      ...(typeof rawSourceUrl === "string" ? { sourceUrl: rawSourceUrl } : {}),
    };
  });
}

export function useExternalItems(type: EntityType) {
  const owner = useSessionOwner();
  const key = `library:saved:${type}:${owner}`;
  const { data, isLoading } = useCachedResource(
    key,
    () => loadSavedItems(type),
    SAVED_ITEMS_POLICY,
  );
  const favorites = useLocalFavoritesStore((state) => state.items);

  useEffect(() => {
    const refresh = () =>
      void revalidateResource(key, () => loadSavedItems(type), { force: true });
    window.addEventListener("library:changed", refresh);
    return () => window.removeEventListener("library:changed", refresh);
  }, [key, type]);

  const items = useMemo(() => {
    const local = favorites
      .filter((item) => item.type === type)
      .map(favoriteToItem);
    const localIds = new Set(local.map((item) => item.id));
    const remote = (data ?? EMPTY_ITEMS).filter(
      (item) => !localIds.has(item.id),
    );
    return [...local, ...remote];
  }, [data, favorites, type]);

  // A local favorite is usable immediately, so do not hold the tab on a
  // skeleton while the unreachable server list is still being fetched.
  return { data: items, isLoading: isLoading && items.length === 0 };
}
