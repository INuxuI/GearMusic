import {
  Link,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import {
  useCallback,
  useEffect,
  useState,
  useMemo,
  useRef,
  Suspense,
} from "react";
import CollectionPageSkeleton from "./CollectionPageSkeleton";
import {
  AddLine,
  PlayFill,
  Refresh2Line,
  ShareForwardLine,
  PlaylistFill,
  CheckLine,
  More1Fill,
} from "@mingcute/react";
import { LuShuffle } from "react-icons/lu";
import Button from "@/shared/ui/Button";
import SongCardWithMenu from "@/features/player/ui/SongCardWithMenu";
import CoverImage from "@/features/covers/ui/CoverImage";
import { preloadCoverArt } from "@/features/covers/lib/coverArt";
import { DailyMixCover } from "@/features/home";
import { playerEngine } from "@/features/player";
import { AnimatePresence, motion } from "framer-motion";
import {
  useToast,
  EntityHero,
  DropdownMenu,
  HERO_TITLE_CLASS,
  HERO_SUBTITLE_CLASS,
  HeroSubtitle,
  HeroMeta,
  HERO_BUTTON_CLASS,
  HERO_GLASS_BUTTON_CLASS,
  HERO_GLASS_CLASS,
  ListPanel,
  ReorderDropPlaceholder,
  FloatingDragCard,
} from "@/shared/ui";
import { usePageBackdrop } from "@/shared/lib";
import { useListReorder } from "@/shared/hooks";
import type { Track } from "@/shared/types";
import { useTranslation } from "@/languages";
import {
  localEntryKey,
  useYoutubeLikeMirrorStore,
} from "@/features/library/store/youtubeLikeMirrorStore";
import { toVideoId } from "@/shared/youtube";
import {
  orderLikedTracksCustom,
  trackKey,
  trackSignature,
  useLikedOrderStore,
} from "@/features/library/store/likedOrderStore";
import { canReorderRow } from "@/features/library/lib/reorderPolicy";
import { unmirrorLikeToYoutube } from "@/features/library/lib/mirrorLikeToYoutube";
import { reconcileLikedWithYoutube } from "@/features/library/lib/reconcileYoutubeLikes";
import { buildShareUrl } from "@/shared/utils/share";
import { useExternalItems } from "@/features/library/hooks";
import { getCachedYoutubePlaylists } from "@/features/library/hooks/useYoutubeLibraryItems";
import { getCachedSpotifyPlaylists } from "@/features/library/hooks/useSpotifyLibraryItems";
import { getCachedAppleMusicPlaylists } from "@/features/library/hooks/useAppleMusicLibraryItems";
import { usePinnedPlaylistsStore } from "@/features/library/store/pinnedPlaylistsStore";
import { useImportStore } from "@/features/library/store/importStore";
import { useCollection } from "../hooks/useCollection";
import { readCollectionPreview } from "../lib/collectionPreview";
import {
  useTrackSearch,
  TrackSearchField,
  TrackSearchEmpty,
} from "@/features/library/ui/TrackSearch";
import { useTrackSort, TrackSortMenu } from "@/features/library/ui/TrackSort";

const NO_TRACKS: Track[] = [];

/** Builds a Spotify playlist URL from an id saved by a Spotify connection. */
function spotifyPlaylistUrl(id: string): string | null {
  const bare = id.startsWith("spotify:playlist:")
    ? id.slice("spotify:playlist:".length)
    : id;
  const match = bare.match(/(?:playlist\/)?([a-zA-Z0-9]{22})(?:\?.*)?$/);
  return match ? `https://open.spotify.com/playlist/${match[1]}` : null;
}
const NO_LOCAL_ENTRIES: import("@/features/library/store/youtubeLikeMirrorStore").LocalYoutubeEntry[] =
  [];
const NO_HIDDEN_IDS: string[] = [];

function CollectionContent() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const typeParam = searchParams.get("type");
  const type = typeParam === "playlist" ? "playlist" : "album";
  const id = searchParams.get("id");
  const { t } = useTranslation();

  const location = useLocation();
  const preview = readCollectionPreview(location.state);
  const decodedId = id ? decodeURIComponent(id) : "";
  const spotifyPlaylistId =
    type === "playlist" && decodedId.startsWith("spotify:")
      ? decodedId.slice("spotify:".length)
      : null;
  const appleMusicPlaylistId =
    type === "playlist" && decodedId.startsWith("apple-music:")
      ? decodedId.slice("apple-music:".length)
      : null;
  // Spotify and Apple Music playlists are not in the GearMusic catalog — don't ask
  // the server for them (it returns a 500 and shows a misleading "Server error"
  // toast).
  const { data, loading, sync, reload } = useCollection(
    type,
    spotifyPlaylistId || appleMusicPlaylistId ? null : id,
  );
  usePageBackdrop(preview?.coverUrl || data?.coverUrl);
  const isSingleArtistAlbum = useMemo(() => {
    if (type === "playlist" || !data || data.tracks.length === 0) return false;
    const first = data.tracks[0].artists;
    return data.tracks.every((track) => track.artists === first);
  }, [type, data]);
  const entityType = type === "playlist" ? "playlist" : "album";
  const storedLocalEntries = useYoutubeLikeMirrorStore((state) =>
    decodedId ? state.entries[decodedId] : undefined,
  );
  const localEntries = storedLocalEntries ?? NO_LOCAL_ENTRIES;
  const realTracks = data?.tracks ?? NO_TRACKS;

  // A track that is already on YouTube must not also be shown as a local copy.
  const effectiveLocalEntries = useMemo(() => {
    const seen = new Set<string>();
    return localEntries.filter((entry) => {
      const key = localEntryKey(entry);
      if (seen.has(key)) return false;
      seen.add(key);
      const signature = trackSignature(entry.title, entry.artist);
      return !realTracks.some(
        (track) =>
          trackSignature(track.title, track.artists) === signature ||
          (entry.videoId !== null && toVideoId(track.id) === entry.videoId),
      );
    });
  }, [localEntries, realTracks]);
  const duplicateCount = localEntries.length - effectiveLocalEntries.length;
  const storedHiddenIds = useYoutubeLikeMirrorStore((state) =>
    decodedId ? state.hidden[decodedId] : undefined,
  );
  const hiddenIds = storedHiddenIds ?? NO_HIDDEN_IDS;
  const isDailyMix = Boolean(
    data?.isDailyMix ||
    (type === "playlist" &&
      (decodedId.startsWith("daily-mix") ||
        decodedId.startsWith("mix-") ||
        (id && (id.startsWith("daily-mix") || id.startsWith("mix-"))))),
  );

  const { data: savedPlaylists } = useExternalItems("playlist");
  const pinnedPlaylists = usePinnedPlaylistsStore((state) => state.items);

  const [imagesLoaded, setImagesLoaded] = useState(() => !loading && !!data);
  const [skeletonExited, setSkeletonExited] = useState(
    () => !loading && !!data,
  );

  const urlsToPreload = useMemo(() => {
    if (!data) return [];
    const urls = new Set<string>();
    if (data.coverUrl) urls.add(data.coverUrl);
    return Array.from(urls);
  }, [data]);

  useEffect(() => {
    if (loading || !data) {
      setImagesLoaded(false);
      setSkeletonExited(false);
      return;
    }
    if (urlsToPreload.length === 0) {
      setImagesLoaded(true);
      return;
    }
    let active = true;
    let settled = false;
    const timer = setTimeout(() => {
      if (active && !settled) {
        settled = true;
        setImagesLoaded(true);
      }
    }, 150);

    const promises = urlsToPreload.map((url) => preloadCoverArt(url));

    Promise.all(promises).then(() => {
      if (active && !settled) {
        settled = true;
        clearTimeout(timer);
        setImagesLoaded(true);
      }
    });

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [loading, data, urlsToPreload]);

  const isReady = !loading && !!data && imagesLoaded;
  const contentLayerRef = useRef<HTMLDivElement>(null);
  const swapsInPlace = Boolean(preview?.title);

  useEffect(() => {
    if (!isReady || skeletonExited) return;
    let timer: ReturnType<typeof setTimeout>;
    const settle = () => {
      const layer = contentLayerRef.current;
      const shown =
        !swapsInPlace ||
        !layer ||
        Number(getComputedStyle(layer).opacity) >= 0.99;
      if (shown) setSkeletonExited(true);
      else timer = setTimeout(settle, 120);
    };
    timer = setTimeout(settle, 250);
    return () => clearTimeout(timer);
  }, [isReady, skeletonExited, swapsInPlace]);

  const playbackContext = id
    ? `${entityType}:${decodedId}`
    : data?.title || null;

  const baseTracks = useMemo(
    () =>
      (data?.tracks ?? NO_TRACKS).filter(
        (track) => !hiddenIds.includes(track.id),
      ),
    [data?.tracks, hiddenIds],
  );
  const isLikesPlaylist = type === "playlist" && decodedId === "LM";
  const sort = useTrackSort(baseTracks, `${type}:${decodedId}`);
  // Subscribed so a drag in Liked Music re-applies the custom order right away.
  const likedCustomOrder = useLikedOrderStore((state) => state.customOrder);
  const sortedTracks = useMemo(
    () =>
      isLikesPlaylist && sort.option === "manual"
        ? orderLikedTracksCustom(sort.sorted, likedCustomOrder)
        : sort.sorted,
    [isLikesPlaylist, sort.option, sort.sorted, likedCustomOrder],
  );
  const search = useTrackSearch(sortedTracks, `${type}:${decodedId}`);
  const isFiltering = search.matches !== null;
  const visibleTracks = useMemo(
    () =>
      search.matches ?? sortedTracks.map((track, index) => ({ track, index })),
    [search.matches, sortedTracks],
  );

  // Local-only likes are shown at the top of the playlist, so include them in
  // the play queue together with the real playlist tracks.
  const localTracks = useMemo<Track[]>(
    () =>
      effectiveLocalEntries.map((entry) => ({
        id: entry.trackId,
        title: entry.title,
        artists: entry.artist,
        coverUrl: entry.coverUrl,
        durationMs: entry.durationMs,
        playCount: 0,
      })),
    [effectiveLocalEntries],
  );
  const queueWithLocals = useMemo(
    () => [
      ...localTracks,
      ...(data?.tracks ?? []).filter(
        (track) => !localTracks.some((local) => local.id === track.id),
      ),
    ],
    [localTracks, data?.tracks],
  );
  // album track numbers follow the release order, whatever the sort
  const trackNumberById = useMemo(() => {
    const map = new Map<string, number>();
    (data?.tracks ?? NO_TRACKS).forEach((track, index) =>
      map.set(track.id, index + 1),
    );
    return map;
  }, [data?.tracks]);

  const handleSearchSubmit = useCallback(() => {
    const first = search.matches?.[0];
    if (!data || !first) return;
    playerEngine.playTrack(
      first.track,
      sortedTracks,
      playbackContext,
      data.coverUrl,
    );
  }, [search.matches, data, sortedTracks, playbackContext]);

  const { toast } = useToast();
  const [addedToQueue, setAddedToQueue] = useState(false);

  const handlePlayAll = () => {
    if (!data || sortedTracks.length === 0) return;
    const [first] = sortedTracks;
    playerEngine.clearQueue();
    playerEngine.playTrack(first, sortedTracks, playbackContext, data.coverUrl);
  };

  const handleShufflePlay = useCallback(() => {
    if (!data || data.tracks.length === 0) return;
    playerEngine.clearQueue();
    void playerEngine.playShuffled(data.tracks, playbackContext, data.coverUrl);
  }, [data, playbackContext]);

  const handleAddToQueue = useCallback(() => {
    if (!data || sortedTracks.length === 0) return;
    for (const track of sortedTracks) {
      playerEngine.addToQueue(track);
    }
    toast(t("collection.added_to_queue"), "info", {
      description: data.title || undefined,
    });
    setAddedToQueue(true);
    const timer = setTimeout(() => {
      setAddedToQueue(false);
    }, 1200);
    return () => clearTimeout(timer);
  }, [data, sortedTracks, toast, t]);

  const handleSyncPlaylist = () => {
    if (!decodedId || !data) return;
    sync();
    toast(t("collection.syncing"), "info", {
      description: data.title,
    });
    if (decodedId === "LM") {
      void reconcileLikedWithYoutube()
        .then(({ added, removed }) => {
          toast(t("collection.likes_synced"), "checkmark", {
            description: t("collection.likes_synced_detail", {
              added,
              removed,
            }),
          });
        })
        .catch(() => {});
    }
  };

  const handleShare = () => {
    if (typeof navigator !== "undefined" && navigator.clipboard && decodedId) {
      navigator.clipboard.writeText(buildShareUrl(entityType, decodedId));
      toast(t("common.link_copied"), "checkmark", {
        description: data?.title || undefined,
      });
    }
  };

  const scrollRef = useRef<HTMLDivElement>(null);
  const trackListContainerRef = useRef<HTMLDivElement>(null);

  const handleReorderCommit = useCallback(
    (fromIndex: number, toIndex: number) => {
      if (!isLikesPlaylist || sort.option !== "manual" || fromIndex === toIndex)
        return;
      const nextList = [...sortedTracks];
      const [item] = nextList.splice(fromIndex, 1);
      nextList.splice(toIndex, 0, item);
      useLikedOrderStore.getState().setCustomOrder(nextList.map(trackKey));
      toast(t("common.changes_saved"), "checkmark");
    },
    [isLikesPlaylist, sort.option, sortedTracks, toast, t],
  );

  const {
    isDragging,
    dragIndex,
    dropIndex,
    draggedItem,
    pointerPos,
    grabOffset,
    itemWidth,
    handleCardGrab,
  } = useListReorder<Track>({
    items: sortedTracks,
    scrollContainerRef: scrollRef,
    listContainerRef: trackListContainerRef,
    itemHeight: 64,
    onReorder: handleReorderCommit,
    edgeThreshold: 80,
    maxScrollSpeed: 22,
  });

  // results start at the top, not wherever the full list was scrolled to
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [search.activeQuery, sort.option, sort.reversed]);

  if (!loading && !data) {
    const saved = savedPlaylists.find((item) => item.id === decodedId);
    const spotifyAccountId = spotifyPlaylistId;
    const spotifyCached = spotifyAccountId
      ? getCachedSpotifyPlaylists().find((item) => item.id === spotifyAccountId)
      : undefined;
    const appleMusicCached = appleMusicPlaylistId
      ? getCachedAppleMusicPlaylists().find(
          (item) => item.id === appleMusicPlaylistId,
        )
      : undefined;
    const youtube = getCachedYoutubePlaylists().find(
      (item) => item.id === decodedId,
    );
    const pinned = pinnedPlaylists.find((item) => item.id === decodedId);
    const fallback = saved
      ? {
          title: saved.title,
          subtitle: saved.subtitle,
          coverUrl: saved.imageUrl || saved.coverUrls?.[0] || "",
        }
      : spotifyCached
        ? {
            title: spotifyCached.title,
            subtitle: spotifyCached.subtitle ?? "Spotify",
            coverUrl: spotifyCached.imageUrl ?? "",
          }
        : appleMusicCached
          ? {
              title: appleMusicCached.title,
              subtitle: appleMusicCached.subtitle ?? "Apple Music",
              coverUrl: appleMusicCached.imageUrl ?? "",
            }
          : youtube
            ? {
                title: youtube.title,
                subtitle:
                  youtube.subtitle || t("settings.tabs.youtube") || "YouTube",
                coverUrl: youtube.thumbnailUrl ?? "",
              }
            : pinned
              ? {
                  title: pinned.title,
                  subtitle: "",
                  coverUrl: pinned.coverUrls[0] ?? pinned.coverUrl ?? "",
                }
              : null;
    const display = fallback ?? preview;
    const savedSpotifyUrl =
      type === "playlist" && saved
        ? saved.sourceUrl && /spotify/i.test(saved.sourceUrl)
          ? saved.sourceUrl
          : /spotify/i.test(saved.subtitle)
            ? spotifyPlaylistUrl(decodedId)
            : null
        : null;
    const accountImportTarget = spotifyAccountId
      ? `spotify-account:${spotifyAccountId}`
      : appleMusicPlaylistId
        ? `apple-music-account:${appleMusicPlaylistId}`
        : savedSpotifyUrl;
    const importHint = appleMusicPlaylistId
      ? t("collection.apple_music_import_hint")
      : spotifyAccountId || savedSpotifyUrl
        ? t("collection.spotify_import_hint")
        : null;
    const importLabel = appleMusicPlaylistId
      ? t("collection.import_apple_music_and_play")
      : t("collection.import_and_play");

    return (
      <div className="h-full w-full bg-transparent flex items-center justify-center p-[20px]">
        <div className="flex max-w-[420px] flex-col items-center gap-[16px] rounded-panel bg-fill px-[28px] py-[30px] text-center">
          <div className="relative h-[96px] w-[96px] shrink-0 overflow-hidden rounded-item bg-border-alpha-14">
            {display?.coverUrl ? (
              <CoverImage
                src={display.coverUrl}
                alt={display.title ?? ""}
                fill
                sizes="96px"
                className="object-cover"
                draggable={false}
                unoptimized
              />
            ) : null}
          </div>
          <div className="flex flex-col gap-[4px]">
            <h2 className="m-0 text-heading font-[600] text-text-primary">
              {display?.title || t("collection.not_found")}
            </h2>
            {display?.subtitle ? (
              <p className="m-0 text-body text-text-tertiary">
                {display.subtitle}
              </p>
            ) : null}
          </div>
          <p className="m-0 text-body leading-[1.5] text-text-secondary">
            {importHint ?? t("collection.saved_only")}
          </p>
          {accountImportTarget ? (
            <button
              type="button"
              onClick={() => {
                void useImportStore
                  .getState()
                  .startImport(accountImportTarget)
                  .catch(() => undefined);
                navigate("/");
              }}
              className={HERO_BUTTON_CLASS}
            >
              {importLabel}
            </button>
          ) : null}
          {!accountImportTarget && localEntries.length === 0 ? (
            <button
              type="button"
              onClick={reload}
              className="rounded-control bg-fill-strong px-[14px] py-[7px] text-label text-text-primary cursor-pointer border-none hover:bg-border-alpha-33"
            >
              {t("common.retry")}
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  const isAlbum = type !== "playlist";

  return (
    <div className="relative h-full w-full overflow-hidden bg-transparent">
      <div className="relative z-1 grid grid-cols-1 w-full h-full min-h-0 overflow-hidden">
        {data && (
          <div
            className={`col-start-1 row-start-1 w-full h-full min-h-0 overflow-hidden ${
              swapsInPlace
                ? "relative z-20 transition-opacity duration-[180ms] ease-out"
                : "transition-opacity duration-200 ease-out"
            } ${isReady ? "opacity-100" : "opacity-0 pointer-events-none"}`}
            ref={contentLayerRef}
            onTransitionEnd={(event) => {
              if (
                swapsInPlace &&
                isReady &&
                event.target === event.currentTarget
              )
                setSkeletonExited(true);
            }}
          >
            <div
              ref={scrollRef}
              data-no-window-drag
              className="relative z-10 flex flex-col h-full w-full min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain box-border pt-(--page-inset-top) pb-(--page-inset-bottom)"
              style={{ willChange: "scroll-position" }}
            >
              <div
                className="shrink-0 pl-[16px] pr-[12px] pt-[8px]"
                data-no-window-drag
              >
                <EntityHero
                  cover={
                    data.coverUrl ? (
                      isDailyMix ? (
                        <DailyMixCover
                          coverUrl={data.coverUrl}
                          mixNumber={data.title.match(/\d+/)?.[0] ?? "1"}
                          imageLoaded={imagesLoaded}
                        />
                      ) : (
                        <CoverImage
                          src={data.coverUrl}
                          alt={data.title}
                          fill
                          sizes="180px"
                          className="object-cover"
                          draggable={false}
                        />
                      )
                    ) : (
                      <PlaylistFill
                        size={48}
                        className="text-border-alpha-33"
                      />
                    )
                  }

                  title={<h1 className={HERO_TITLE_CLASS}>{data.title}</h1>}
                  subtitle={
                    data.artists && data.artists.length > 0 ? (
                      <p
                        className={`${HERO_SUBTITLE_CLASS} flex items-center flex-wrap gap-x-[4px]`}
                      >
                        {data.artists.map((artist, i) => (
                          <span
                            key={artist.id || i}
                            className="inline-flex items-center"
                          >
                            {artist.id ? (
                              <Link
                                to={`/artist?id=${encodeURIComponent(artist.id)}`}
                                className="text-text-secondary hover:text-text-primary transition-colors no-underline"
                              >
                                {artist.name}
                              </Link>
                            ) : (
                              <span>{artist.name}</span>
                            )}
                            {i < data.artists!.length - 1 && (
                              <span className="text-text-tertiary ml-[2px]">
                                ,
                              </span>
                            )}
                          </span>
                        ))}
                      </p>
                    ) : data.author ? (
                      <p className={HERO_SUBTITLE_CLASS}>{data.author}</p>
                    ) : data.description ? (
                      <HeroSubtitle text={data.description} />
                    ) : undefined
                  }
                  meta={
                    <HeroMeta
                      items={[
                        data.year,
                        `${data.tracks.length} ${t("collection.tracks_count")}`,
                        (() => {
                          const totalMs = data.tracks.reduce(
                            (acc, t) => acc + (t.durationMs || 0),
                            0,
                          );
                          const totalMins = Math.floor(totalMs / 60000);
                          if (totalMins > 60) {
                            return `${Math.floor(totalMins / 60)} ${t("collection.hr")} ${totalMins % 60} ${t("collection.min")}`;
                          }
                          const totalSecs = Math.floor(
                            (totalMs % 60000) / 1000,
                          );
                          return `${totalMins} ${t("collection.min")} ${totalSecs} ${t("collection.sec")}`;
                        })(),
                      ]}
                    />
                  }
                  actions={
                    <>
                      <Button
                        variant="primary"
                        onClick={handlePlayAll}
                        disabled={!data || data.tracks.length === 0}
                        className={`${HERO_BUTTON_CLASS} px-[22px]`}
                      >
                        <PlayFill size={16} />
                        <span>{t("common.play_all")}</span>
                      </Button>
                      <Button
                        variant="secondary"
                        onClick={handleShufflePlay}
                        disabled={!data || data.tracks.length === 0}
                        className={`${HERO_BUTTON_CLASS} ${HERO_GLASS_BUTTON_CLASS} !w-[52px] !p-0 text-text-primary`}
                        title={t("common.shuffle")}
                      >
                        <LuShuffle size={18} />
                      </Button>
                    </>
                  }
                  trailingActions={
                    <>
                      <TrackSearchField
                        search={search}
                        totalCount={data.tracks.length}
                        placeholder={t(
                          isAlbum
                            ? "track_search.placeholder_album"
                            : "track_search.placeholder_playlist",
                        )}
                        onSubmit={handleSearchSubmit}
                        className={HERO_GLASS_CLASS}
                      />
                      <Button
                        variant="secondary"
                        onClick={handleAddToQueue}
                        disabled={!data || data.tracks.length === 0}
                        className={`${HERO_BUTTON_CLASS} ${HERO_GLASS_BUTTON_CLASS} px-[22px] ${
                          // optical centring: with three icon buttons beside it the label reads 1px right
                          !isDailyMix ? "[&>*]:-translate-x-px" : ""
                        }`}
                        title={t("common.add_to_queue")}
                      >
                        <AnimatePresence mode="wait">
                          {addedToQueue ? (
                            <motion.span
                              key="check"
                              initial={{ opacity: 0, scale: 0.5 }}
                              animate={{ opacity: 1, scale: 1 }}
                              exit={{ opacity: 0, scale: 0.5 }}
                              transition={{ duration: 0.08 }}
                              className="flex items-center justify-center text-emerald-400 shrink-0"
                            >
                              <CheckLine size={16} />
                            </motion.span>
                          ) : (
                            <motion.span
                              key="add"
                              initial={{ opacity: 0, scale: 0.5 }}
                              animate={{ opacity: 1, scale: 1 }}
                              exit={{ opacity: 0, scale: 0.5 }}
                              transition={{ duration: 0.08 }}
                              className="flex items-center justify-center shrink-0"
                            >
                              <AddLine size={16} />
                            </motion.span>
                          )}
                        </AnimatePresence>
                        <span className="truncate">
                          {t("common.add_to_queue")}
                        </span>
                      </Button>
                      <TrackSortMenu
                        sort={sort}
                        disabled={!data || data.tracks.length < 2}
                      />
                      {!isDailyMix && (
                        <DropdownMenu
                          trigger={
                            <Button
                              variant="secondary"
                              className={`${HERO_BUTTON_CLASS} ${HERO_GLASS_BUTTON_CLASS} !w-[52px] !p-0 text-text-primary`}
                              title={t("common.more")}
                            >
                              <More1Fill size={20} />
                            </Button>
                          }
                          items={[
                            {
                              id: "sync",
                              icon: <Refresh2Line size={16} />,
                              label: t("collection.sync_playlist"),
                              onClick: handleSyncPlaylist,
                            },
                            {
                              id: "share",
                              icon: <ShareForwardLine size={16} />,
                              label: t("common.share"),
                              onClick: handleShare,
                            },
                          ]}
                        />
                      )}
                    </>
                  }
                />
              </div>

              {duplicateCount > 0 ? (
                <div className="mb-[10px] flex items-center justify-between gap-[12px] rounded-control bg-fill px-[14px] py-[10px]">
                  <span className="text-body text-text-secondary">
                    {t("collection.duplicates_found", {
                      count: duplicateCount,
                    })}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const keep = new Set(
                        effectiveLocalEntries.map((entry) =>
                          localEntryKey(entry),
                        ),
                      );
                      localEntries
                        .filter((entry) => !keep.has(localEntryKey(entry)))
                        .forEach((entry) =>
                          useYoutubeLikeMirrorStore
                            .getState()
                            .removeLocal(decodedId, entry.trackId),
                        );
                    }}
                    className="shrink-0 rounded-control bg-fill-strong px-[10px] py-[5px] text-body text-text-primary border-none cursor-pointer"
                  >
                    {t("collection.remove_duplicates")}
                  </button>
                </div>
              ) : null}

              <ListPanel>
                <section>
                  {search.matches &&
                  search.matches.length === 0 &&
                  effectiveLocalEntries.length === 0 ? (
                    <TrackSearchEmpty
                      query={search.activeQuery}
                      onClear={() => search.setQuery("")}
                    />
                  ) : (
                    <div className="flex flex-col">
                      {type === "playlist"
                        ? effectiveLocalEntries
                            .filter((entry) => {
                              const query = search.activeQuery
                                ?.toLowerCase()
                                .trim();
                              return (
                                !query ||
                                entry.title.toLowerCase().includes(query) ||
                                entry.artist.toLowerCase().includes(query)
                              );
                            })
                            .map((entry, localIndex) => (
                              <SongCardWithMenu
                                key={`local:${entry.trackId}`}
                                id={entry.trackId}
                                title={entry.title}
                                artists={entry.artist}
                                coverUrl={entry.coverUrl || data.coverUrl}
                                highlight={search.activeQuery || undefined}
                                duration={
                                  entry.durationMs
                                    ? `${Math.floor(entry.durationMs / 60000)}:${Math.floor(
                                        (entry.durationMs % 60000) / 1000,
                                      )
                                        .toString()
                                        .padStart(2, "0")}`
                                    : undefined
                                }
                                durationMs={entry.durationMs}
                                onRemoveFromPlaylistLocal={() => {
                                  if (decodedId === "LM") {
                                    void unmirrorLikeToYoutube(entry.trackId);
                                  } else {
                                    useYoutubeLikeMirrorStore
                                      .getState()
                                      .removeLocal(decodedId, entry.trackId);
                                  }
                                  toast(
                                    t("common.removed_from_playlist"),
                                    "info",
                                    {
                                      description: entry.title,
                                    },
                                  );
                                }}
                                trailingAction={
                                  entry.videoId === null ? (
                                    <span className="shrink-0 rounded-control bg-fill-strong px-[7px] py-[2px] text-caption text-text-tertiary">
                                      {t("player.youtube_local_badge")}
                                    </span>
                                  ) : undefined
                                }
                                onPlay={() =>
                                  playerEngine.playTrack(
                                    {
                                      id: entry.trackId,
                                      title: entry.title,
                                      artists: entry.artist,
                                      coverUrl: entry.coverUrl,
                                      durationMs: entry.durationMs,
                                      playCount: 0,
                                    },
                                    queueWithLocals,
                                    playbackContext,
                                    data.coverUrl,
                                    localIndex,
                                  )
                                }
                              />
                            ))
                        : null}
                      <div ref={trackListContainerRef} className="relative">
                        {isDragging && dropIndex !== null && (
                          <div
                            style={{
                              position: "absolute",
                              top: 0,
                              left: 0,
                              width: "100%",
                              height: "64px",
                              transform: `translateY(${dropIndex * 64}px)`,
                              transition:
                                "transform 180ms cubic-bezier(0.2, 0, 0, 1)",
                              pointerEvents: "none",
                              zIndex: 0,
                            }}
                            className="px-0 py-[2px]"
                          >
                            <ReorderDropPlaceholder />
                          </div>
                        )}
                        {visibleTracks.map(({ track, index }) => {
                          const isThisDragged =
                            isDragging && index === dragIndex;
                          let shiftY = 0;
                          if (
                            isDragging &&
                            dragIndex !== null &&
                            dropIndex !== null &&
                            index !== dragIndex
                          ) {
                            if (dragIndex < dropIndex) {
                              if (index > dragIndex && index <= dropIndex)
                                shiftY = -64;
                            } else if (dragIndex > dropIndex) {
                              if (index >= dropIndex && index < dragIndex)
                                shiftY = 64;
                            }
                          }
                          const canReorder =
                            isLikesPlaylist &&
                            canReorderRow({
                              isLikesMode: true,
                              isFiltering,
                              sortOption: sort.option,
                              hasPlaylistItemId: Boolean(track.playlistItemId),
                              hasPlaylist: true,
                            });

                          return (
                            <div
                              key={track.id}
                              data-reorder-item
                              style={{
                                position: "relative",
                                zIndex: 1,
                                transform: shiftY
                                  ? `translateY(${shiftY}px)`
                                  : undefined,
                                transition: isDragging
                                  ? "transform 180ms cubic-bezier(0.2, 0, 0, 1)"
                                  : undefined,
                                opacity: isThisDragged ? 0 : 1,
                              }}
                            >
                              <SongCardWithMenu
                                id={track.id}
                                title={track.title}
                                artists={track.artists}
                                artistId={track.artistId}
                                artistList={track.artistList}
                                coverUrl={track.coverUrl || data.coverUrl}
                                highlight={search.activeQuery || undefined}
                                trackNumber={
                                  isAlbum
                                    ? (trackNumberById.get(track.id) ??
                                      index + 1)
                                    : undefined
                                }
                                duration={
                                  track.durationMs
                                    ? `${Math.floor(track.durationMs / 60000)}:${Math.floor(
                                        (track.durationMs % 60000) / 1000,
                                      )
                                        .toString()
                                        .padStart(2, "0")}`
                                    : undefined
                                }
                                durationMs={track.durationMs}
                                explicit={track.explicit}
                                hideArtists={isSingleArtistAlbum}
                                showReorderHandle={canReorder}
                                onGrabStart={
                                  canReorder && !isDragging
                                    ? (e) => handleCardGrab(index, track, e)
                                    : undefined
                                }
                                onRemoveFromPlaylistLocal={
                                  type === "playlist" && decodedId
                                    ? () => {
                                        if (decodedId === "LM") {
                                          void unmirrorLikeToYoutube(track.id);
                                        } else {
                                          useYoutubeLikeMirrorStore
                                            .getState()
                                            .hideTrack(decodedId, track.id);
                                        }
                                        toast(
                                          t("common.removed_from_playlist"),
                                          "info",
                                          {
                                            description: track.title,
                                          },
                                        );
                                      }
                                    : undefined
                                }
                                onPlay={() =>
                                  playerEngine.playTrack(
                                    track,
                                    sortedTracks,
                                    playbackContext,
                                    data.coverUrl,
                                  )
                                }
                              />
                            </div>
                          );
                        })}
                      </div>
                      {isDragging && draggedItem && (
                        <FloatingDragCard
                          x={pointerPos.x}
                          y={pointerPos.y}
                          offsetX={grabOffset.x}
                          offsetY={grabOffset.y}
                          width={itemWidth}
                        >
                          <SongCardWithMenu
                            id={draggedItem.id}
                            title={draggedItem.title}
                            artists={draggedItem.artists}
                            artistId={draggedItem.artistId}
                            artistList={draggedItem.artistList}
                            coverUrl={draggedItem.coverUrl || data.coverUrl}
                            duration={
                              draggedItem.durationMs
                                ? `${Math.floor(draggedItem.durationMs / 60000)}:${String(
                                    Math.floor(
                                      (draggedItem.durationMs % 60000) / 1000,
                                    ),
                                  ).padStart(2, "0")}`
                                : undefined
                            }
                            durationMs={draggedItem.durationMs}
                            explicit={draggedItem.explicit}
                            className="bg-transparent"
                          />
                        </FloatingDragCard>
                      )}
                    </div>
                  )}
                </section>
              </ListPanel>
            </div>
          </div>
        )}

        {/* Direct Crossfade Skeleton Layer */}
        {!skeletonExited && (
          <div
            className={`col-start-1 row-start-1 w-full h-full overflow-hidden pointer-events-none ${
              swapsInPlace
                ? "z-0"
                : `z-10 transition-opacity duration-200 ease-out ${
                    isReady ? "opacity-0" : "opacity-100"
                  }`
            }`}
            onTransitionEnd={(event) => {
              if (event.target === event.currentTarget) setSkeletonExited(true);
            }}
          >
            <CollectionPageSkeleton isAlbum={isAlbum} preview={preview} />
          </div>
        )}
      </div>
    </div>
  );
}

export default function CollectionPage() {
  return (
    <Suspense fallback={<CollectionPageSkeleton />}>
      <CollectionContent />
    </Suspense>
  );
}
