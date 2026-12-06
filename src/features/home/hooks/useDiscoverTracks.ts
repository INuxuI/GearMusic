import { api, toClientTrack } from "@/shared/api";
import type { Track } from "@/shared/types";
import { freshFor, useCachedResource } from "@/shared/cache/useCachedResource";

const DISCOVER_LIMIT = 10;
const DISCOVER_POLICY = {
  isFresh: freshFor(30 * 60_000),
  maxAgeMs: 24 * 60 * 60_000,
};

/** Public "popular right now" tracks — no GearMusic account required. */
export function useDiscoverTracks() {
  const { data, isLoading } = useCachedResource<Track[]>(
    "home:discover-tracks",
    () =>
      api
        .getPopularTracks("12h", DISCOVER_LIMIT)
        .then((response) =>
          (response.items ?? []).map((entry) => toClientTrack(entry.track)),
        ),
    DISCOVER_POLICY,
  );

  return { tracks: data ?? [], isLoading };
}
