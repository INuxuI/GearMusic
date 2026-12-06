import {
  Activity,
  lazy,
  Suspense,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactElement,
} from "react";
import { Routes, Route, Navigate, useLocation } from "react-router-dom";
import HomePage from "@/features/home/ui/HomePage";
import { FullscreenRouteContext } from "@/features/navigation/fullscreenRouteContext";
import KeepAlivePage from "./KeepAlivePage";
import { useOfflineModeStore } from "@/features/connectivity";

// Pages are split by route: the home shell no longer downloads the library,
// artist, collection or fullscreen player bundles before they are opened.
const LibraryPage = lazy(() => import("@/features/library/ui/LibraryPage"));
const PlaylistPage = lazy(() => import("@/features/library/ui/PlaylistPage"));
const LocalTracksPage = lazy(
  () => import("@/features/library/local/ui/LocalTracksPage"),
);
const CachedTracksPage = lazy(
  () => import("@/features/library/cached/ui/CachedTracksPage"),
);
const SavedLikesPage = lazy(
  () => import("@/features/library/saved/ui/SavedLikesPage"),
);
const ArtistPage = lazy(() => import("@/features/artist/ui/ArtistPage"));
const CollectionPage = lazy(
  () => import("@/features/collection/ui/CollectionPage"),
);
const FriendsPage = lazy(() => import("@/features/friends/ui/FriendsPage"));
const PlayerPage = lazy(() => import("@/features/player/ui/FullscreenPlayer"));

const KEPT_PAGES: ReadonlyArray<{ path: string; element: ReactElement }> = [
  {
    path: "/",
    element: (
      <KeepAlivePage>
        <HomePage />
      </KeepAlivePage>
    ),
  },
  {
    path: "/library",
    element: (
      <KeepAlivePage>
        <Suspense fallback={null}>
          <LibraryPage />
        </Suspense>
      </KeepAlivePage>
    ),
  },
];

const PLAYER_PATH = "/player";
const OFFLINE_PATHS = new Set([
  "/library",
  "/library/local",
  "/library/cached",
  "/library/saved",
  PLAYER_PATH,
]);

export function AppRoutes() {
  const location = useLocation();
  const offline = useOfflineModeStore((state) => state.offline);
  const inFullscreenOverlay = useContext(FullscreenRouteContext);
  const shellLocationRef = useRef(location);
  if (location.pathname !== PLAYER_PATH) shellLocationRef.current = location;

  // Keep the home and library pages alive once they have been visited, but do
  // not mount both at startup: the hidden page still costs DOM, React state and
  // data subscriptions even when Activity has hidden it.
  const [mountedPages, setMountedPages] = useState<ReadonlySet<string>>(
    () => {
      const initial = new Set<string>(["/"]);
      if (location.pathname === "/library" || offline) initial.add("/library");
      return initial;
    },
  );
  useEffect(() => {
    const path = location.pathname;
    if (!KEPT_PAGES.some((page) => page.path === path)) return;
    setMountedPages((prev) => {
      if (prev.has(path)) return prev;
      const next = new Set(prev);
      next.add(path);
      return next;
    });
  }, [location.pathname]);

  if (inFullscreenOverlay)
    return (
      <Suspense fallback={null}>
        <PlayerPage />
      </Suspense>
    );

  const shellLocation = shellLocationRef.current;
  const { pathname, search } = shellLocation;
  const isKept = KEPT_PAGES.some((page) => page.path === pathname);
  const blocked = offline && !OFFLINE_PATHS.has(pathname);

  return (
    <>
      {KEPT_PAGES.map(({ path, element }) =>
        mountedPages.has(path) || (pathname === path && !blocked) ? (
          <Activity
            key={path}
            mode={pathname === path && !blocked ? "visible" : "hidden"}
          >
            {element}
          </Activity>
        ) : null,
      )}
      {blocked && <Navigate to="/library" replace />}
      {!isKept && !blocked && (
        <div key={`${pathname}?${search}`} className="page-transition">
          <Suspense fallback={null}>
            <Routes location={shellLocation}>
              <Route path="/library/playlist" element={<PlaylistPage />} />
              <Route path="/library/local" element={<LocalTracksPage />} />
              <Route path="/library/cached" element={<CachedTracksPage />} />
              <Route path="/library/saved" element={<SavedLikesPage />} />
              <Route path="/artist" element={<ArtistPage />} />
              <Route path="/collection" element={<CollectionPage />} />
              <Route path="/friends" element={<FriendsPage />} />
              <Route path="/settings" element={<Navigate to="/" replace />} />
              <Route path={PLAYER_PATH} element={null} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </div>
      )}
    </>
  );
}
