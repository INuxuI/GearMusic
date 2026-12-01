import { useCallback, useMemo, useState } from "react";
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
  playing: "bg-emerald-400",
  paused: "bg-amber-400",
  offline: "bg-zinc-500/60",
};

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

function LiveChip({ status, t }: { status?: ListeningStatus; t: Translate }) {
  if (!status) {
    return (
      <span className="shrink-0 rounded-full bg-fill px-[9px] py-[4px] text-[10px] text-text-tertiary">
        {t("friends.offline")}
      </span>
    );
  }
  if (status.is_playing) {
    return (
      <span className="flex shrink-0 items-center gap-[5px] rounded-full bg-emerald-500/15 px-[9px] py-[4px] text-[10px] font-[600] text-emerald-400">
        <span className="h-[5px] w-[5px] animate-pulse rounded-full bg-emerald-400" />
        {t("friends.listening")}
      </span>
    );
  }
  return (
    <span className="shrink-0 rounded-full bg-fill px-[9px] py-[4px] text-[10px] text-text-tertiary">
      {t("social.paused")}
    </span>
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
      <div className="flex h-[140px] flex-col items-center justify-center gap-[5px] rounded-[12px] border border-dashed border-border-primary bg-fill/30 text-text-tertiary">
        <PinFill size={16} />
        <span className="text-[10px]">{t("social.pinEmpty")}</span>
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
          className="group relative h-[150px] cursor-pointer overflow-hidden rounded-[12px] border-0 bg-fill-hover p-0 text-left"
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
            <p className="m-0 truncate text-[12px] font-[700] text-white">
              {item.title}
            </p>
            {item.subtitle ? (
              <p className="m-0 truncate text-[10px] text-white/70">
                {item.subtitle}
              </p>
            ) : null}
          </div>
          <span className="absolute right-[8px] top-[8px] flex h-[26px] w-[26px] items-center justify-center rounded-full bg-black/55 text-white opacity-0 backdrop-blur-sm transition-opacity group-hover:opacity-100">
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
  onPlayTrack,
  onOpenPinned,
  t,
}: {
  friend: FriendOverview;
  status?: ListeningStatus;
  onPlayTrack: PlayTrack;
  onOpenPinned: OpenPinned;
  t: Translate;
}) {
  const { profile, stats } = friend;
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
    <article className="flex flex-col gap-[16px] rounded-panel bg-fill p-[18px] backdrop-blur-md">
      <header className="flex items-center gap-[12px]">
        <div className="flex h-[54px] w-[54px] shrink-0 items-center justify-center overflow-hidden rounded-[14px] bg-fill-hover text-[18px] font-[700] text-text-secondary">
          {profile.avatar_url ? (
            <img
              src={profile.avatar_url}
              alt=""
              className="h-full w-full object-cover"
            />
          ) : (
            (profile.display_name || profile.username || "?")
              .slice(0, 1)
              .toUpperCase()
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="m-0 truncate text-[17px] font-[700] text-text-primary">
            {profile.display_name || profile.username}
          </p>
          <p className="m-0 truncate text-[11px] text-text-tertiary">
            @{profile.username}
          </p>
        </div>
        <LiveChip status={status} t={t} />
      </header>

      {status?.track_title ? (
        <button
          type="button"
          onClick={() =>
            onPlayTrack(
              status.track_title,
              status.track_artist,
              status.track_cover,
            )
          }
          className="flex w-full cursor-pointer items-center gap-[10px] rounded-[12px] border-0 bg-fill px-[10px] py-[8px] text-left transition-colors hover:bg-fill-hover"
        >
          <Cover src={status.track_cover} size={40} />
          <div className="min-w-0 flex-1">
            <p className="m-0 truncate text-[12px] font-[600] text-text-primary">
              {status.track_title}
            </p>
            <p className="m-0 truncate text-[10px] text-text-tertiary">
              {status.track_artist}
            </p>
          </div>
          {!status.is_playing ? (
            <span className="shrink-0 rounded-full bg-fill-hover px-[8px] py-[3px] text-[9px] text-text-tertiary">
              {t("social.paused")}
            </span>
          ) : null}
        </button>
      ) : null}

      <section>
        <p className="m-0 mb-[8px] flex items-center gap-[5px] text-[10px] font-[600] uppercase tracking-[0.08em] text-text-tertiary">
          <PinFill size={11} />
          {t("social.pinned")}
        </p>
        <PinnedGrid pinned={stats?.pinned ?? []} onOpen={onOpenPinned} t={t} />
      </section>

      <div className="grid gap-[20px] md:grid-cols-2">
        <section>
          <p className="m-0 mb-[6px] text-[10px] font-[600] uppercase tracking-[0.08em] text-text-tertiary">
            {t("social.topTracks")}
          </p>
          {tracks.length === 0 ? (
            <p className="m-0 py-[8px] text-[11px] text-text-tertiary">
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
                  className="group flex w-full cursor-pointer items-center gap-[9px] rounded-[8px] border-0 bg-transparent py-[4px] pl-[4px] pr-[6px] text-left transition-colors hover:bg-fill"
                >
                  <span className="w-[12px] shrink-0 text-[10px] text-text-tertiary group-hover:hidden">
                    {index + 1}
                  </span>
                  <span className="hidden w-[12px] shrink-0 text-text-primary group-hover:block">
                    <PlayIcon size={10} />
                  </span>
                  <Cover
                    src={track.coverUrl}
                    size={32}
                    className="rounded-[7px]"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="m-0 truncate text-[11px] font-[500] text-text-primary">
                      {track.title}
                    </p>
                    <p className="m-0 truncate text-[10px] text-text-tertiary">
                      {track.artist}
                    </p>
                  </div>
                  <span className="shrink-0 text-[10px] text-text-tertiary">
                    {track.plays}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        <section>
          <p className="m-0 mb-[6px] text-[10px] font-[600] uppercase tracking-[0.08em] text-text-tertiary">
            {t("social.topArtists")}
          </p>
          {artists.length === 0 ? (
            <p className="m-0 py-[8px] text-[11px] text-text-tertiary">
              {t("social.noData")}
            </p>
          ) : (
            <div className="flex flex-col">
              {artists.map(([name, plays], index) => (
                <div
                  key={name}
                  className="relative flex items-center gap-[9px] overflow-hidden rounded-[6px] px-[6px] py-[5px]"
                >
                  <span
                    aria-hidden="true"
                    className="absolute inset-y-[2px] left-0 rounded-[6px] bg-fill"
                    style={{
                      width: `${Math.max(12, (plays / maxArtistPlays) * 100)}%`,
                    }}
                  />
                  <span className="relative w-[12px] shrink-0 text-[10px] text-text-tertiary">
                    {index + 1}
                  </span>
                  <span className="relative min-w-0 flex-1 truncate text-[11px] font-[500] text-text-primary">
                    {name}
                  </span>
                  <span className="relative shrink-0 text-[10px] text-text-tertiary">
                    {plays}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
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
      <div className="flex flex-col gap-[4px] rounded-panel bg-fill p-[8px] backdrop-blur-md">
        <div className="flex items-center justify-between gap-[6px] px-[6px] py-[4px]">
          <div className="flex min-w-0 items-center gap-[6px]">
            <p className="m-0 truncate text-[10px] font-[600] uppercase tracking-[0.08em] text-text-tertiary">
              {t("friends.listTitle")}
            </p>
            <span className="shrink-0 rounded-full bg-fill-hover px-[7px] py-[1px] text-[9px] text-text-secondary">
              {friends.length}
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label={t("friends.manage")}
            title={t("friends.manage")}
            className="flex h-[22px] w-[22px] shrink-0 cursor-pointer items-center justify-center rounded-[7px] border-0 bg-transparent p-0 text-text-tertiary transition-colors hover:bg-fill-hover hover:text-text-primary"
          >
            <Settings4Line size={13} />
          </button>
        </div>
        <div className="flex max-h-[calc(100vh-260px)] flex-col gap-[2px] overflow-y-auto">
          {friends.map((friend) => {
            const status = statuses.find(
              (entry) => entry.user_id === friend.profile.id,
            );
            const presence = presenceOf(status);
            const selected = friend.profile.id === selectedId;
            return (
              <button
                key={friend.profile.id}
                type="button"
                onClick={() => onSelect(friend.profile.id)}
                className={`flex cursor-pointer items-center gap-[9px] rounded-[10px] border-0 px-[6px] py-[6px] text-left transition-colors ${
                  selected ? "bg-fill-strong" : "bg-transparent hover:bg-fill"
                }`}
              >
                <div className="flex h-[34px] w-[34px] shrink-0 items-center justify-center overflow-hidden rounded-[9px] bg-fill-hover text-[12px] font-[700] text-text-secondary">
                  {friend.profile.avatar_url ? (
                    <img
                      src={friend.profile.avatar_url}
                      alt=""
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    (
                      friend.profile.display_name ||
                      friend.profile.username ||
                      "?"
                    )
                      .slice(0, 1)
                      .toUpperCase()
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="m-0 flex items-center gap-[5px] truncate text-[11px] font-[600] text-text-primary">
                    <span
                      aria-hidden="true"
                      className={`h-[6px] w-[6px] shrink-0 rounded-full ${DOT_CLASS[presence]}`}
                    />
                    {friend.profile.display_name || friend.profile.username}
                  </p>
                  <p className="m-0 flex items-center gap-[3px] truncate text-[9px] text-text-tertiary">
                    {status?.track_title ? (
                      <>
                        <Music2Fill size={8} className="shrink-0" />
                        <span className="truncate">{status.track_title}</span>
                      </>
                    ) : presence === "offline" ? (
                      t("friends.offline")
                    ) : (
                      t("friends.online")
                    )}
                  </p>
                </div>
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

  return (
    <div className="relative h-full w-full overflow-y-auto overflow-x-hidden bg-transparent pt-[10px] pb-(--page-inset-bottom)">
      <div className="flex flex-wrap items-end justify-between gap-[10px] px-[24px] pt-[14px]">
        <div>
          <h1 className="m-0 flex items-center gap-[8px] text-title font-[700] text-text-primary">
            <Group2Fill size={20} className="text-text-secondary" />
            {t("friends.title")}
          </h1>
          <p className="m-0 mt-[3px] text-body text-text-secondary">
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
      </div>

      <div className="px-[24px] pt-[16px]">
        {!user ? (
          <div className="flex min-h-[40vh] flex-col items-center justify-center gap-[6px] text-center">
            <Group2Fill size={26} className="text-text-tertiary" />
            <p className="m-0 text-[13px] font-[600] text-text-primary">
              {t("friends.localTitle")}
            </p>
            <p className="m-0 max-w-[340px] text-[11px] text-text-tertiary">
              {t("friends.localHint")}
            </p>
          </div>
        ) : loading ? (
          <div className="grid items-start gap-[14px] lg:grid-cols-[minmax(0,1fr)_248px]">
            <div className="h-[520px] animate-pulse rounded-panel bg-fill-subtle" />
            <div className="h-[220px] animate-pulse rounded-panel bg-fill-subtle" />
          </div>
        ) : friends.length === 0 ? (
          <div className="flex min-h-[40vh] flex-col items-center justify-center gap-[6px] text-center">
            <UserAddLine size={26} className="text-text-tertiary" />
            <p className="m-0 text-[13px] font-[600] text-text-primary">
              {t("friends.empty")}
            </p>
            <p className="m-0 max-w-[340px] text-[11px] text-text-tertiary">
              {t("friends.emptyHint")}
            </p>
            <button
              type="button"
              onClick={() => openSettings("Social")}
              className="mt-[6px] h-[28px] cursor-pointer rounded-[8px] border-0 bg-fill-hover px-[12px] text-[11px] text-text-secondary hover:text-text-primary"
            >
              {t("friends.openSocial")}
            </button>
          </div>
        ) : (
          <div className="grid items-start gap-[14px] lg:grid-cols-[minmax(0,1fr)_248px]">
            {selected ? (
              <FriendDetail
                friend={selected}
                status={selectedStatus}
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
  );
}
