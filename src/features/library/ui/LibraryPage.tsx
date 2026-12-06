import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import LibraryControls from "./LibraryControls";
import LibraryGrid, { LibraryGridSkeleton } from "./LibraryGrid";
import LibraryTabs from "./LibraryTabs";
import type {
  LibraryItemViewModel,
  LibraryTab,
  LibraryViewMode,
} from "../types";
import {
  usePlaylistsList,
  refreshPlaylists,
  invalidateYoutubePlaylists,
  invalidateSpotifyPlaylists,
  invalidateAppleMusicPlaylists,
  useExternalItems,
  useYoutubeLibraryItems,
  useSpotifyLibraryItems,
  useAppleMusicLibraryItems,
} from "../hooks";
import { useLikesCover } from "../hooks/useLikesCover";
import { useTranslation } from "@/languages";
import { useModalStore } from "../store/modalStore";
import { useImportStore } from "../store/importStore";
import { usePageBackdrop } from "@/shared/lib";
import ImportingPlaylistCard from "./ImportingPlaylistCard";
import OfflineMixCard from "./OfflineMixCard";
import { useHiddenPlaylistsStore } from "../store/hiddenPlaylistsStore";
import { usePinnedPlaylistsStore } from "../store/pinnedPlaylistsStore";
import { WifiOffLine } from "@mingcute/react";
import { useOfflineModeStore } from "@/features/connectivity";
import { goOnline } from "@/features/connectivity/engine/offlineController";

const PAGE_SIZE = 24;

interface TabState {
  query: string;
  visibleCount: number;
  loadingMore: boolean;
}

type LibraryState = Record<LibraryTab, TabState>;

const initialTabState: TabState = {
  query: "",
  visibleCount: PAGE_SIZE,
  loadingMore: false,
};

const initialState: LibraryState = {
  all: { ...initialTabState },
  playlists: { ...initialTabState },
  albums: { ...initialTabState },
  artists: { ...initialTabState },
};

function sortByRecent(items: LibraryItemViewModel[]) {
  const sorted = [...items];
  sorted.sort(
    (a, b) => new Date(b.addedAt).getTime() - new Date(a.addedAt).getTime(),
  );
  return sorted;
}

function OnlineLibraryPage() {
  const { t } = useTranslation();
  const likesCover = useLikesCover();
  usePageBackdrop(likesCover, { blur: 56, dim: 0.22 });
  const [activeTab, setActiveTab] = useState<LibraryTab>("all");
  const [stateByTab, setStateByTab] = useState<LibraryState>(initialState);
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [viewMode, setViewMode] = useState<LibraryViewMode>(() => {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem("gearmusic_library_view_mode");
      if (saved === "grid" || saved === "list") {
        return saved;
      }
    }
    return "grid";
  });

  const handleViewModeChange = useCallback((newMode: LibraryViewMode) => {
    setViewMode(newMode);
    localStorage.setItem("gearmusic_library_view_mode", newMode);
  }, []);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const timeoutRef = useRef<number | null>(null);
  const observerRef = useRef<IntersectionObserver | null>(null);

  const activeState = stateByTab[activeTab];
  const hasSearchQuery = activeState.query.trim().length > 0;
  const hiddenPlaylists = useHiddenPlaylistsStore((state) => state.hidden);

  const {
    data: playlistsData,
    error: playlistsError,
    isLoading: playlistsLoading,
  } = usePlaylistsList();

  const { data: albumItems = [], isLoading: albumsLoading } =
    useExternalItems("album");
  const { data: artistItems = [], isLoading: artistsLoading } =
    useExternalItems("artist");
  const {
    data: externalPlaylistItems = [],
    isLoading: externalPlaylistsLoading,
  } = useExternalItems("playlist");
  const youtubeItems = useYoutubeLibraryItems();
  const spotifyItems = useSpotifyLibraryItems();
  const appleMusicItems = useAppleMusicLibraryItems();
  const spotifyPlaylistItems = useMemo(
    () => spotifyItems.filter((item) => item.kind === "playlist"),
    [spotifyItems],
  );
  const appleMusicPlaylistItems = useMemo(
    () => appleMusicItems.filter((item) => item.kind === "playlist"),
    [appleMusicItems],
  );
  const youtubePlaylistItems = useMemo(
    () => youtubeItems.filter((item) => item.kind === "playlist"),
    [youtubeItems],
  );
  const youtubeAlbumItems = useMemo(
    () => youtubeItems.filter((item) => item.kind === "album"),
    [youtubeItems],
  );
  const isMobile =
    typeof document !== "undefined" &&
    document.documentElement.classList.contains("mobile-mode");
  const openCreatePlaylist = useModalStore((state) => state.openCreatePlaylist);

  const [refreshing, setRefreshing] = useState(false);
  const refreshLibraryPlaylists = useCallback(async () => {
    setRefreshing(true);
    try {
      // A failing source must not prevent the YouTube / Spotify caches from
      // being invalidated, otherwise the refresh button looks dead.
      await Promise.allSettled([
        usePinnedPlaylistsStore.persist.rehydrate(),
        useHiddenPlaylistsStore.persist.rehydrate(),
        refreshPlaylists(),
      ]);
      // The YouTube / Spotify hooks retry when their caches are invalidated.
      invalidateYoutubePlaylists();
      invalidateSpotifyPlaylists();
      invalidateAppleMusicPlaylists();
    } finally {
      setRefreshing(false);
    }
  }, []);

  // Refresh on launch and whenever the user switches library tabs.
  useEffect(() => {
    void refreshLibraryPlaylists();
  }, [activeTab, refreshLibraryPlaylists]);

  const playlistItems: LibraryItemViewModel[] = useMemo(() => {
    if (!playlistsData) return [];
    const list = playlistsData.playlists ?? [];
    return list.map((playlist) => ({
      id: playlist.id,
      title: playlist.title,
      subtitle: t("common.tracks", { count: playlist.trackCount }),
      imageUrl: playlist.coverUrl || "",
      coverUrls: playlist.coverUrls,
      kind: "playlist" as const,
      isOwned: true,
      href: `/library/playlist?id=${encodeURIComponent(playlist.id)}`,
      addedAt:
        playlist.updatedAt || playlist.createdAt || new Date().toISOString(),
    }));
  }, [playlistsData, t]);

  const initialLoading =
    playlistsLoading ||
    albumsLoading ||
    artistsLoading ||
    externalPlaylistsLoading;

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const tab = params.get("tab") as LibraryTab | null;
    if (tab && ["all", "playlists", "albums", "artists"].includes(tab)) {
      setActiveTab(tab);
    }
  }, []);

  const filteredItems = useMemo(() => {
    let source: LibraryItemViewModel[];
    if (activeTab === "all") {
      source = [
        ...playlistItems,
        ...externalPlaylistItems,
        ...youtubePlaylistItems,
        ...spotifyPlaylistItems,
        ...appleMusicPlaylistItems,
        ...albumItems,
        ...youtubeAlbumItems,
        ...artistItems,
      ];
    } else if (activeTab === "playlists") {
      source = [
        ...playlistItems,
        ...externalPlaylistItems,
        ...youtubePlaylistItems,
        ...spotifyPlaylistItems,
        ...appleMusicPlaylistItems,
      ];
    } else if (activeTab === "albums") {
      source = [...albumItems, ...youtubeAlbumItems];
    } else if (activeTab === "artists") {
      source = artistItems;
    } else {
      return [];
    }
    const filtered =
      debouncedQuery.length === 0
        ? source
        : source.filter((item) => {
            const haystack = `${item.title} ${item.subtitle}`.toLowerCase();
            return haystack.includes(debouncedQuery);
          });

    return sortByRecent(
      filtered.filter(
        (item) =>
          item.kind !== "playlist" || !hiddenPlaylists.includes(item.id),
      ),
    );
  }, [
    activeTab,
    debouncedQuery,
    playlistItems,
    externalPlaylistItems,
    youtubePlaylistItems,
    spotifyPlaylistItems,
    appleMusicPlaylistItems,
    albumItems,
    youtubeAlbumItems,
    artistItems,
    hiddenPlaylists,
  ]);

  const visibleItems = useMemo(
    () => filteredItems.slice(0, activeState.visibleCount),
    [activeState.visibleCount, filteredItems],
  );

  const hasMore = activeState.visibleCount < filteredItems.length;

  const setActiveTabState = useCallback(
    (update: Partial<TabState>) => {
      setStateByTab((prev) => ({
        ...prev,
        [activeTab]: { ...prev[activeTab], ...update },
      }));
    },
    [activeTab],
  );

  const loadMore = useCallback(() => {
    if (!hasMore || activeState.loadingMore) {
      return;
    }

    setActiveTabState({ loadingMore: true });
    if (timeoutRef.current) {
      window.clearTimeout(timeoutRef.current);
    }
    timeoutRef.current = window.setTimeout(() => {
      setStateByTab((prev) => ({
        ...prev,
        [activeTab]: {
          ...prev[activeTab],
          visibleCount: Math.min(
            prev[activeTab].visibleCount + PAGE_SIZE,
            filteredItems.length,
          ),
          loadingMore: false,
        },
      }));
    }, 190);
  }, [
    activeState.loadingMore,
    activeTab,
    filteredItems.length,
    hasMore,
    setActiveTabState,
  ]);

  const sentinelRef = useCallback(
    (node: HTMLDivElement | null) => {
      if (observerRef.current) {
        observerRef.current.disconnect();
      }

      if (!node || !hasMore || activeState.loadingMore) {
        return;
      }

      observerRef.current = new IntersectionObserver(
        (entries) => {
          if (entries[0]?.isIntersecting) {
            loadMore();
          }
        },
        { rootMargin: "900px 0px" },
      );
      observerRef.current.observe(node);
    },
    [activeState.loadingMore, hasMore, loadMore],
  );

  useEffect(() => {
    const normalized = activeState.query.trim().toLowerCase();
    const timer = window.setTimeout(
      () => {
        setDebouncedQuery(normalized.length === 0 ? "" : normalized);
      },
      normalized.length === 0 ? 0 : 220,
    );

    return () => {
      window.clearTimeout(timer);
    };
  }, [activeState.query]);

  useEffect(() => {
    return () => {
      if (timeoutRef.current) {
        window.clearTimeout(timeoutRef.current);
      }
      if (observerRef.current) {
        observerRef.current.disconnect();
      }
    };
  }, []);

  const importJob = useImportStore((state) => state.job);
  const showsPlaylists = activeTab === "playlists" || activeTab === "all";
  const isImporting =
    Boolean(importJob) &&
    (importJob?.status === "queued" ||
      importJob?.status === "running" ||
      importJob?.status === "finalizing" ||
      importJob?.status === "awaiting_decision");

  return (
    <div className="relative h-full w-full overflow-hidden">
      <div
        ref={scrollContainerRef}
        className="h-full w-full overflow-y-auto bg-transparent pb-(--page-inset-bottom)"
      >
        <div className="relative z-20 bg-transparent">
          <div className="px-[12px] pt-[11px] pb-[10px]">
            <h1 className="text-[26px] font-bold text-text-primary tracking-tight m-0 leading-tight">
              {t("library.title")}
            </h1>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-[10px] px-[12px] pb-[10px]">
            {!isMobile ? (
              <LibraryTabs activeTab={activeTab} onChange={setActiveTab} />
            ) : null}
            <button
              type="button"
              aria-label="Refresh playlists"
              title="Refresh playlists"
              onClick={() => void refreshLibraryPlaylists()}
              className="inline-flex h-[32px] w-[32px] shrink-0 cursor-pointer items-center justify-center rounded-control border-0 bg-transparent text-text-tertiary transition-colors hover:bg-border-alpha-14 hover:text-text-primary"
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
                className={refreshing ? "animate-spin" : ""}
                aria-hidden
              >
                <path d="M20 11a8 8 0 1 0-2.3 5.7" />
                <path d="M20 4v7h-7" />
              </svg>
            </button>
            <LibraryControls
              activeTab={activeTab}
              query={activeState.query}
              onQueryChange={(query) =>
                setActiveTabState({
                  query,
                  visibleCount: PAGE_SIZE,
                  loadingMore: false,
                })
              }
              viewMode={viewMode}
              onViewModeChange={handleViewModeChange}
              onCreatePlaylist={
                showsPlaylists ? () => openCreatePlaylist() : undefined
              }
              onImportSpotify={
                showsPlaylists
                  ? () => openCreatePlaylist("", null, true)
                  : undefined
              }
            />
          </div>
        </div>

        <div className="px-[12px] pt-[4px] pb-[20px]">
          {activeTab === "playlists" && playlistsError ? (
            <div className="mb-[10px] text-caption text-accent-secondary">
              {t("playlist.error_loading")}
            </div>
          ) : null}
          {initialLoading ? (
            <LibraryGridSkeleton viewMode={viewMode} />
          ) : (
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={`${activeTab}:${debouncedQuery || "all"}:${viewMode}`}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.12, ease: "easeOut" }}
              >
                <LibraryGrid
                  items={visibleItems}
                  loadingMore={activeState.loadingMore}
                  hasMore={hasMore}
                  hasSearchQuery={hasSearchQuery}
                  activeTab={activeTab}
                  viewMode={viewMode}
                  sentinelRef={sentinelRef}
                  prependNodes={
                    showsPlaylists &&
                    !hasSearchQuery &&
                    isImporting &&
                    importJob
                      ? [
                          <ImportingPlaylistCard
                            key={`importing-playlist-${importJob.id}`}
                            job={importJob}
                            viewMode={viewMode}
                          />,
                        ]
                      : undefined
                  }
                />
              </motion.div>
            </AnimatePresence>
          )}
        </div>
      </div>
    </div>
  );
}

function OfflineLibraryPage() {
  const { t } = useTranslation();
  const likesCover = useLikesCover();
  usePageBackdrop(likesCover, { blur: 56, dim: 0.22 });
  const source = useOfflineModeStore((state) => state.source);
  const checking = useOfflineModeStore((state) => state.checking);

  return (
    <div className="relative h-full w-full overflow-hidden">
      <div className="h-full w-full overflow-y-auto bg-transparent pb-(--page-inset-bottom)">
        <div className="px-[12px] pt-[11px] pb-[10px]">
          <h1
            className="text-[26px] font-bold text-text-primary tracking-tight m-0 leading-tight"
            style={{ fontFamily: "var(--font-sf)" }}
          >
            {t("library.title")}
          </h1>
          <div
            className="mt-[10px] flex flex-wrap items-center gap-[10px] text-body text-text-secondary"
            style={{ fontFamily: "var(--font-sf)" }}
          >
            <span className="flex items-center gap-[8px]">
              <WifiOffLine size={15} className="text-text-tertiary" />
              {t(
                source === "manual"
                  ? "offline.library_status_manual"
                  : "offline.library_status_auto",
              )}
            </span>
            <button
              type="button"
              disabled={checking}
              onClick={() => void goOnline()}
              className="h-[28px] rounded-[9px] border-0 bg-fill-hover px-[12px] text-[12.5px] font-[500] text-text-primary transition-colors hover:bg-black/[0.1] disabled:cursor-default disabled:opacity-60 dark:hover:bg-white/[0.15] cursor-pointer"
            >
              {checking
                ? t("connectivity.retrying")
                : t(
                    source === "manual"
                      ? "offline.go_online"
                      : "offline.reconnect",
                  )}
            </button>
          </div>
        </div>

        <div className="px-[12px] pt-[14px] pb-[20px]">
          <div className="grid grid-cols-[repeat(auto-fill,minmax(165px,1fr))] gap-[24px] pb-[24px]">
            <OfflineMixCard />
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LibraryPage() {
  const offline = useOfflineModeStore((state) => state.offline);
  return offline ? <OfflineLibraryPage /> : <OnlineLibraryPage />;
}
