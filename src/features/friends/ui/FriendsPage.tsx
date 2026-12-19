import { useCallback, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import {
  Music2Fill,
  PinFill,
  UserAddLine,
  Group2Fill,
  Settings4Line,
} from "@mingcute/react";
import { useTranslation } from "@/languages";
import { usePageBackdrop } from "@/shared/lib";
import { useToast } from "@/shared/ui";
import { searchCatalog } from "@/shared/youtube";
import { toClientTrack } from "@/shared/api/track";
import { playerEngine } from "@/features/player/engine/playerEngine";
import { useLiveStatus } from "@/features/social/useSocial";
import { useAuth } from "@/features/social/useAuth";
import { useModalStore } from "@/features/library/store/modalStore";
import type { RemoteStats } from "@/features/social/useFriends";
import type { ListeningStatus, PinnedItem } from "@/features/social/types";
import { useFriendsOverview, type FriendOverview } from "../useFriendsOverview";

type Translate = (
  key: string,
  vars?: Record<string, string | number>,
) => string;

type Presence = "playing" | "paused" | "offline";

type PlayTrack = (title: string, artist: string, coverUrl?: string) => void;
type OpenPinned = (item: PinnedItem) => void;

const DOT_CLASS: Record<Presence, string> = {
  playing: "bg-[#41e08b] shadow-[0_0_0_3px_rgba(65,224,139,0.16)]",
  paused: "bg-amber-400",
  offline: "bg-zinc-500/60",
};

const GLASS_HERO =
  "relative overflow-hidden rounded-panel border border-border-alpha-14 bg-bg-glass shadow-[0_1px_0_rgba(255,255,255,0.08)_inset,0_22px_54px_rgba(0,0,0,0.4)] backdrop-blur-[26px] backdrop-saturate-[1.35]";

const GLASS_PANEL =
  "rounded-[18px] border border-border-alpha-14 bg-bg-glass shadow-[0_1px_0_rgba(255,255,255,0.05)_inset] backdrop-blur-[26px] backdrop-saturate-[1.35]";

function presenceOf(status?: ListeningStatus): Presence {
  if (!status) return "offline";
  return status.is_playing ? "playing" : "paused";
}

function Cover({
  src,
  size,
  className = "",
}: {
  src?: string;
  size: number;
  className?: string;
}) {
  return (
    <div
      className={`flex shrink-0 items-center justify-center overflow-hidden rounded-[8px] bg-fill-hover ${className}`}
      style={{ width: size, height: size }}
    >
      {src ? (
        <img src={src} alt="" className="h-full w-full object-cover" />
      ) : (
        <Music2Fill size={size / 2.4} className="text-text-tertiary" />
      )}
    </div>
  );
}

function SectionHead({ title, icon }: { title: string; icon?: ReactNode }) {
  return (
    <div className="flex h-[28px] shrink-0 items-center justify-between gap-[12px] px-[2px]">
      <h3 className="m-0 flex items-center gap-[6px] text-[17px] font-semibold tracking-[-0.015em] text-text-primary">
        {icon}
        {title}
      </h3>
    </div>
  );
}

function PinnedGrid({
  pinned,
  onOpen,
  t,
}: {
  pinned: RemoteStats["pinned"];
  onOpen: OpenPinned;
  t: Translate;
}) {
  if (pinned.length === 0) {
    return (
      <div className="flex h-[96px] flex-col items-center justify-center gap-[5px] rounded-[12px] border border-dashed border-border-alpha-14 bg-fill/25 text-text-tertiary">
        <PinFill size={16} />
        <span className="text-[11.5px]">{t("social.pinEmpty")}</span>
      </div>
    );
  }
  return (
    <div
      className={`grid gap-[10px] ${pinned.length > 1 ? "grid-cols-2" : "grid-cols-1"}`}
    >
      {pinned.map((item) => (
        <button
          key={`${item.kind}-${item.id ?? item.title}`}
          type="button"
          onClick={() => onOpen(item)}
          aria-label={item.title}
          className="group relative h-[140px] cursor-pointer overflow-hidden rounded-[12px] border-0 bg-fill-hover p-0 text-left shadow-[0_10px_24px_rgba(0,0,0,0.34),0_0_0_1px_rgba(255,255,255,0.06)]"
        >
          {item.coverUrl ? (
            <img
              src={item.coverUrl}
              alt=""
              className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
            />
          ) : (
            <div className="absolute inset-0 bg-gradient-to-br from-[#8b5cf6] via-[#c026d3] to-[#ec4899]" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/15 to-transparent" />
          <div className="absolute inset-x-0 bottom-0 p-[10px]">
            <p className="m-0 truncate text-[13px] font-semibold text-white">
              {item.title}
            </p>
            {item.subtitle ? (
              <p className="m-0 truncate text-[11px] text-white/70">
                {item.subtitle}
              </p>
            ) : null}
          </div>
          <span className="absolute right-[8px] top-[8px] flex h-[28px] w-[28px] items-center justify-center rounded-full bg-black/55 text-white opacity-0 backdrop-blur-sm transition-opacity group-hover:opacity-100">
            <PlayIcon />
          </span>
        </button>
      ))}
    </div>
  );
}

function PlayIcon({ size = 12 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M8 5.14v13.72c0 .8.87 1.3 1.56.9l10.9-6.86a1.05 1.05 0 0 0 0-1.8L9.56 4.24A1.05 1.05 0 0 0 8 5.14Z" />
    </svg>
  );
}

function FriendDetail({
  friend,
  status,
  backdropUrl,
  onPlayTrack,
  onOpenPinned,
  t,
}: {
  friend: FriendOverview;
  status?: ListeningStatus;
  backdropUrl?: string;
  onPlayTrack: PlayTrack;
  onOpenPinned: OpenPinned;
  t: Translate;
}) {
  const { profile, stats } = friend;
  const presence = presenceOf(status);
  const displayName = profile.display_name || profile.username;
  const initial = (displayName || "?").slice(0, 1).toUpperCase();
  const tracks = useMemo(
    () =>
      Object.values(stats?.tracks ?? {})
        .sort((a, b) => b.plays - a.plays)
        .slice(0, 5),
    [stats],
  );
  const artists = useMemo(() => {
    const counts = new Map<string, number>();
    Object.values(stats?.tracks ?? {}).forEach((track) => {
      track.artist.split(",").forEach((name) => {
        const key = name.trim();
        if (key) counts.set(key, (counts.get(key) ?? 0) + track.plays);
      });
    });
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  }, [stats]);
  const maxArtistPlays = artists[0]?.[1] ?? 1;

  return (
    <article className="flex min-w-0 flex-col gap-[14px]">
      <section data-friend-hero className={`shrink-0 ${GLASS_HERO}`}>
        {backdropUrl ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 scale-[1.08] bg-cover bg-center opacity-55 blur-[6px] saturate-[1.35]"
            style={{
              backgroundImage: `url("${backdropUrl.replace(/"/g, '\\"')}")`,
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
        <div className="relative z-[1] flex min-h-[136px] items-center gap-[18px] p-[12px] sm:px-[16px]">
          <div className="relative flex h-[104px] w-[104px] shrink-0 items-center justify-center overflow-hidden rounded-[14px] bg-fill text-[34px] font-[650] text-text-secondary shadow-[0_16px_34px_rgba(0,0,0,0.5),0_0_0_1px_rgba(255,255,255,0.08)] sm:h-[124px] sm:w-[124px]">
            {profile.avatar_url ? (
              <img
                src={profile.avatar_url}
                alt=""
                className="h-full w-full object-cover"
              />
            ) : (
              initial
            )}
          </div>
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex items-center gap-[7px] text-[10.5px] font-semibold uppercase tracking-[0.1em] text-text-secondary">
              <span
                className={`h-[6px] w-[6px] shrink-0 rounded-full ${DOT_CLASS[presence]}`}
              />
              <span className="truncate">
                {presence === "playing"
                  ? t("friends.listening")
                  : presence === "paused"
                    ? t("social.paused")
                    : t("friends.offline")}
              </span>
            </div>
            <h2 className="m-0 mt-[6px] truncate text-[27px] font-[650] leading-[30px] tracking-[-0.025em] text-text-primary">
              {displayName}
            </h2>
            <div className="mt-[3px] truncate text-[13px] text-text-secondary">
              @{profile.username}
            </div>
          </div>
        </div>

        {status?.track_title ? (
          <div className="relative z-[1] px-[12px] pb-[12px] sm:px-[16px]">
            <button
              type="button"
              onClick={() =>
                onPlayTrack(
                  status.track_title,
                  status.track_artist,
                  status.track_cover,
                )
              }
              className="flex h-[48px] w-full cursor-pointer items-center gap-[10px] rounded-[12px] border border-border-alpha-14 bg-fill/70 px-[10px] text-left backdrop-blur-[18px] transition-colors duration-150 hover:bg-fill-hover"
            >
              <Cover src={status.track_cover} size={34} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-[12.5px] font-medium text-text-primary">
                  {status.track_title}
                </span>
                <span className="truncate text-[11px] text-text-tertiary">
                  {status.track_artist}
                </span>
              </span>
              {status.is_playing ? (
                <span
                  aria-hidden="true"
                  className="grid h-[30px] w-[30px] shrink-0 place-items-center rounded-full bg-btn-primary-bg text-btn-primary-text shadow-[0_8px_18px_rgba(0,0,0,0.42)]"
                >
                  <PlayIcon size={11} />
                </span>
              ) : (
                <span className="shrink-0 rounded-full border border-border-alpha-14 bg-fill px-[9px] py-[3px] text-[10px] font-medium text-text-tertiary">
                  {t("social.paused")}
                </span>
              )}
            </button>
          </div>
        ) : null}
      </section>

      <section className="flex min-w-0 flex-col">
        <SectionHead
          title={t("social.pinned")}
          icon={<PinFill size={14} className="text-text-tertiary" />}
        />
        <div className={`mt-[9px] p-[7px] ${GLASS_PANEL}`}>
          <PinnedGrid
            pinned={stats?.pinned ?? []}
            onOpen={onOpenPinned}
            t={t}
          />
        </div>
      </section>

      <section className="grid grid-cols-1 gap-[16px] xl:grid-cols-[1.52fr_1fr]">
        <div className="flex min-w-0 flex-col">
          <SectionHead title={t("social.topTracks")} />
          <div className={`mt-[9px] flex-1 p-[7px] ${GLASS_PANEL}`}>
            {tracks.length === 0 ? (
              <p className="m-0 flex min-h-[132px] items-center justify-center px-[12px] text-center text-[12.5px] text-text-tertiary">
                {t("social.noData")}
              </p>
            ) : (
              <div className="flex flex-col">
                {tracks.map((track, index) => (
                  <button
                    key={track.title + track.artist}
                    type="button"
                    onClick={() =>
                      onPlayTrack(track.title, track.artist, track.coverUrl)
                    }
                    className="group flex h-[44px] w-full cursor-pointer items-center gap-[11px] rounded-[12px] border-0 bg-transparent pl-[8px] pr-[10px] text-left transition-colors duration-150 hover:bg-fill"
                  >
                    <span className="w-[20px] shrink-0 text-center text-[12px] font-semibold tabular-nums text-text-tertiary group-hover:hidden">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <span className="hidden w-[20px] shrink-0 items-center justify-center text-text-primary group-hover:flex">
                      <PlayIcon size={11} />
                    </span>
                    <Cover
                      src={track.coverUrl}
                      size={36}
                      className="shadow-[0_3px_10px_rgba(0,0,0,0.35)]"
                    />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-[13px] font-medium text-text-primary">
                        {track.title}
                      </span>
                      <span className="truncate text-[11.5px] text-text-tertiary">
                        {track.artist}
                      </span>
                    </span>
                    <span className="shrink-0 whitespace-nowrap text-[11.5px] tabular-nums text-text-tertiary">
                      {t("common.plays", { count: track.plays })}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex min-w-0 flex-col">
          <SectionHead title={t("social.topArtists")} />
          <div className={`mt-[9px] flex-1 p-[7px] ${GLASS_PANEL}`}>
            {artists.length === 0 ? (
              <p className="m-0 flex min-h-[132px] items-center justify-center px-[12px] text-center text-[12.5px] text-text-tertiary">
                {t("social.noData")}
              </p>
            ) : (
              <div className="flex flex-col">
                {artists.map(([name, plays], index) => (
                  <div
                    key={name}
                    className="relative flex h-[44px] items-center gap-[11px] overflow-hidden rounded-[12px] px-[10px]"
                  >
                    <span
                      aria-hidden="true"
                      className="absolute inset-y-[6px] left-0 rounded-[8px] bg-fill"
                      style={{
                        width: `${Math.max(12, (plays / maxArtistPlays) * 100)}%`,
                      }}
                    />
                    <span className="relative w-[20px] shrink-0 text-center text-[12px] font-semibold tabular-nums text-text-tertiary">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <span className="relative min-w-0 flex-1 truncate text-[13px] font-medium text-text-primary">
                      {name}
                    </span>
                    <span className="relative shrink-0 whitespace-nowrap text-[11.5px] tabular-nums text-text-tertiary">
                      {t("common.plays", { count: plays })}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>
    </article>
  );
}

function FriendsRail({
  friends,
  statuses,
  selectedId,
  onSelect,
  onOpenSettings,
  t,
}: {
  friends: FriendOverview[];
  statuses: ListeningStatus[];
  selectedId?: string;
  onSelect: (id: string) => void;
  onOpenSettings: () => void;
  t: Translate;
}) {
  return (
    <aside className="order-first lg:order-none lg:sticky lg:top-[10px]">
      <div
        className={`flex flex-col gap-[2px] p-[7px] ${GLASS_PANEL} shadow-[0_1px_0_rgba(255,255,255,0.05)_inset,0_18px_44px_rgba(0,0,0,0.32)]`}
      >
        <div className="flex h-[34px] items-center justify-between gap-[6px] px-[8px]">
          <div className="flex min-w-0 items-center gap-[6px]">
            <span className="truncate text-[10.5px] font-semibold uppercase tracking-[0.09em] text-text-tertiary">
              {t("friends.listTitle")}
            </span>
            <span className="shrink-0 rounded-full border border-border-alpha-14 bg-fill px-[7px] py-[1px] text-[10px] font-medium tabular-nums text-text-secondary">
              {friends.length}
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label={t("social.addFriend")}
            title={t("social.addFriend")}
            className="flex h-[24px] w-[24px] shrink-0 cursor-pointer items-center justify-center rounded-[8px] border-0 bg-transparent p-0 text-text-tertiary transition-colors hover:bg-fill-hover hover:text-text-primary"
          >
            <UserAddLine size={14} />
          </button>
        </div>
        <div className="flex max-h-[calc(100vh-260px)] flex-col overflow-y-auto">
          {friends.map((friend) => {
            const status = statuses.find(
              (entry) => entry.user_id === friend.profile.id,
            );
            const presence = presenceOf(status);
            const selected = friend.profile.id === selectedId;
            const name =
              friend.profile.display_name || friend.profile.username;
            return (
              <button
                key={friend.profile.id}
                type="button"
                onClick={() => onSelect(friend.profile.id)}
                className={`flex h-[44px] cursor-pointer items-center gap-[10px] rounded-[12px] border-0 px-[8px] text-left transition-colors duration-150 ${
                  selected
                    ? "bg-fill-strong shadow-[0_1px_0_rgba(255,255,255,0.08)_inset]"
                    : "bg-transparent hover:bg-fill"
                }`}
              >
                <div className="flex h-[34px] w-[34px] shrink-0 items-center justify-center overflow-hidden rounded-[9px] bg-fill-hover text-[12px] font-[650] text-text-secondary">
                  {friend.profile.avatar_url ? (
                    <img
                      src={friend.profile.avatar_url}
                      alt=""
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    (name || "?").slice(0, 1).toUpperCase()
                  )}
                </div>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="flex items-center gap-[6px] truncate text-[13px] font-medium text-text-primary">
                    <span
                      aria-hidden="true"
                      className={`h-[6px] w-[6px] shrink-0 rounded-full ${DOT_CLASS[presence]}`}
                    />
                    <span className="truncate">{name}</span>
                  </span>
                  <span className="flex items-center gap-[4px] truncate text-[11px] text-text-tertiary">
                    {status?.track_title ? (
                      <>
                        <Music2Fill size={9} className="shrink-0" />
                        <span className="truncate">{status.track_title}</span>
                      </>
                    ) : presence === "offline" ? (
                      t("friends.offline")
                    ) : (
                      t("friends.online")
                    )}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </aside>
  );
}

export default function FriendsPage() {
  const { t } = useTranslation();
  const statuses = useLiveStatus();
  const { friends, loading } = useFriendsOverview();
  const { user } = useAuth();
  const openSettings = useModalStore((state) => state.openSettings);
  const { toast } = useToast();
  const navigate = useNavigate();
  const [selectedId, setSelectedId] = useState<string>();
  const isMobile =
    typeof document !== "undefined" &&
    document.documentElement.classList.contains("mobile-mode");

  const playTrack = useCallback<PlayTrack>(
    (title, artist, coverUrl) => {
      const query = `${artist} ${title}`.trim();
      if (!query) return;
      playerEngine.primeUserGesture();
      void (async () => {
        try {
          const results = await searchCatalog(query, "track");
          const first = results.find((item) => item.type === "track");
          if (!first) {
            toast.error(t("friends.playFailed"), { description: title });
            return;
          }
          const track = toClientTrack(first);
          void playerEngine.playTrack(
            track,
            [track],
            `${title} Radio`,
            coverUrl || track.coverUrl,
          );
        } catch {
          toast.error(t("friends.playFailed"), { description: title });
        }
      })();
    },
    [t, toast],
  );

  const openPinned = useCallback<OpenPinned>(
    (item) => {
      if (item.kind === "track") {
        playTrack(item.title, item.subtitle ?? "", item.coverUrl);
        return;
      }
      playerEngine.primeUserGesture();
      void (async () => {
        try {
          const results = await searchCatalog(item.title, "playlist");
          const first = results.find((entry) => entry.type === "playlist");
          if (first) {
            navigate(
              `/collection?id=${encodeURIComponent(first.id)}&type=playlist`,
            );
            return;
          }
        } catch {
          /* fall back to a track search below */
        }
        playTrack(item.title, item.subtitle ?? "", item.coverUrl);
      })();
    },
    [navigate, playTrack],
  );

  const selected =
    friends.find((f) => f.profile.id === selectedId) ?? friends[0];
  const selectedStatus = statuses.find(
    (entry) => entry.user_id === selected?.profile.id,
  );
  const backdrop =
    selected?.profile.avatar_url ??
    selected?.stats?.pinned[0]?.coverUrl ??
    selectedStatus?.track_cover;
  usePageBackdrop(backdrop, { blur: 56, dim: 0.22 });
  const listeningCount = statuses.filter((status) => status.is_playing).length;

  return (
    <div
      data-friends-page
      className={`relative h-full w-full overflow-x-hidden overflow-y-auto bg-transparent pb-(--page-inset-bottom) ${
        isMobile ? "pt-[10px]" : "pt-[50px]"
      }`}
    >
      <div className="relative z-1 flex w-full flex-col px-[12px] pb-[22px] sm:px-[26px]">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-[16px]">
          <div className="min-w-0">
            <h1 className="m-0 text-[29px] font-[650] leading-[34px] tracking-[-0.028em] text-text-primary">
              {t("friends.title")}
            </h1>
            <p className="m-0 mt-[2px] text-[13px] text-text-tertiary">
              {friends.length > 0
                ? t(
                    friends.length === 1
                      ? "friends.countOne"
                      : "friends.countMany",
                    { n: friends.length },
                  )
                : t("friends.subtitle")}
            </p>
          </div>
          {user && friends.length > 0 ? (
            <div className="flex shrink-0 items-center gap-[8px]">
              {listeningCount > 0 ? (
                <span className="inline-flex h-[30px] items-center gap-[7px] whitespace-nowrap rounded-full border border-border-alpha-14 bg-fill px-[11px] text-[11.5px] font-medium text-text-secondary backdrop-blur-[18px]">
                  <span className="h-[6px] w-[6px] shrink-0 rounded-full bg-[#41e08b] shadow-[0_0_0_3px_rgba(65,224,139,0.16)]" />
                  <span>
                    {listeningCount} {t("friends.listening")}
                  </span>
                </span>
              ) : null}
              <button
                type="button"
                onClick={() => openSettings("Social")}
                className="inline-flex h-[30px] cursor-pointer items-center gap-[6px] whitespace-nowrap rounded-full border border-border-alpha-14 bg-fill px-[11px] text-[11.5px] font-medium text-text-secondary backdrop-blur-[18px] transition-colors duration-150 hover:bg-fill-hover hover:text-text-primary"
              >
                <Settings4Line size={13} className="shrink-0 opacity-75" />
                <span>{t("friends.manage")}</span>
              </button>
            </div>
          ) : null}
        </div>

        <div className="mt-[10px]">
          {!user ? (
            <div
              className={`flex min-h-[280px] flex-col items-center justify-center gap-[6px] p-[24px] text-center ${GLASS_HERO}`}
            >
              <Group2Fill size={26} className="text-text-tertiary" />
              <p className="m-0 text-[14px] font-semibold text-text-primary">
                {t("friends.localTitle")}
              </p>
              <p className="m-0 max-w-[360px] text-[12px] text-text-tertiary">
                {t("friends.localHint")}
              </p>
            </div>
          ) : loading ? (
            <div className="grid items-start gap-[16px] lg:grid-cols-[minmax(0,1fr)_248px]">
              <div className="flex flex-col gap-[14px]">
                <div className="h-[210px] animate-pulse rounded-panel border border-border-alpha-14 bg-bg-glass" />
                <div className="h-[180px] animate-pulse rounded-[18px] border border-border-alpha-14 bg-bg-glass" />
              </div>
              <div className="order-first h-[280px] animate-pulse rounded-panel border border-border-alpha-14 bg-bg-glass lg:order-none" />
            </div>
          ) : friends.length === 0 ? (
            <div
              className={`flex min-h-[280px] flex-col items-center justify-center gap-[6px] p-[24px] text-center ${GLASS_HERO}`}
            >
              <UserAddLine size={26} className="text-text-tertiary" />
              <p className="m-0 text-[14px] font-semibold text-text-primary">
                {t("friends.empty")}
              </p>
              <p className="m-0 max-w-[360px] text-[12px] text-text-tertiary">
                {t("friends.emptyHint")}
              </p>
              <button
                type="button"
                onClick={() => openSettings("Social")}
                className="mt-[6px] inline-flex h-[34px] cursor-pointer items-center rounded-full border-0 bg-btn-primary-bg px-[15px] text-[12.5px] font-semibold text-btn-primary-text shadow-[0_8px_22px_rgba(0,0,0,0.32)] transition-transform duration-150 hover:-translate-y-px active:scale-[0.97]"
              >
                {t("friends.openSocial")}
              </button>
            </div>
          ) : (
            <div className="grid items-start gap-[16px] lg:grid-cols-[minmax(0,1fr)_248px]">
              {selected ? (
                <FriendDetail
                  friend={selected}
                  status={selectedStatus}
                  backdropUrl={backdrop}
                  onPlayTrack={playTrack}
                  onOpenPinned={openPinned}
                  t={t}
                />
              ) : null}
              <FriendsRail
                friends={friends}
                statuses={statuses}
                selectedId={selected?.profile.id}
                onSelect={setSelectedId}
                onOpenSettings={() => openSettings("Social")}
                t={t}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
