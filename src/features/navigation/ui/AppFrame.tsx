import {
  lazy,
  memo,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useMemo,
  useSyncExternalStore,
} from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  collectionPath,
  collectionPreviewState,
} from "@/features/collection/lib/collectionPreview";
import { AnimatePresence, motion } from "framer-motion";
import {
  Search3Line,
  CloseCircleFill,
  GridFill,
  Music2Fill,
  User2Fill,
  AlbumFill,
  PlaylistFill,
} from "@mingcute/react";
import Header, {
  SEARCH_PILL_LAYOUT_ID,
  SEARCH_PILL_MORPH,
} from "./Header";
import Sidebar from "./Sidebar";
import { MobileBottomNav } from "./MobileBottomNav";
import { pushMobileOverlay } from "@/mobile/backNavigation";
import { ListenTogetherModal, useRoomSync } from "@/features/listenTogether";
import { useStatsSync } from "@/features/social/useStatsSync";
import { useLiveStatusPublisher } from "@/features/social/useSocial";
import { cn } from "@/shared/lib";
import { useWindowFocus } from "@/shared/hooks";
import RightDrawer from "./RightDrawer";
import { FullscreenRouteContext } from "../fullscreenRouteContext";
import DynamicBlurBackground from "./DynamicBlurBackground";
import { useGlobalShortcuts } from "../hooks/useGlobalShortcuts";
import { useDisableButtonFocus } from "../hooks/useDisableButtonFocus";
import { useSidebarCollapsed } from "../hooks/useSidebarCollapsed";
import { useQueueDrawerStore } from "@/features/player/store/queueDrawerStore";
import { useLocalProfile } from "@/features/profile/store/localProfileStore";
import { useWindowPresence } from "../hooks/useWindowPresence";
import { useWindowState } from "../hooks/useWindowState";
import {
  useSearchTracks,
  useSearchAll,
  useSearchArtists,
  useSearchAlbums,
  useSearchPlaylists,
} from "@/features/search/hooks";
import { mediaUrl, toClientTrack, toMaxQualityAvatarUrl } from "@/shared/api";
import { playerEngine } from "@/features/player/engine/playerEngine";
import { usePlayerStore } from "@/features/player/store/playerStore";
import MiniPlayer from "@/features/player/ui/MiniPlayer";
import SearchResultsList from "@/features/search/ui/SearchResultsList";
import { SearchHistoryList, useSearchHistoryStore } from "@/features/search";
import { useTranslation } from "@/languages";
import { useTheme } from "next-themes";
import { useModalStore } from "@/features/library/store/modalStore";
import LocalDropZone from "@/features/library/local/ui/LocalDropZone";
import {
  useHasPageBackdrop,
  useEffectiveCoverGlow,
} from "@/features/settings/store/customizationStore";
import { UpdateModal, UpdateToastBridge } from "@/features/updater";
import { AmbientBackground, useBackgroundStyleStore } from "@/features/visuals";
import YoutubeSignInNotice from "@/features/youtube-auth/ui/YoutubeSignInNotice";
import { HumanCheckNotice } from "@/features/human-check";
import { useOfflineModeStore } from "@/features/connectivity";

const SettingsModal = lazy(() => import("@/features/settings/ui/SettingsModal"));
const FullscreenPlayer = lazy(() =>
  import("@/features/player/ui/FullscreenPlayer").then((module) => ({
    default: module.FullscreenPlayer,
  })),
);
const AddToPlaylistModal = lazy(
  () => import("@/features/library/ui/modals/AddToPlaylistModal"),
);
const AddToLibraryModal = lazy(
  () => import("@/features/library/ui/modals/AddToLibraryModal"),
);
const RemoveFromPlaylistModal = lazy(
  () => import("@/features/library/ui/modals/RemoveFromPlaylistModal"),
);
const RemoveFromLibraryModal = lazy(
  () => import("@/features/library/ui/modals/RemoveFromLibraryModal"),
);
const ImportLikesModal = lazy(
  () => import("@/features/library/ui/modals/ImportLikesModal"),
);
const ImportReviewModal = lazy(
  () => import("@/features/library/ui/modals/ImportReviewModal"),
);
const CreatePlaylistModal = lazy(
  () => import("@/features/library/ui/modals/CreatePlaylistModal"),
);

// Overlays mount on first open, then stay mounted so their close animations
// and local state keep working exactly like before.
function DeferredOverlay({
  open,
  children,
}: {
  open: boolean;
  children: React.ReactNode;
}) {
  const [mounted, setMounted] = useState(open);
  useEffect(() => {
    if (open) setMounted(true);
  }, [open]);
  if (!mounted) return null;
  return <Suspense fallback={null}>{children}</Suspense>;
}

interface AppFrameProps {
  children: React.ReactNode;
}

const RIGHT_DRAWER_WIDTH = 440;
const SHELL_EDGE_GAP = 6;
const SEARCH_QUERY_CACHE_TTL_MS = 60_000;
const LEGACY_LAYOUT_STORAGE_KEYS = [
  "gearmusic_right_sidebar",
  "gearmusic_sidebar_position",
  "gearmusic_sidebar_width",
  "gearmusic_queue_popup_open",
] as const;

const AppOverlays = memo(function AppOverlays() {
  const settingsOpen = useModalStore((state) => state.settingsOpen);
  const addToPlaylistOpen = useModalStore((state) => state.addToPlaylistOpen);
  const addToLibraryOpen = useModalStore((state) => state.addToLibraryOpen);
  const removeFromPlaylistOpen = useModalStore(
    (state) => state.removeFromPlaylistOpen,
  );
  const removeFromLibraryOpen = useModalStore(
    (state) => state.removeFromLibraryOpen,
  );
  const importLikesOpen = useModalStore((state) => state.importLikesOpen);
  const importReviewOpen = useModalStore((state) => state.importReviewOpen);
  const createPlaylistOpen = useModalStore((state) => state.createPlaylistOpen);
  const [settingsMounted, setSettingsMounted] = useState(false);

  // Load the settings bundle on first open, then keep it mounted so its close
  // animation and local state behave exactly like before.
  useEffect(() => {
    if (settingsOpen) setSettingsMounted(true);
  }, [settingsOpen]);

  return (
    <>
      <DeferredOverlay open={addToPlaylistOpen}>
        <AddToPlaylistModal />
      </DeferredOverlay>
      <DeferredOverlay open={addToLibraryOpen}>
        <AddToLibraryModal />
      </DeferredOverlay>
      <DeferredOverlay open={removeFromPlaylistOpen}>
        <RemoveFromPlaylistModal />
      </DeferredOverlay>
      <DeferredOverlay open={removeFromLibraryOpen}>
        <RemoveFromLibraryModal />
      </DeferredOverlay>
      <DeferredOverlay open={importLikesOpen}>
        <ImportLikesModal />
      </DeferredOverlay>
      <DeferredOverlay open={importReviewOpen}>
        <ImportReviewModal />
      </DeferredOverlay>
      <DeferredOverlay open={createPlaylistOpen}>
        <CreatePlaylistModal />
      </DeferredOverlay>
      <LocalDropZone />
      {settingsMounted && (
        <Suspense fallback={null}>
          <SettingsModal />
        </Suspense>
      )}
      <UpdateModal />
      <YoutubeSignInNotice />
      {/* cloudflare's check when the edge challenges an api call after sign-in;
          the login page mounts its own */}
      <HumanCheckNotice />
      <UpdateToastBridge />
    </>
  );
});

export default function AppFrame({ children }: AppFrameProps) {
  const location = useLocation();
  const { pathname, search } = location;
  const navigate = useNavigate();
  const { t } = useTranslation();
  const enteredNativeFullscreen = useRef(false);
  const savedWindowBounds = useRef<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  const { isEdgeToEdge } = useWindowState();
  useEffect(() => {
    if (!isEdgeToEdge) enteredNativeFullscreen.current = false;
  }, [isEdgeToEdge]);

  const searchOpen = useModalStore((state) => state.searchOpen);
  const openSearch = useModalStore((state) => state.openSearch);
  const closeSearch = useModalStore((state) => state.closeSearch);
  const toggleSearch = useModalStore((state) => state.toggleSearch);
  const openSettings = useModalStore((state) => state.openSettings);
  const offline = useOfflineModeStore((state) => state.offline);

  const {
    collapsed: sidebarCollapsed,
    toggle: toggleSidebar,
    width: sidebarWidth,
  } = useSidebarCollapsed();
  const sidebarEase = "ease-[cubic-bezier(0.22,1,0.36,1)]";
  const homeNickname = useLocalProfile((state) => state.nickname);
  const showDashboardSearch =
    (pathname === "/" || pathname === "/home") && Boolean(homeNickname?.trim());
  const isMobile =
    typeof document !== "undefined" &&
    document.documentElement.classList.contains("mobile-mode");
  useRoomSync();
  useStatsSync();
  useLiveStatusPublisher();
  const [searchQuery, setSearchQuery] = useState("");
  const queuePopupOpen = useQueueDrawerStore((state) => state.open);
  const setQueuePopupOpen = useCallback(
    (value: boolean | ((current: boolean) => boolean)) => {
      const store = useQueueDrawerStore.getState();
      const next = typeof value === "function" ? value(store.open) : value;
      if (next === store.open) return;
      if (next) store.openQueue();
      else store.closeQueue();
    },
    [],
  );
  const fullscreenPlayerOpen = usePlayerStore((state) => state.fullscreen);
  const setFullscreenPlayerOpen = usePlayerStore(
    (state) => state.setFullscreen,
  );
  const [fullscreenEffectsReady, setFullscreenEffectsReady] = useState(false);

  // Phone back button closes the topmost panel instead of leaving the app.
  useEffect(() => {
    if (!fullscreenPlayerOpen) return;
    return pushMobileOverlay(() => setFullscreenPlayerOpen(false));
  }, [fullscreenPlayerOpen, setFullscreenPlayerOpen]);

  useEffect(() => {
    if (!searchOpen) return;
    return pushMobileOverlay(() => closeSearch());
  }, [searchOpen, closeSearch]);

  useEffect(() => {
    if (pathname === "/settings") {
      openSettings();
      navigate("/", { replace: true });
    }
  }, [pathname, openSettings, navigate]);

  useEffect(() => {
    if (offline && searchOpen) closeSearch();
  }, [offline, searchOpen, closeSearch]);

  useEffect(() => {
    for (const key of LEGACY_LAYOUT_STORAGE_KEYS) {
      localStorage.removeItem(key);
    }
  }, []);

  const handleQueuePopupToggle = useCallback(
    (open: boolean) => {
      setQueuePopupOpen(open);
    },
    [setQueuePopupOpen],
  );

  const handleQueuePopupToggleRequest = useCallback(() => {
    setQueuePopupOpen((current) => !current);
  }, [setQueuePopupOpen]);

  const shouldShowMiniPlayer = useSyncExternalStore(
    playerEngine.subscribe,
    () => {
      const state = playerEngine.getSnapshot();
      return state.currentTrack !== null && state.status !== "idle";
    },
    () => false,
  );

  const hasCurrentTrack = useSyncExternalStore(
    playerEngine.subscribe,
    () => playerEngine.getSnapshot().currentTrack !== null,
    () => false,
  );

  const appFrameRef = useRef<HTMLDivElement>(null);
  const queueDrawerRef = useRef<HTMLDivElement>(null);
  const searchPopupRef = useRef<HTMLDivElement>(null);
  const mainScrollRef = useRef<HTMLDivElement>(null);
  const prevLocationRef = useRef(pathname + search);

  useEffect(() => {
    if (prevLocationRef.current !== pathname + search) {
      prevLocationRef.current = pathname + search;
      if (searchOpen && searchQuery.trim().length === 0) {
        closeSearch();
      }
    }
  }, [pathname, search, searchOpen, searchQuery, closeSearch]);

  useLayoutEffect(() => {
    const main = mainScrollRef.current;
    if (main && main.scrollTop !== 0) main.scrollTop = 0;
  }, [pathname, search]);

  const updateSearchMask = useCallback(() => {
    const el = searchScrollRef.current;
    if (!el) return;
    const { scrollTop, clientHeight, scrollHeight } = el;
    const showTop = scrollTop > 1;
    const showBottom = scrollTop + clientHeight < scrollHeight - 1;

    let stops = "";
    if (showTop) stops += "transparent 0%, black 7%, ";
    else stops += "black 0%, black 7%, ";
    if (showBottom) stops += "black 93%, transparent 100%";
    else stops += "black 93%, black 100%";

    setSearchScrollMask(`linear-gradient(to bottom, ${stops})`);
  }, []);

  useEffect(() => {
    if (!searchOpen) {
      const timeoutId = setTimeout(() => {
        setSearchQuery("");
      }, SEARCH_QUERY_CACHE_TTL_MS);
      return () => clearTimeout(timeoutId);
    }
    const id = requestAnimationFrame(updateSearchMask);
    requestAnimationFrame(() => searchInputRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, [searchOpen, updateSearchMask]);

  const miniPlayerContainerRef = useRef<HTMLDivElement>(null);
  const sidebarRef = useRef<HTMLDivElement>(null);
  const searchScrollRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  type SearchFilterKey = "all" | "tracks" | "artists" | "albums" | "playlists";
  const filterKeys: SearchFilterKey[] = [
    "all",
    "tracks",
    "artists",
    "albums",
    "playlists",
  ];
  const filterLabels: Record<SearchFilterKey, string> = {
    all: t("common.all"),
    tracks: t("common.songs"),
    artists: t("common.artists"),
    albums: t("common.albums"),
    playlists: t("common.playlists"),
  };

  const [activeFilter, setActiveFilter] = useState<SearchFilterKey>("all");
  const isAllSearchFilter = activeFilter === "all";
  const isTrackSearchFilter = activeFilter === "tracks";
  const isArtistSearchFilter = activeFilter === "artists";
  const isAlbumSearchFilter = activeFilter === "albums";
  const isPlaylistSearchFilter = activeFilter === "playlists";
  const hasSearchQuery = searchQuery.trim().length > 0;
  const isFullscreenRoute = pathname === "/player";
  const isFullscreenPlayer = isFullscreenRoute || fullscreenPlayerOpen;
  const shellChildrenRef = useRef<React.ReactNode>(null);
  if (!isFullscreenRoute) {
    shellChildrenRef.current = children;
  }
  const isRightDrawerOpen =
    queuePopupOpen && !searchOpen && !isFullscreenPlayer;

  const openFullscreenPlayer = useCallback(() => {
    setFullscreenPlayerOpen(true);
  }, [setFullscreenPlayerOpen]);

  const exitNativeFullscreen = useCallback(() => {
    const api = window.gearmusicElectron;
    enteredNativeFullscreen.current = false;
    if (!api) return;
    // Leaving the player always returns to the normal small window: also
    // un-maximize on platforms where "fullscreen" is a maximized window.
    void (async () => {
      if (api.isMaximized && (await api.isMaximized())) {
        await api.toggleMaximize?.();
      }
      if (api.isFullScreen && (await api.isFullScreen())) {
        if (api.setFullScreen) {
          await api.setFullScreen(false);
        } else {
          await api.toggleFullScreen?.();
        }
      }
      const bounds = savedWindowBounds.current;
      if (bounds && api.setWindowBounds) {
        await api.setWindowBounds(bounds);
        savedWindowBounds.current = null;
      }
    })().catch(() => {});
  }, []);

  const closeFullscreenPlayer = useCallback(() => {
    setFullscreenPlayerOpen(false);
    exitNativeFullscreen();
  }, [setFullscreenPlayerOpen, exitNativeFullscreen]);

  // One press enters player view + native fullscreen, the next one always
  // restores the small window on the same page.
  const toggleTrueFullscreen = useCallback(() => {
    const api = window.gearmusicElectron;
    if (!api?.setFullScreen && !api?.toggleFullScreen) return;
    if (enteredNativeFullscreen.current) {
      exitNativeFullscreen();
      if (fullscreenPlayerOpen) setFullscreenPlayerOpen(false);
      return;
    }
    enteredNativeFullscreen.current = true;
    // Remember the normal window size so the exit can restore it exactly.
    void Promise.resolve(api.getWindowBounds?.())
      .then((bounds) => {
        savedWindowBounds.current = bounds ?? null;
      })
      .catch(() => {});
    setFullscreenPlayerOpen(true);
    if (api.setFullScreen) {
      void api.setFullScreen(true).catch(() => {});
    } else {
      void api.toggleFullScreen?.();
    }
  }, [fullscreenPlayerOpen, setFullscreenPlayerOpen, exitNativeFullscreen]);

  const handleCloseFullscreen = useCallback(() => {
    if (fullscreenPlayerOpen) {
      closeFullscreenPlayer();
    } else if (isFullscreenRoute) {
      navigate("/", { replace: true });
    }
  }, [
    fullscreenPlayerOpen,
    isFullscreenRoute,
    navigate,
    closeFullscreenPlayer,
  ]);

  useEffect(() => {
    if (isFullscreenPlayer && !hasCurrentTrack) {
      handleCloseFullscreen();
    }
  }, [isFullscreenPlayer, hasCurrentTrack, handleCloseFullscreen]);

  const openRightPanel = useCallback(
    () => setQueuePopupOpen(true),
    [setQueuePopupOpen],
  );
  const closeRightPanel = useCallback(
    () => setQueuePopupOpen(false),
    [setQueuePopupOpen],
  );

  const isBackNavigableRoute =
    pathname === "/artist" ||
    pathname === "/library/playlist" ||
    pathname === "/library/local" ||
    pathname === "/library/cached" ||
    pathname === "/library/saved" ||
    pathname === "/collection";
  const handleEscapeFallback = useCallback(() => {
    if (queuePopupOpen || searchOpen || isFullscreenPlayer) return false;
    if (!isBackNavigableRoute) return false;
    if (window.history.length > 1) navigate(-1);
    else navigate("/library");
    return true;
  }, [
    isBackNavigableRoute,
    queuePopupOpen,
    searchOpen,
    isFullscreenPlayer,
    navigate,
  ]);

  useDisableButtonFocus();
  useWindowPresence();

  useGlobalShortcuts({
    searchOpen,
    openSearch,
    closeSearch,
    rightPanelOpen: queuePopupOpen,
    openRightPanel,
    closeRightPanel,
    fullscreenOpen: isFullscreenPlayer,
    openFullscreen: openFullscreenPlayer,
    closeFullscreen: handleCloseFullscreen,
    onEscapeFallback: handleEscapeFallback,
  });
  const [searchScrollMask, setSearchScrollMask] = useState(
    "linear-gradient(to bottom, black 0%, black 100%)",
  );
  const addHistoryItem = useSearchHistoryStore((state) => state.addItem);
  const historyItems = useSearchHistoryStore((state) => state.items);
  const {
    items: allResults,
    loading: allLoading,
    hasLoaded: allHasLoaded,
    runNow: runAllSearchNow,
    partialWarning,
  } = useSearchAll(searchQuery, {
    enabled: searchOpen && isAllSearchFilter,
    limit: 20,
    debounceMs: 320,
  });

  const {
    tracks: trackResults,
    loading: trackLoading,
    hasLoaded: trackHasLoaded,
    runNow: runTrackSearchNow,
  } = useSearchTracks(searchQuery, {
    enabled: searchOpen && isTrackSearchFilter,
    limit: 20,
    debounceMs: 320,
  });

  const {
    artists: artistResults,
    loading: artistLoading,
    hasLoaded: artistHasLoaded,
    runNow: runArtistSearchNow,
  } = useSearchArtists(searchQuery, {
    enabled: searchOpen && isArtistSearchFilter,
    limit: 20,
    debounceMs: 320,
  });

  const {
    albums: albumResults,
    loading: albumLoading,
    hasLoaded: albumHasLoaded,
    runNow: runAlbumSearchNow,
  } = useSearchAlbums(searchQuery, {
    enabled: searchOpen && isAlbumSearchFilter,
    limit: 20,
    debounceMs: 320,
  });

  const {
    playlists: playlistResults,
    loading: playlistLoading,
    hasLoaded: playlistHasLoaded,
    runNow: runPlaylistSearchNow,
  } = useSearchPlaylists(searchQuery, {
    enabled: searchOpen && isPlaylistSearchFilter,
    limit: 20,
    debounceMs: 320,
  });

  const searchResults = useMemo(() => {
    if (isAllSearchFilter) {
      return allResults.map((item: any) => {
        const coverUrl = item.cover
          ? mediaUrl(item.cover.url)
          : (item.coverUrl ?? "");
        if (item.type === "track") {
          const clientTrack = toClientTrack(item);
          return {
            ...clientTrack,
            ...item,
            _type: "track",
            coverUrl: clientTrack.coverUrl || coverUrl,
            artists: clientTrack.artists,
            artistId: clientTrack.artistId,
            artistList: clientTrack.artistList,
          };
        }
        if (item.type === "artist") {
          return {
            ...item,
            _type: "artist",
            title: item.name,
            coverUrl: toMaxQualityAvatarUrl(coverUrl),
            artists: "",
          };
        }
        if (item.type === "album") {
          return {
            ...item,
            _type: "album",
            coverUrl,
            artists: Array.isArray(item.artists)
              ? item.artists.map((a: any) => a.name).join(", ")
              : (item.artists ?? ""),
            artistId: item.artists?.[0]?.id,
            artistList: Array.isArray(item.artists)
              ? item.artists.map((a: any) => ({ id: a.id, name: a.name }))
              : undefined,
          };
        }
        return {
          ...item,
          _type: item.type,
          coverUrl,
          artists: item.author ?? item.artists ?? "",
          artistId: item.artists?.[0]?.id,
          artistList: Array.isArray(item.artists)
            ? item.artists.map((a: any) => ({ id: a.id, name: a.name }))
            : undefined,
        };
      });
    }
    if (isTrackSearchFilter)
      return trackResults.map((t: any) => {
        const clientTrack = toClientTrack(t);
        return {
          ...clientTrack,
          ...t,
          _type: "track",
          coverUrl:
            clientTrack.coverUrl ||
            (t.cover ? mediaUrl(t.cover.url) : (t.coverUrl ?? "")),
          artists: clientTrack.artists,
          artistId: clientTrack.artistId,
          artistList: clientTrack.artistList,
        };
      });
    if (isArtistSearchFilter)
      return artistResults.map((a: any) => ({
        ...a,
        _type: "artist",
        title: a.name,
        coverUrl: toMaxQualityAvatarUrl(
          a.cover ? mediaUrl(a.cover.url) : (a.coverUrl ?? ""),
        ),
      }));
    if (isAlbumSearchFilter)
      return albumResults.map((a: any) => ({
        ...a,
        _type: "album",
        coverUrl: a.cover ? mediaUrl(a.cover.url) : (a.coverUrl ?? ""),
        artists: Array.isArray(a.artists)
          ? a.artists.map((ar: any) => ar.name).join(", ")
          : (a.artists ?? ""),
        artistId: a.artists?.[0]?.id,
        artistList: Array.isArray(a.artists)
          ? a.artists.map((ar: any) => ({ id: ar.id, name: ar.name }))
          : undefined,
      }));
    if (isPlaylistSearchFilter)
      return playlistResults.map((p: any) => ({
        ...p,
        _type: "playlist",
        coverUrl: p.cover ? mediaUrl(p.cover.url) : (p.coverUrl ?? ""),
      }));
    return [];
  }, [
    isAllSearchFilter,
    isTrackSearchFilter,
    isArtistSearchFilter,
    isAlbumSearchFilter,
    isPlaylistSearchFilter,
    allResults,
    trackResults,
    artistResults,
    albumResults,
    playlistResults,
  ]);

  const searchLoading = isAllSearchFilter
    ? allLoading
    : isTrackSearchFilter
      ? trackLoading
      : isArtistSearchFilter
        ? artistLoading
        : isAlbumSearchFilter
          ? albumLoading
          : playlistLoading;

  const searchHasLoaded = isAllSearchFilter
    ? allHasLoaded
    : isTrackSearchFilter
      ? trackHasLoaded
      : isArtistSearchFilter
        ? artistHasLoaded
        : isAlbumSearchFilter
          ? albumHasLoaded
          : playlistHasLoaded;

  const isSearchEmpty =
    searchQuery.trim().length >= 2 &&
    !searchLoading &&
    searchHasLoaded &&
    searchResults.length === 0;

  const runSearchNow = () => {
    if (isAllSearchFilter) {
      runAllSearchNow();
      return;
    }
    if (isTrackSearchFilter) runTrackSearchNow();
    if (isArtistSearchFilter) runArtistSearchNow();
    if (isAlbumSearchFilter) runAlbumSearchNow();
    if (isPlaylistSearchFilter) runPlaylistSearchNow();
  };

  useEffect(() => {
    if (isFullscreenPlayer) {
      setQueuePopupOpen(false);
      closeSearch();
    }
  }, [isFullscreenPlayer, closeSearch, setQueuePopupOpen]);

  useEffect(() => {
    const onGlobalPointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (!target) {
        return;
      }
      if (
        target instanceof Element &&
        (target.closest("[data-dialog-container]") ||
          target.closest("[data-dialog-backdrop]") ||
          target.closest("[data-dropdown-menu]") ||
          // a toast action (e.g. Undo after removing a queue track) must not close the open drawer
          target.closest("[data-toast]"))
      ) {
        return;
      }
      if (searchOpen) {
        if (searchPopupRef.current?.contains(target)) {
          return;
        }
        if (sidebarRef.current?.contains(target)) {
          return;
        }
        closeSearch();
      }
      if (queuePopupOpen) {
        if (queueDrawerRef.current?.contains(target)) {
          return;
        }
        if (miniPlayerContainerRef.current?.contains(target)) {
          return;
        }
        if (sidebarRef.current?.contains(target)) {
          return;
        }
        if (
          event.clientY <= 32 ||
          (target instanceof Element && target.closest("[data-window-drag]"))
        ) {
          return;
        }
        if (queuePopupOpen) {
          handleQueuePopupToggle(false);
        }
      }
    };

    document.addEventListener("mousedown", onGlobalPointerDown, true);
    return () => {
      document.removeEventListener("mousedown", onGlobalPointerDown, true);
    };
  }, [searchOpen, queuePopupOpen, handleQueuePopupToggle, closeSearch]);

  const handleSearchToggle = useCallback(() => {
    toggleSearch();
  }, [toggleSearch]);

  const handlePlayFromSearch = useCallback(
    (track: any) => {
      playerEngine.primeUserGesture();
      if (!track) {
        return;
      }
      const durationMs = track.durationMs ?? track.duration_ms;
      const durationStr = durationMs
        ? `${Math.floor(durationMs / 60000)}:${Math.floor(
            (durationMs % 60000) / 1000,
          )
            .toString()
            .padStart(2, "0")}`
        : "";
      addHistoryItem({
        id: track.id,
        type: "track",
        title: track.title,
        subtitle: track.artists,
        coverUrl: track.coverUrl,
        explicit: track.explicit,
        duration: durationStr,
        durationMs,
        itemData: track,
      });
      void playerEngine.playTrack(
        track,
        [track],
        `${track.title} Radio`,
        track.coverUrl,
      );
    },
    [addHistoryItem],
  );

  const handleNavigateItem = useCallback(
    (it: any) => {
      closeSearch();
      if (
        it._type === "artist" ||
        it.followers !== undefined ||
        activeFilter === "artists"
      ) {
        addHistoryItem({
          id: it.id,
          type: "artist",
          title: it.name || it.title,
          subtitle: t("common.artists"),
          coverUrl: it.coverUrl,
          itemData: it,
        });
        navigate(`/artist?id=${encodeURIComponent(it.id)}`);
      } else if (
        it._type === "playlist" ||
        it.owner !== undefined ||
        activeFilter === "playlists"
      ) {
        addHistoryItem({
          id: it.id,
          type: "playlist",
          title: it.name || it.title,
          subtitle: it.author || it.owner || t("common.playlists"),
          coverUrl: it.coverUrl,
          itemData: it,
        });
        navigate(collectionPath("playlist", it.id), {
          state: collectionPreviewState({
            coverUrl: it.coverUrl,
            title: it.name || it.title,
            subtitle: it.author || it.owner,
          }),
        });
      } else if (
        it._type === "album" ||
        it.totalTracks !== undefined ||
        it.total_tracks !== undefined ||
        activeFilter === "albums"
      ) {
        addHistoryItem({
          id: it.id,
          type: "album",
          title: it.name || it.title,
          subtitle: it.artists || it.artist || t("common.albums"),
          coverUrl: it.coverUrl,
          itemData: it,
        });
        navigate(collectionPath("album", it.id), {
          state: collectionPreviewState({
            coverUrl: it.coverUrl,
            title: it.name || it.title,
            subtitle: it.artists || it.artist,
          }),
        });
      }
    },
    [activeFilter, closeSearch, navigate, addHistoryItem, t],
  );

  const submitSearchQuery = useCallback(
    (queryToSubmit: string) => {
      const trimmed = queryToSubmit.trim();
      if (!trimmed) return;
      addHistoryItem({
        id: `query:${trimmed.toLowerCase()}`,
        type: "query",
        title: trimmed,
      });
    },
    [addHistoryItem],
  );

  const handleSelectHistoryQuery = useCallback(
    (queryText: string) => {
      setSearchQuery(queryText);
      submitSearchQuery(queryText);
      searchInputRef.current?.focus();
    },
    [submitSearchQuery],
  );

  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme
    ? resolvedTheme === "dark"
    : typeof document !== "undefined" &&
      (document.documentElement.getAttribute("data-theme") === "dark" ||
        (!document.documentElement.getAttribute("data-theme") &&
          window.matchMedia?.("(prefers-color-scheme: dark)")?.matches));
  const hasPageBackdrop = useHasPageBackdrop();
  const coverGlow = useEffectiveCoverGlow();
  const backgroundStyle = useBackgroundStyleStore((state) => state.style);
  const playingCoverUrl = usePlayerStore(
    (state) => state.currentTrack?.coverUrl,
  );
  const isPlaying = usePlayerStore((state) => state.status === "playing");
  const windowFocused = useWindowFocus();

  return (
    <div
      ref={appFrameRef}
      className={`app-shell-enter relative flex flex-col h-full w-full overflow-hidden p-1.5 gap-1.5 ${
        isFullscreenPlayer ? "bg-black" : "bg-bg-canvas"
      } ${isEdgeToEdge ? "rounded-none" : "rounded-item"}`}
      style={isEdgeToEdge ? undefined : { clipPath: "inset(0 round 12px)" }}
      onScroll={(e) => {
        if (e.currentTarget.scrollLeft !== 0) e.currentTarget.scrollLeft = 0;
        if (e.currentTarget.scrollTop !== 0) e.currentTarget.scrollTop = 0;
      }}
    >
      {coverGlow ? <DynamicBlurBackground isDark={isDark} /> : null}
      {!isFullscreenPlayer ? (
        <AmbientBackground
          variant={backgroundStyle}
          coverUrl={playingCoverUrl}
          opacity={isDark ? 1 : 0.7}
          active={isPlaying && windowFocused}
        />
      ) : null}

      <AnimatePresence>
        {!isFullscreenPlayer && (
          <motion.div
            key="app-header-container"
            initial={{ opacity: 1 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22, ease: "easeOut" }}
            style={{ left: isMobile ? 0 : sidebarWidth + SHELL_EDGE_GAP }}
            className={cn(
              "absolute right-1.5 top-1.5 z-[45] transition-[left] duration-[240ms]",
              sidebarEase,
            )}
          >
            <Header
              searchOpen={searchOpen}
              onSearchToggle={handleSearchToggle}
              showSearch={showDashboardSearch}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {!isMobile && (
        <aside
          ref={sidebarRef}
          style={{ width: sidebarWidth }}
          className={cn(
            "absolute bottom-1.5 left-1.5 top-1.5 z-[49] flex flex-col transition-[width] duration-[240ms]",
            sidebarEase,
            fullscreenPlayerOpen && fullscreenEffectsReady && "invisible",
          )}
        >
          <Sidebar
            searchOpen={searchOpen}
            onSearchToggle={handleSearchToggle}
            collapsed={sidebarCollapsed}
            onToggleCollapsed={toggleSidebar}
          />
        </aside>
      )}

      <div
        className={cn(
          "flex-1 min-h-0 flex flex-row w-full gap-1.5 overflow-hidden relative z-10",
          fullscreenPlayerOpen && fullscreenEffectsReady && "invisible",
        )}
      >
        {!isMobile && (
          <div
            aria-hidden="true"
            style={{ width: sidebarWidth }}
            className={cn(
              "shrink-0 transition-[width] duration-[240ms]",
              sidebarEase,
            )}
          />
        )}

        <div className="flex-1 flex flex-col min-w-0 h-full relative gap-1.5 overflow-hidden">
          <main
            className={cn(
              // the header only sits on the right now, so pages start at the top:
              // with their own 8px the hero lines up with the sidebar logo (16px)
              "flex-1 min-w-0 flex flex-col relative h-full overflow-hidden [--page-inset-top:8px]",
              "rounded-item",
              isMobile
                ? "[--page-inset-bottom:124px] [--floating-inset-bottom:130px]"
                : shouldShowMiniPlayer && hasPageBackdrop
                  ? "[--page-inset-bottom:64px] [--floating-inset-bottom:70px]"
                  : "[--page-inset-bottom:0px] [--floating-inset-bottom:0px]",
            )}
          >
            <div
              ref={mainScrollRef}
              className={`h-full ${
                searchOpen || isFullscreenPlayer
                  ? "overflow-hidden"
                  : "overflow-y-auto"
              }`}
            >
              <div className="h-full w-full">
                {isFullscreenRoute ? shellChildrenRef.current : children}
              </div>
            </div>

            {searchOpen && (
              <div
                className="absolute inset-0 pointer-events-auto z-[30]"
                onClick={() => closeSearch()}
              />
            )}

            {!isFullscreenPlayer && (
              <AnimatePresence initial={false}>
                {isRightDrawerOpen && (
                  <motion.aside
                    key="right-drawer"
                    ref={queueDrawerRef}
                    initial={{ x: RIGHT_DRAWER_WIDTH }}
                    animate={{ x: 0 }}
                    exit={{ x: RIGHT_DRAWER_WIDTH }}
                    transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                    className="pointer-events-auto absolute top-[56px] bottom-(--floating-inset-bottom) right-0 z-[50]"
                    style={{ width: RIGHT_DRAWER_WIDTH }}
                  >
                    <RightDrawer onClose={closeRightPanel} />
                  </motion.aside>
                )}
              </AnimatePresence>
            )}
          </main>

          {shouldShowMiniPlayer && (
            <div
              ref={miniPlayerContainerRef}
              // Above the right drawer (z-50) so the player's volume/speed/queue
              // popups, which live in this stacking context, aren't hidden by it.
              className={`relative z-[55] w-full shrink-0 ${hasPageBackdrop ? "-mt-[70px]" : ""}`}
            >
              <MiniPlayer
                embedded
                onQueueOpenChange={handleQueuePopupToggle}
                onQueueToggle={handleQueuePopupToggleRequest}
                onFullscreenOpen={openFullscreenPlayer}
                onTrueFullscreen={toggleTrueFullscreen}
              />
            </div>
          )}

          {isMobile ? <MobileBottomNav /> : null}
        </div>
      </div>

      <AnimatePresence initial={false}>
        {fullscreenPlayerOpen ? (
          <motion.div
            key="fullscreen-player-overlay"
            data-theme="dark"
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            onAnimationComplete={() =>
              setFullscreenEffectsReady(fullscreenPlayerOpen)
            }
            className={`dark absolute inset-0 z-[70] overflow-hidden rounded-[inherit] bg-black ${
              fullscreenEffectsReady ? "" : "will-change-transform"
            }`}
          >
            <Suspense fallback={null}>
              <FullscreenPlayer
                onClose={closeFullscreenPlayer}
                onExitFullscreen={closeFullscreenPlayer}
                effectsReady={fullscreenEffectsReady}
              />
            </Suspense>
          </motion.div>
        ) : isFullscreenRoute ? (
          <div
            data-theme="dark"
            className="dark absolute inset-0 z-[70] overflow-hidden rounded-[inherit] bg-black"
          >
            <FullscreenRouteContext.Provider value>
              {children}
            </FullscreenRouteContext.Provider>
          </div>
        ) : null}
      </AnimatePresence>

      {/* dims the whole window, header and player included; clicks pass through so
          window controls and dragging keep working, the page is guarded above */}
      <AnimatePresence>
        {searchOpen && (
          <motion.div
            key="search-dim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="absolute inset-0 z-[50] bg-black/20 pointer-events-none rounded-[inherit]"
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {searchOpen && (
          <motion.div
            key="search-popup-wrapper"
            ref={searchPopupRef}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className={`absolute right-0 z-[60] flex flex-col items-center pointer-events-none ${
              isMobile ? "px-[12px] pt-[10px]" : "pt-[54px]"
            }`}
            style={{
              left: isMobile ? 0 : sidebarWidth + SHELL_EDGE_GAP,
              right: isMobile ? 0 : SHELL_EDGE_GAP,
              top: isMobile ? 0 : 6,
              ...(isMobile ? { bottom: 0 } : {}),
            }}
          >
            <motion.div
              layoutId={isMobile ? undefined : SEARCH_PILL_LAYOUT_ID}
              transition={SEARCH_PILL_MORPH}
              className={`pointer-events-auto flex items-center gap-[12px] bg-bg-panel border border-border-primary/50 ${
                isMobile
                  ? "w-full h-[52px] rounded-[16px] px-[16px]"
                  : "w-[min(660px,calc(100vw-72px))] h-[54px] rounded-control px-[18px]"
              }`}
            >
              <span className="shrink-0 flex items-center justify-center text-text-tertiary">
                <AnimatePresence mode="wait" initial={false}>
                  {searchLoading ? (
                    <motion.span
                      key="loader"
                      initial={{ opacity: 0, scale: 0.8 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.8 }}
                      transition={{ duration: 0.1 }}
                      className="inline-block h-[17px] w-[17px] rounded-full border-[1.5px] border-text-secondary border-t-transparent animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <motion.span
                      key="icon"
                      initial={{ opacity: 0, scale: 0.8 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.8 }}
                      transition={{ duration: 0.1 }}
                      className="inline-flex text-text-tertiary"
                    >
                      <Search3Line size={19} />
                    </motion.span>
                  )}
                </AnimatePresence>
              </span>

              <input
                ref={searchInputRef}
                type="text"
                placeholder={
                  isMobile ? "Search YouTube Music" : t("common.search")
                }
                autoFocus
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    submitSearchQuery(searchQuery);
                    runSearchNow();
                  }
                }}
                className="w-full flex-1 bg-transparent border-none outline-none text-text-primary text-[16px] placeholder:text-text-tertiary font-[400] tracking-tight [&:placeholder-shown]:[caret-animation:manual]"
                style={{
                  lineHeight: "1.2",
                }}
              />

              <AnimatePresence>
                {searchQuery.length > 0 && (
                  <motion.button
                    key="clear-btn"
                    initial={{ opacity: 0, scale: 0.85 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.85 }}
                    transition={{ duration: 0.12 }}
                    type="button"
                    aria-label="Clear search"
                    onClick={() => {
                      setSearchQuery("");
                      searchInputRef.current?.focus();
                    }}
                    className="shrink-0 text-text-tertiary hover:text-text-primary transition-colors border-none bg-transparent p-0 flex items-center justify-center cursor-pointer"
                  >
                    <CloseCircleFill size={18} />
                  </motion.button>
                )}
              </AnimatePresence>
            </motion.div>

            <AnimatePresence mode="wait">
              {hasSearchQuery ? (
                <motion.div
                  key="search-results-island"
                  initial={{ opacity: 0, y: -6, scale: 0.99 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.99 }}
                  transition={{ duration: 0.1, ease: [0.16, 1, 0.3, 1] }}
                  className={
                    isMobile
                      ? "w-full mt-[8px] flex-1 min-h-0 rounded-[18px] pointer-events-auto flex flex-col overflow-hidden bg-bg-panel border border-border-primary/50"
                      : "w-[min(660px,calc(100vw-72px))] mt-[8px] max-h-[500px] h-[500px] rounded-control pointer-events-auto flex flex-col overflow-hidden bg-bg-panel border border-border-primary/50"
                  }
                >
                  <div
                    data-mobile-search-filters
                    className="flex gap-[6px] px-[14px] pt-[12px] pb-[6px] shrink-0 overflow-x-auto"
                  >
                    {filterKeys.map((key) => {
                      const label = filterLabels[key];
                      const isActive = activeFilter === key;
                      let Icon = GridFill;
                      if (key === "tracks") Icon = Music2Fill;
                      else if (key === "artists") Icon = User2Fill;
                      else if (key === "albums") Icon = AlbumFill;
                      else if (key === "playlists") Icon = PlaylistFill;

                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setActiveFilter(key)}
                          className={`
                            relative flex items-center gap-[7px] px-[13px] py-[7px] rounded-item text-[13.5px] font-normal transition-colors border-none bg-transparent cursor-pointer select-none shrink-0
                            ${
                              isActive
                                ? "text-text-primary font-medium"
                                : "text-text-secondary hover:text-text-primary hover:bg-border-alpha-14"
                            }
                          `}
                          style={{
                            lineHeight: "1.2",
                          }}
                        >
                          {isActive && (
                            <motion.div
                              layoutId="activeFilterPill"
                              className="absolute inset-0 rounded-item bg-border-alpha-14 pointer-events-none z-0"
                              transition={{
                                type: "spring",
                                stiffness: 450,
                                damping: 35,
                              }}
                            />
                          )}
                          <span className="relative z-[1] flex items-center gap-[7px]">
                            <Icon size={15} />
                            <span>{label}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="relative flex-1 min-h-0 overflow-hidden">
                    <AnimatePresence mode="wait">
                      {isSearchEmpty ? (
                        <motion.div
                          key="search-empty"
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          exit={{ opacity: 0 }}
                          transition={{ duration: 0.08 }}
                          className="flex h-full flex-col items-center justify-center gap-[6px] px-[20px] text-center"
                        >
                          <p className="m-0 text-label text-text-primary font-medium">
                            {t("common.no_results")}
                          </p>
                          <p className="m-0 text-caption text-text-tertiary">
                            {t("common.try_another_search")}
                          </p>
                        </motion.div>
                      ) : searchResults.length > 0 ? (
                        <motion.div
                          key={`search-results-${activeFilter}`}
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          exit={{ opacity: 0 }}
                          transition={{ duration: 0.08 }}
                          className="h-full w-full"
                        >
                          <SearchResultsList
                            items={searchResults}
                            isArtistSearchFilter={isArtistSearchFilter}
                            isPlaylistSearchFilter={isPlaylistSearchFilter}
                            onPlayFromSearch={handlePlayFromSearch}
                            onNavigateItem={handleNavigateItem}
                            onScroll={updateSearchMask}
                            scrollRef={searchScrollRef}
                            maskStyle={{
                              WebkitMaskImage: searchScrollMask,
                              maskImage: searchScrollMask,
                            }}
                            partialWarning={partialWarning}
                          />
                        </motion.div>
                      ) : null}
                    </AnimatePresence>
                  </div>
                </motion.div>
              ) : isMobile ? (
                <motion.div
                  key="mobile-explore"
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.12 }}
                  className="w-full mt-[8px] flex-1 min-h-0 overflow-y-auto rounded-[18px] pointer-events-auto bg-bg-panel border border-border-primary/50"
                >
                  <div className="flex gap-[10px] px-[14px] pt-[14px] pb-[10px]">
                    <span className="rounded-[12px] border-0 bg-border-alpha-14 px-[16px] py-[8px] text-[13px] font-[600] text-text-primary">
                      Explore
                    </span>
                    <span className="rounded-[12px] border-0 bg-transparent px-[16px] py-[8px] text-[13px] font-[500] text-text-tertiary">
                      Suggestions
                    </span>
                  </div>
                  <h3 className="m-0 px-[16px] pt-[8px] pb-[10px] text-[18px] font-[700] text-text-primary">
                    Mood &amp; Genres
                  </h3>
                  <div className="grid grid-cols-2 gap-[10px] px-[14px] pb-[16px]">
                    {[
                      {
                        label: "Playlists",
                        color: "#6d5bd0",
                        filter: "playlists" as const,
                      },
                      {
                        label: "Songs",
                        color: "#c2563f",
                        filter: "tracks" as const,
                      },
                      {
                        label: "Artists",
                        color: "#2f7d6b",
                        filter: "artists" as const,
                      },
                      {
                        label: "Albums",
                        color: "#8a5a2b",
                        filter: "albums" as const,
                      },
                    ].map((card) => (
                      <button
                        key={card.label}
                        type="button"
                        onClick={() => setActiveFilter(card.filter)}
                        className="relative flex h-[96px] cursor-pointer items-end overflow-hidden rounded-[14px] border-0 p-[10px] text-left"
                        style={{ backgroundColor: card.color }}
                      >
                        <span className="text-[14px] font-[700] text-white">
                          {card.label}
                        </span>
                      </button>
                    ))}
                  </div>
                </motion.div>
              ) : historyItems.length > 0 ? (
                <motion.div
                  key="search-history-island"
                  initial={{ opacity: 0, y: -6, scale: 0.99 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.99 }}
                  transition={{ duration: 0.1, ease: [0.16, 1, 0.3, 1] }}
                  className="w-[min(660px,calc(100vw-72px))] mt-[8px] max-h-[480px] h-auto rounded-control pointer-events-auto flex flex-col overflow-hidden bg-bg-panel border border-border-primary/50"
                >
                  <SearchHistoryList
                    onSelectQuery={handleSelectHistoryQuery}
                    onPlayTrack={handlePlayFromSearch}
                    onNavigateItem={handleNavigateItem}
                    onScroll={updateSearchMask}
                    scrollRef={searchScrollRef}
                    maskStyle={{
                      WebkitMaskImage: searchScrollMask,
                      maskImage: searchScrollMask,
                    }}
                  />
                </motion.div>
              ) : null}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>

      <ListenTogetherModal />
      <AppOverlays />
    </div>
  );
}
