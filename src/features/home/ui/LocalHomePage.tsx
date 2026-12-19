import {
  useCallback,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { Link } from "react-router-dom";
import { LuPin, LuPinOff, LuTrash2 } from "react-icons/lu";
import {
  HeadphoneLine,
  HeartFill,
  HeartLine,
  ListCheckLine,
  PauseFill,
  PlayFill,
  PlaylistFill,
  PlusLine,
  RightLine,
  WaveLine,
} from "@mingcute/react";
import { useTranslation } from "@/languages";
import { usePageBackdrop } from "@/shared/lib";
import { DropdownMenu, type DropdownMenuItem } from "@/shared/ui";
import CoverImage from "@/features/covers/ui/CoverImage";
import ArtistLink from "@/features/artist/ui/ArtistLink";
import type { Track } from "@/shared/types";
import { playerEngine, usePlayerState } from "@/features/player";
import { useSongMenuItems } from "@/features/player/hooks/useSongMenuItems";
import { useQueueDrawerStore } from "@/features/player/store/queueDrawerStore";
import {
  useIsTrackLiked,
  useToggleTrackLike,
} from "@/features/library/hooks";
import {
  toPinnedPlaylist,
  usePinnedPlaylistsStore,
} from "@/features/library/store/pinnedPlaylistsStore";
import { useHiddenPlaylistsStore } from "@/features/library/store/hiddenPlaylistsStore";
import { useLocalPlaylistsStore } from "@/features/library/store/localPlaylistsStore";
import { useModalStore } from "@/features/library/store/modalStore";
import { isProtectedPlaylist } from "@/features/library/lib/playlistProtection";
import { useLocalProfile } from "@/features/profile/store/localProfileStore";
import {
  buildLocalPlaylists,
  type LocalPlaylist,
} from "@/features/library/lib/localPlaylists";
import {
  useListeningStatsStore,
  type TrackListeningStat,
} from "@/features/stats/store/listeningStatsStore";
import {
  formatListeningTime,
  topTracksForPeriod,
  type TopTracksPeriod,
} from "@/features/stats/lib/aggregate";

const RECENT_LIMIT = 7;
const TOP_LIMIT = 4;
const PLAYLIST_LIMIT = 4;

function formatDuration(durationMs: number | undefined): string {
  const totalMs = Math.max(0, durationMs ?? 0);
  const minutes = Math.floor(totalMs / 60_000);
  const seconds = Math.floor((totalMs % 60_000) / 1000);
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

function statToTrack(stat: TrackListeningStat): Track {
  return {
    id: stat.id,
    title: stat.title,
    artists: stat.artist,
    coverUrl: stat.coverUrl || "",
    durationMs: stat.durationMs ?? 0,
    playCount: stat.plays,
  };
}

function greetingKey(date = new Date()): string {
  const hour = date.getHours();
  if (hour >= 5 && hour < 12) return "home.goodMorning";
  if (hour >= 12 && hour < 18) return "home.goodAfternoon";
  if (hour >= 18 && hour < 22) return "home.goodEvening";
  return "home.goodNight";
}

function SectionHead({
  title,
  action,
}: {
  title: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex h-[28px] shrink-0 items-center justify-between gap-[12px] px-[2px]">
      <h3 className="m-0 text-[17px] font-semibold tracking-[-0.015em] text-text-primary">
        {title}
      </h3>
      {action}
    </div>
  );
}

function SectionLink({
  to,
  label,
}: {
  to: string;
  label: string;
}) {
  return (
    <Link
      to={to}
      className="inline-flex items-center gap-[2px] text-[12px] font-medium text-text-tertiary no-underline transition-colors hover:text-text-primary"
    >
      {label}
      <RightLine size={13} />
    </Link>
  );
}

function playlistMeta(
  playlist: LocalPlaylist,
  t: (key: string, vars?: Record<string, string | number>) => string,
): string {
  const kind = playlist.isLiked
    ? t("library.liked_songs")
    : t("common.playlist_kind");
  if (playlist.plays === undefined) return kind;
  return `${kind} · ${t("common.plays", { count: playlist.plays })}`;
}

type MenuPosition = { x: number; y: number } | null;

function useContextMenuPosition() {
  const [position, setPosition] = useState<MenuPosition>(null);
  const open = useCallback((event: ReactMouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setPosition({ x: event.clientX, y: event.clientY });
  }, []);
  const close = useCallback(() => setPosition(null), []);
  return { position, open, close };
}

function sliderRatio(clientX: number, element: HTMLElement): number {
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0) return 0;
  return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
}

/** Wraps a track card with the same right-click menu as the rest of the app. */
function TrackMenu({
  track,
  className,
  children,
}: {
  track: Track;
  className?: string;
  children: ReactNode;
}) {
  const items = useSongMenuItems({
    id: track.id,
    title: track.title,
    artists: track.artists,
    coverUrl: track.coverUrl,
    durationMs: track.durationMs,
  });
  const menu = useContextMenuPosition();

  return (
    <div
      className={className}
      onContextMenu={items.length > 0 ? menu.open : undefined}
    >
      {children}
      {items.length > 0 ? (
        <DropdownMenu
          trigger={<span />}
          items={items}
          open={menu.position !== null}
          onOpenChange={(isOpen) => {
            if (!isOpen) menu.close();
          }}
          position={menu.position}
        />
      ) : null}
    </div>
  );
}

function PlaylistRow({
  playlist,
  t,
}: {
  playlist: LocalPlaylist;
  t: (key: string, vars?: Record<string, string | number>) => string;
}) {
  const pinned = usePinnedPlaylistsStore((state) =>
    state.items.some((item) => item.id === playlist.id),
  );
  const menu = useContextMenuPosition();
  const menuItems = useMemo<DropdownMenuItem[]>(() => {
    const items: DropdownMenuItem[] = [
      {
        id: "toggle-pin-sidebar",
        label: pinned
          ? t("common.unpin_from_sidebar")
          : t("common.pin_to_sidebar"),
        icon: pinned ? <LuPinOff size={15} /> : <LuPin size={15} />,
        onClick: () =>
          usePinnedPlaylistsStore.getState().togglePin(
            toPinnedPlaylist({
              id: playlist.id,
              title: playlist.title,
              coverUrl: playlist.coverUrl,
              coverUrls: playlist.coverUrls,
              href: playlist.href,
            }),
          ),
      },
    ];
    if (!isProtectedPlaylist(playlist.id)) {
      items.push({
        id: "remove-from-library",
        label: t("common.remove_from_library"),
        icon: <LuTrash2 size={15} />,
        danger: true,
        onClick: () => {
          const isOwned = useLocalPlaylistsStore
            .getState()
            .playlists.some((local) => local.id === playlist.id);
          useModalStore.getState().openRemoveFromLibrary({
            id: playlist.id,
            title: playlist.title,
            coverUrl: playlist.coverUrl,
            type: "playlist",
            isOwned,
            hideOnly: !isOwned,
            pinned,
            href: playlist.href,
            coverUrls: playlist.coverUrls,
          });
        },
      });
    }
    return items;
  }, [pinned, playlist, t]);

  return (
    <div className="min-w-0" onContextMenu={menu.open}>
      <Link
        to={playlist.href}
        className="flex min-w-0 items-center gap-[12px] rounded-[12px] px-[8px] py-[7px] no-underline transition-colors duration-150 hover:bg-fill"
      >
        <div className="relative flex h-[42px] w-[42px] shrink-0 items-center justify-center overflow-hidden rounded-[9px] bg-border-alpha-14 shadow-[0_3px_10px_rgba(0,0,0,0.35)]">
          {playlist.coverUrl ? (
            <CoverImage
              src={playlist.coverUrl}
              alt={playlist.title}
              fill
              sizes="42px"
              className="object-cover"
              draggable={false}
              unoptimized
            />
          ) : (
            <PlaylistFill size={16} className="text-border-alpha-33" />
          )}
        </div>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[13px] font-medium text-text-primary">
            {playlist.title}
          </span>
          <span className="truncate text-[11.5px] text-text-tertiary">
            {playlistMeta(playlist, t)}
          </span>
        </span>
        <RightLine size={14} className="shrink-0 text-text-tertiary" />
      </Link>
      <DropdownMenu
        trigger={<span />}
        items={menuItems}
        open={menu.position !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen) menu.close();
        }}
        position={menu.position}
      />
    </div>
  );
}

/** Local dashboard: greeting, hero player, recent tracks, top tracks and playlists. */
export function LocalHomePage() {
  const { t } = useTranslation();
  const [period, setPeriod] = useState<TopTracksPeriod>("7d");
  const [dragRatio, setDragRatio] = useState<number | null>(null);
  const draggingRef = useRef(false);
  const nickname = useLocalProfile((state) => state.nickname);
  const trackStats = useListeningStatsStore((state) => state.tracks);
  const trackDaily = useListeningStatsStore((state) => state.trackDaily);
  const playlistStats = useListeningStatsStore((state) => state.playlists);
  const totalMs = useListeningStatsStore((state) => state.totalMs);
  const totalPlays = useListeningStatsStore((state) => state.totalPlays);
  const pinned = usePinnedPlaylistsStore((state) => state.items);
  const hidden = useHiddenPlaylistsStore((state) => state.hidden);
  const player = usePlayerState();
  const isMobile =
    typeof document !== "undefined" &&
    document.documentElement.classList.contains("mobile-mode");

  // The account feed may have left a bright cover backdrop behind.
  usePageBackdrop(undefined);

  const recentTracks = useMemo<Track[]>(
    () =>
      Object.values(trackStats)
        .sort((a, b) => (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0))
        .map(statToTrack),
    [trackStats],
  );
  const recentDisplay = recentTracks.slice(0, RECENT_LIMIT);

  const liveTrack = player.currentTrack;
  const lastTrack = recentTracks[0] ?? null;
  const activeTrack = liveTrack ?? lastTrack;
  const isLive = Boolean(liveTrack);
  const isPlaying = player.status === "playing";
  const heroDurationMs = isLive
    ? player.durationMs || liveTrack?.durationMs || 0
    : (lastTrack?.durationMs ?? 0);
  const heroPositionMs = isLive ? player.positionMs : 0;
  const heroRatio =
    heroDurationMs > 0
      ? Math.min(1, Math.max(0, heroPositionMs / heroDurationMs))
      : 0;
  const displayRatio = dragRatio ?? heroRatio;
  const displayPositionMs =
    dragRatio !== null && heroDurationMs > 0
      ? Math.round(dragRatio * heroDurationMs)
      : heroPositionMs;
  const upcoming: Track[] =
    isLive && player.currentIndex >= 0
      ? player.queue.slice(player.currentIndex + 1, player.currentIndex + 3)
      : recentTracks.slice(1, 3);

  const liked = useIsTrackLiked(activeTrack?.id);
  const toggleLike = useToggleTrackLike();

  const topTracks = useMemo(
    () => topTracksForPeriod(trackStats, trackDaily, period, TOP_LIMIT),
    [trackStats, trackDaily, period],
  );
  const topQueue = useMemo(() => topTracks.map(statToTrack), [topTracks]);

  const playlists = useMemo(
    () =>
      buildLocalPlaylists(playlistStats, pinned, hidden).slice(
        0,
        PLAYLIST_LIMIT,
      ),
    [playlistStats, pinned, hidden],
  );

  const displayName = nickname?.trim();
  const greetingKeyForNow = greetingKey();
  const greeting = displayName
    ? `${t(greetingKeyForNow)}, ${displayName}`
    : t(greetingKeyForNow);

  const topEmptyMessage =
    period === "7d"
      ? t("home.top_empty_7d")
      : period === "30d"
        ? t("home.top_empty_30d")
        : t("home.top_empty_all");

  const seekTo = (ratio: number) => {
    if (!isLive || heroDurationMs <= 0) return;
    playerEngine.seek(Math.round(Math.min(1, Math.max(0, ratio)) * heroDurationMs));
  };

  const playRecent = (track: Track) => {
    void playerEngine.playTrack(track, recentTracks, "Home", track.coverUrl);
  };

  const playTopTrack = (track: Track) => {
    void playerEngine.playTrack(track, topQueue, "Home", track.coverUrl);
  };

  const handleHeroPrimary = () => {
    if (!activeTrack) return;
    if (isLive) {
      playerEngine.togglePlayPause();
    } else {
      void playerEngine.playTrack(activeTrack);
    }
  };

  const heroPrimaryLabel = isPlaying ? t("common.pause") : t("home.resume");

  return (
    <div
      className={`relative h-full w-full overflow-x-hidden overflow-y-auto bg-transparent pb-(--page-inset-bottom) ${
        isMobile ? "pt-[10px]" : "pt-[50px]"
      }`}
    >
      <div className="relative z-1 flex w-full flex-col px-[12px] pb-[22px] sm:px-[26px]">
        {/* Greeting */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-[16px]">
          <div className="min-w-0">
            <h1 className="m-0 text-[29px] font-[650] leading-[34px] tracking-[-0.028em] text-text-primary">
              {greeting}
            </h1>
            <p className="m-0 mt-[2px] text-[13px] text-text-tertiary">
              {t("home.dashboardSubtitle")}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-[8px]">
            <span className="inline-flex h-[30px] items-center gap-[7px] whitespace-nowrap rounded-full border border-border-alpha-14 bg-fill px-[11px] text-[11.5px] font-medium text-text-secondary backdrop-blur-[18px]">
              <HeadphoneLine size={14} className="shrink-0 opacity-75" />
              <span>{t("home.stat_listening_time", { value: formatListeningTime(totalMs) })}</span>
            </span>
            <span className="inline-flex h-[30px] items-center gap-[7px] whitespace-nowrap rounded-full border border-border-alpha-14 bg-fill px-[11px] text-[11.5px] font-medium text-text-secondary backdrop-blur-[18px]">
              <WaveLine size={14} className="shrink-0 opacity-75" />
              <span>{t("common.plays", { count: totalPlays })}</span>
            </span>
          </div>
        </div>

        {/* Hero */}
        {activeTrack && (
          <TrackMenu track={activeTrack}>
          <section
            data-hero-player
            className="relative mt-[10px] shrink-0 overflow-hidden rounded-panel border border-border-alpha-14 bg-bg-glass shadow-[0_1px_0_rgba(255,255,255,0.08)_inset,0_22px_54px_rgba(0,0,0,0.4)] backdrop-blur-[26px] backdrop-saturate-[1.35]"
          >
            {activeTrack.coverUrl ? (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 scale-[1.08] bg-cover bg-center opacity-55 blur-[6px] saturate-[1.35]"
                style={{
                  backgroundImage: `url("${activeTrack.coverUrl}")`,
                  WebkitMaskImage:
                    "linear-gradient(to left, black 10%, rgba(0, 0, 0, 0.35) 62%, transparent 96%)",
                  maskImage:
                    "linear-gradient(to left, black 10%, rgba(0, 0, 0, 0.35) 62%, transparent 96%)",
                }}
              />
            ) : null}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-r from-bg-surface via-bg-surface/55 to-transparent"
            />
            <div className="relative z-[1] flex min-h-[170px] items-center gap-[18px] p-[12px] sm:px-[16px]">
              <div className="relative h-[112px] w-[112px] shrink-0 overflow-hidden rounded-[14px] bg-fill shadow-[0_16px_34px_rgba(0,0,0,0.5),0_0_0_1px_rgba(255,255,255,0.08)] sm:h-[146px] sm:w-[146px]">
                <CoverImage
                  src={activeTrack.coverUrl}
                  alt={activeTrack.title}
                  fill
                  sizes="146px"
                  className="object-cover"
                  draggable={false}
                  unoptimized
                />
              </div>

              <div className="flex min-w-0 flex-1 flex-col">
                <div className="flex items-center gap-[7px] text-[10.5px] font-semibold uppercase tracking-[0.1em] text-text-secondary">
                  <span className="h-[6px] w-[6px] shrink-0 rounded-full bg-[#41e08b] shadow-[0_0_0_3px_rgba(65,224,139,0.16)]" />
                  <span className="truncate">
                    {isLive ? t("home.nowPlaying") : t("home.jumpBackIn")}
                  </span>
                </div>
                <h2 className="m-0 mt-[6px] truncate text-[27px] font-[650] leading-[30px] tracking-[-0.025em] text-text-primary">
                  {activeTrack.title}
                </h2>
                <div className="mt-[3px] flex min-w-0 text-[13px] text-text-secondary">
                  <ArtistLink
                    name={activeTrack.artists}
                    artistId={activeTrack.artistId}
                    artistList={activeTrack.artistList}
                    className="text-[13px] text-text-secondary"
                  />
                </div>

                <div
                  role="slider"
                  tabIndex={isLive ? 0 : -1}
                  aria-label={t("home.seek_position")}
                  aria-valuemin={0}
                  aria-valuemax={heroDurationMs}
                  aria-valuenow={Math.round(displayPositionMs)}
                  onPointerDown={(event) => {
                    if (
                      !isLive ||
                      heroDurationMs <= 0 ||
                      event.button !== 0
                    ) {
                      return;
                    }
                    draggingRef.current = true;
                    setDragRatio(
                      sliderRatio(event.clientX, event.currentTarget),
                    );
                    if (
                      typeof event.currentTarget.setPointerCapture ===
                      "function"
                    ) {
                      event.currentTarget.setPointerCapture(event.pointerId);
                    }
                  }}
                  onPointerMove={(event) => {
                    if (!draggingRef.current) return;
                    setDragRatio(
                      sliderRatio(event.clientX, event.currentTarget),
                    );
                  }}
                  onPointerUp={(event) => {
                    if (!draggingRef.current) return;
                    draggingRef.current = false;
                    const ratio = sliderRatio(
                      event.clientX,
                      event.currentTarget,
                    );
                    setDragRatio(null);
                    seekTo(ratio);
                  }}
                  onPointerCancel={() => {
                    draggingRef.current = false;
                    setDragRatio(null);
                  }}
                  onClick={(event) => {
                    // Real clicks and drags end in pointerup; detail 0 covers
                    // keyboard/assistive activation without seeking twice.
                    if (event.detail !== 0) return;
                    const rect = event.currentTarget.getBoundingClientRect();
                    if (rect.width <= 0) return;
                    seekTo((event.clientX - rect.left) / rect.width);
                  }}
                  onKeyDown={(event) => {
                    if (!isLive || heroDurationMs <= 0) return;
                    if (event.key === "ArrowRight") {
                      event.preventDefault();
                      playerEngine.seek(
                        Math.min(heroDurationMs, heroPositionMs + 5000),
                      );
                    } else if (event.key === "ArrowLeft") {
                      event.preventDefault();
                      playerEngine.seek(Math.max(0, heroPositionMs - 5000));
                    }
                  }}
                  className={`mt-[11px] w-full max-w-[330px] touch-none select-none outline-none ${
                    isLive && heroDurationMs > 0
                      ? "cursor-pointer"
                      : "cursor-default"
                  }`}
                >
                  <div className="relative h-[4px] rounded-full bg-fill-strong">
                    <div
                      className="absolute inset-y-0 left-0 rounded-full bg-text-primary opacity-90"
                      style={{ width: `${displayRatio * 100}%` }}
                    />
                    <div
                      className="absolute top-1/2 h-[9px] w-[9px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-text-primary shadow-[0_2px_6px_rgba(0,0,0,0.45)]"
                      style={{ left: `${displayRatio * 100}%` }}
                    />
                  </div>
                  <div className="mt-[5px] flex justify-between text-[10.5px] tabular-nums text-text-tertiary">
                    <span>{formatDuration(displayPositionMs)}</span>
                    <span>{formatDuration(heroDurationMs)}</span>
                  </div>
                </div>

                <div className="mt-[11px] flex items-center gap-[8px]">
                  <button
                    type="button"
                    aria-label={heroPrimaryLabel}
                    onClick={handleHeroPrimary}
                    className="inline-flex h-[36px] cursor-pointer items-center gap-[7px] rounded-full border-0 bg-btn-primary-bg pl-[13px] pr-[17px] text-[13px] font-semibold text-btn-primary-text shadow-[0_8px_22px_rgba(0,0,0,0.32)] transition-[transform,background-color] duration-150 hover:-translate-y-px active:scale-[0.97]"
                  >
                    {isPlaying ? (
                      <PauseFill size={14} />
                    ) : (
                      <PlayFill size={14} />
                    )}
                    <span>{heroPrimaryLabel}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={t("common.add_to_queue")}
                    title={t("common.add_to_queue")}
                    disabled={!activeTrack}
                    onClick={() => {
                      if (activeTrack) playerEngine.addToQueue(activeTrack);
                    }}
                    className="grid h-[36px] w-[36px] shrink-0 cursor-pointer place-items-center rounded-full border border-border-alpha-14 bg-fill text-text-primary backdrop-blur-[18px] transition-[background-color,transform] duration-150 hover:bg-fill-hover active:scale-95 disabled:cursor-default disabled:opacity-40"
                  >
                    <PlusLine size={16} />
                  </button>
                  <button
                    type="button"
                    aria-label={liked ? t("common.unlike") : t("common.like")}
                    title={liked ? t("common.unlike") : t("common.like")}
                    aria-pressed={liked}
                    disabled={!activeTrack}
                    onClick={() => {
                      if (activeTrack) toggleLike(activeTrack);
                    }}
                    className={`grid h-[36px] w-[36px] shrink-0 cursor-pointer place-items-center rounded-full border backdrop-blur-[18px] transition-[background-color,transform] duration-150 active:scale-95 disabled:cursor-default disabled:opacity-40 ${
                      liked
                        ? "border-accent-primary/25 bg-accent-primary/15 text-accent-primary"
                        : "border-border-alpha-14 bg-fill text-text-primary hover:bg-fill-hover"
                    }`}
                  >
                    {liked ? <HeartFill size={16} /> : <HeartLine size={16} />}
                  </button>
                </div>
              </div>

              <div className="hidden w-[216px] shrink-0 flex-col self-stretch rounded-[14px] border border-border-alpha-14 bg-bg-surface/40 p-[10px] pb-[8px] backdrop-blur-[18px] lg:flex">
                <div className="flex items-center justify-between px-[2px] pb-[7px] text-[10px] font-semibold uppercase tracking-[0.09em] text-text-tertiary">
                  <span>{t("home.upNext")}</span>
                  <ListCheckLine size={14} />
                </div>
                {upcoming.length > 0 ? (
                  upcoming.map((track) => (
                    <div
                      key={track.id}
                      className="flex items-center gap-[8px] rounded-[8px] px-[2px] py-[4px]"
                    >
                      <div className="relative h-[28px] w-[28px] shrink-0 overflow-hidden rounded-[6px] bg-fill">
                        <CoverImage
                          src={track.coverUrl}
                          alt=""
                          fill
                          sizes="28px"
                          className="object-cover"
                          draggable={false}
                          unoptimized
                        />
                      </div>
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate text-[11.5px] font-medium text-text-primary">
                          {track.title}
                        </span>
                        <ArtistLink
                          name={track.artists}
                          artistId={track.artistId}
                          artistList={track.artistList}
                          className="text-[10.5px] text-text-tertiary"
                        />
                      </span>
                    </div>
                  ))
                ) : (
                  <p className="m-0 px-[2px] py-[4px] text-[11px] text-text-tertiary">
                    {t("player.queue_empty")}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => useQueueDrawerStore.getState().openQueue()}
                  className="mt-auto inline-flex cursor-pointer items-center gap-[4px] self-start border-0 bg-transparent p-0 pt-[4px] text-[11px] font-medium text-text-secondary transition-colors hover:text-text-primary"
                >
                  {t("home.open_queue")}
                  <RightLine size={12} />
                </button>
              </div>
            </div>
          </section>
          </TrackMenu>
        )}

        {/* Recently played */}
        {recentDisplay.length > 0 && (
          <section className="mt-[13px] shrink-0">
            <SectionHead
              title={t("home.recentlyListened")}
              action={
                <SectionLink to="/library" label={t("common.see_all")} />
              }
            />
            <div className="mt-[9px] grid grid-cols-2 gap-[13px] sm:grid-cols-4 lg:grid-cols-7">
              {recentDisplay.map((track) => (
                <TrackMenu key={track.id} track={track} className="min-w-0">
                  <button
                    type="button"
                    data-recent-track={track.id}
                    onClick={() => playRecent(track)}
                    className="group block w-full min-w-0 cursor-pointer border-0 bg-transparent p-0 text-left"
                  >
                    <div className="relative aspect-square overflow-hidden rounded-[14px] bg-fill shadow-[0_10px_24px_rgba(0,0,0,0.34),0_0_0_1px_rgba(255,255,255,0.06)] transition-transform duration-200 ease-out group-hover:-translate-y-[3px]">
                      <CoverImage
                        src={track.coverUrl}
                        alt=""
                        fill
                        sizes="180px"
                        className="object-cover transition-transform duration-300 group-hover:scale-[1.045]"
                        draggable={false}
                        unoptimized
                      />
                      <span className="absolute bottom-[8px] right-[8px] grid h-[34px] w-[34px] translate-y-[5px] scale-[0.94] place-items-center rounded-full bg-btn-primary-bg text-btn-primary-text opacity-0 shadow-[0_8px_18px_rgba(0,0,0,0.42)] transition-all duration-200 group-hover:translate-y-0 group-hover:scale-100 group-hover:opacity-100">
                        <PlayFill size={13} />
                      </span>
                    </div>
                    <div className="mt-[8px] truncate text-[13px] font-medium text-text-primary">
                      {track.title}
                    </div>
                    <div className="mt-[1px] flex min-w-0 text-[11.5px] text-text-tertiary">
                      <ArtistLink
                        name={track.artists}
                        artistId={track.artistId}
                        artistList={track.artistList}
                        className="text-[11.5px] text-text-tertiary"
                      />
                    </div>
                  </button>
                </TrackMenu>
              ))}
            </div>
          </section>
        )}

        {/* Top tracks + playlists */}
        <section className="mt-[14px] grid grid-cols-1 gap-[16px] lg:grid-cols-[1.52fr_1fr]">
          <div className="flex min-w-0 flex-col">
            <SectionHead
              title={t("home.yourTopTracks")}
              action={
                <div className="inline-flex items-center gap-[2px] rounded-[9px] border border-border-alpha-14 bg-fill p-[2px]">
                  {(
                    [
                      ["7d", "home.period_7d"],
                      ["30d", "home.period_30d"],
                      ["all", "home.period_all"],
                    ] as const
                  ).map(([key, labelKey]) => (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={period === key}
                      onClick={() => setPeriod(key)}
                      className={`h-[22px] cursor-pointer rounded-[7px] border-0 px-[9px] text-[11px] font-medium transition-colors ${
                        period === key
                          ? "bg-fill-strong text-text-primary shadow-[0_1px_0_rgba(255,255,255,0.08)_inset]"
                          : "bg-transparent text-text-tertiary hover:text-text-primary"
                      }`}
                    >
                      {t(labelKey)}
                    </button>
                  ))}
                </div>
              }
            />
            <div className="mt-[9px] flex-1 rounded-[18px] border border-border-alpha-14 bg-bg-glass p-[7px] shadow-[0_1px_0_rgba(255,255,255,0.05)_inset] backdrop-blur-[26px] backdrop-saturate-[1.35]">
              {topTracks.length === 0 ? (
                <p className="m-0 flex min-h-[132px] items-center justify-center px-[12px] text-center text-[12.5px] text-text-tertiary">
                  {topEmptyMessage}
                </p>
              ) : (
                topTracks.map((stat, index) => {
                  const track = statToTrack(stat);
                  const duration = formatDuration(stat.durationMs);
                  return (
                    <TrackMenu key={stat.id} track={track}>
                      <div
                        data-top-track={stat.id}
                        className="group flex h-[44px] items-center gap-[11px] rounded-[12px] pl-[8px] pr-[10px] transition-colors duration-150 hover:bg-fill"
                      >
                        <span
                          className={`w-[20px] shrink-0 text-center text-[12px] font-semibold tabular-nums ${
                            index === 0
                              ? "text-text-primary"
                              : "text-text-tertiary"
                          }`}
                        >
                          {String(index + 1).padStart(2, "0")}
                        </span>
                        <div className="relative flex h-[36px] w-[36px] shrink-0 items-center justify-center overflow-hidden rounded-[8px] bg-fill shadow-[0_3px_10px_rgba(0,0,0,0.35)]">
                          {stat.coverUrl ? (
                            <CoverImage
                              src={stat.coverUrl}
                              alt=""
                              fill
                              sizes="36px"
                              className="object-cover"
                              draggable={false}
                              unoptimized
                            />
                          ) : (
                            <PlaylistFill
                              size={15}
                              className="text-border-alpha-33"
                            />
                          )}
                        </div>
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate text-[13px] font-medium text-text-primary">
                            {stat.title}
                          </span>
                          <ArtistLink
                            name={stat.artist}
                            className="text-[11.5px] text-text-tertiary"
                          />
                        </span>
                        <span className="shrink-0 whitespace-nowrap text-[11.5px] tabular-nums text-text-tertiary">
                          {t("common.plays", { count: stat.plays })}
                        </span>
                        <span className="w-[34px] shrink-0 text-right text-[11.5px] tabular-nums text-text-tertiary">
                          {stat.durationMs ? duration : ""}
                        </span>
                        <button
                          type="button"
                          aria-label={`${t("common.play")} ${stat.title}`}
                          onClick={() => playTopTrack(track)}
                          className="grid h-[30px] w-[30px] shrink-0 cursor-pointer place-items-center rounded-full border-0 bg-transparent p-0 text-text-primary opacity-0 transition-all duration-150 hover:bg-fill-hover focus-visible:opacity-100 group-hover:opacity-100"
                        >
                          <PlayFill size={13} />
                        </button>
                      </div>
                    </TrackMenu>
                  );
                })
              )}
            </div>
          </div>

          <div className="flex min-w-0 flex-col">
            <SectionHead
              title={t("home.yourPlaylists")}
              action={<SectionLink to="/library" label={t("common.manage")} />}
            />
            <div className="mt-[9px] flex-1 rounded-[18px] border border-border-alpha-14 bg-bg-glass p-[7px] shadow-[0_1px_0_rgba(255,255,255,0.05)_inset] backdrop-blur-[26px] backdrop-saturate-[1.35]">
              {playlists.length === 0 ? (
                <p className="m-0 flex min-h-[132px] items-center justify-center px-[12px] text-center text-[12.5px] text-text-tertiary">
                  {t("home.no_playlists")}
                </p>
              ) : (
                playlists.map((playlist) => (
                  <PlaylistRow
                    key={playlist.id}
                    playlist={playlist}
                    t={t}
                  />
                ))
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

export default LocalHomePage;
