import { useEffect, useMemo, useRef, useState } from "react";
import {
  HeartFill,
  Music2Fill,
  PinFill,
  PinLine,
  SearchLine,
} from "@mingcute/react";
import { useTranslation } from "@/languages";
import { mediaUrl } from "@/shared/api";
import { searchRaw } from "@/shared/youtube";
import { searchSoundCloudTracks } from "@/shared/media/soundcloud";
import type { SearchResult } from "@/shared/contracts";
import { useLiveStatus, useCompatibility, useProfile } from "../useSocial";
import { useAuth } from "../useAuth";
import { useLocalProfile } from "@/features/profile/store/localProfileStore";
import { useListeningStatsStore } from "@/features/stats/store/listeningStatsStore";
import { useLocalPlaylistsStore } from "@/features/library/store/localPlaylistsStore";
import { useLocalLikesStore } from "@/features/library/store/localLikesStore";
import Dialog from "@/shared/ui/Dialog";
import {
  useFriends,
  getRemoteStats,
  type FriendProfile,
  type RemoteStats,
} from "../useFriends";
import type { GearMusicProfile, PinnedItem } from "../types";
import { isSafeHttpUrl } from "../links";

const SOCIAL_CARD =
  "rounded-[18px] border border-border-alpha-14 bg-bg-glass shadow-[0_1px_0_rgba(255,255,255,0.05)_inset] backdrop-blur-[26px] backdrop-saturate-[1.35]";

interface PinTrackOption {
  id: string;
  title: string;
  artist: string;
  coverUrl: string;
  plays: number;
}

interface PinPlaylistOption {
  id: string;
  title: string;
  coverUrl: string;
  plays: number;
  subtitle: string;
}

function ago(
  ms: number | undefined,
  t: (k: string, vars?: Record<string, string | number>) => string,
): string {
  if (!ms) return "";
  const minutes = Math.floor((Date.now() - ms) / 60000);
  if (minutes < 60) return t("social.justNow");
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t("social.hoursAgo", { n: hours });
  return t("social.daysAgo", { n: Math.floor(hours / 24) });
}

function PinnedBlock({
  items,
  label,
  emptyText,
  addLabel,
  unpinLabel,
  onAdd,
  onRemove,
}: {
  items: PinnedItem[];
  label: string;
  emptyText: string;
  addLabel?: string;
  unpinLabel?: string;
  onAdd?: () => void;
  onRemove?: (item: PinnedItem) => void;
}) {
  const slots: (PinnedItem | null)[] = [items[0] ?? null, items[1] ?? null];

  return (
    <div className="mt-[12px] flex min-h-0 flex-1 flex-col">
      <p className="m-0 mb-[6px] flex items-center gap-[4px] text-[9px] font-[600] uppercase tracking-[0.08em] text-text-tertiary">
        <PinFill size={10} />
        {label}
      </p>
      <div className="grid flex-1 grid-cols-2 content-start gap-[8px]">
        {slots.map((item, index) =>
          item ? (
            <div
              key={`${item.kind}-${item.id ?? item.title}`}
              className="relative h-[clamp(140px,20vh,190px)] overflow-hidden rounded-[12px] bg-fill-hover"
            >
              {item.coverUrl ? (
                <img
                  src={item.coverUrl}
                  alt=""
                  className="absolute inset-0 h-full w-full object-cover"
                />
              ) : (
                <div className="absolute inset-0 bg-gradient-to-br from-[#8b5cf6] via-[#c026d3] to-[#ec4899]" />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/25 to-transparent" />
              <span className="absolute left-[6px] top-[6px] flex h-[20px] w-[20px] items-center justify-center rounded-full bg-black/45 text-white/90">
                <PinFill size={10} />
              </span>
              {onRemove ? (
                <button
                  type="button"
                  aria-label={unpinLabel ?? label}
                  title={unpinLabel ?? label}
                  onClick={() => onRemove(item)}
                  className="absolute right-[5px] top-[5px] flex h-[20px] w-[20px] cursor-pointer items-center justify-center rounded-full border-0 bg-black/45 text-[10px] text-white/80 hover:bg-black/70 hover:text-white"
                >
                  ✕
                </button>
              ) : null}
              <div className="absolute inset-x-0 bottom-0 p-[8px]">
                <p className="m-0 truncate text-[11px] font-[700] text-white">
                  {item.title}
                </p>
                {item.subtitle ? (
                  <p className="m-0 truncate text-[9px] text-white/70">
                    {item.subtitle}
                  </p>
                ) : null}
              </div>
            </div>
          ) : onAdd ? (
            <button
              key={`empty-${index}`}
              type="button"
              onClick={onAdd}
              className="flex h-[clamp(140px,20vh,190px)] cursor-pointer flex-col items-center justify-center gap-[6px] rounded-[12px] border border-dashed border-border-primary bg-fill/40 px-[8px] text-text-tertiary transition-colors hover:bg-fill hover:text-text-secondary"
            >
              <PinLine size={18} />
              <span className="text-center text-[9px] leading-[1.3]">
                {index === 0 ? emptyText : (addLabel ?? emptyText)}
              </span>
            </button>
          ) : (
            <div
              key={`empty-${index}`}
              className="flex h-[clamp(140px,20vh,190px)] flex-col items-center justify-center gap-[5px] rounded-[12px] border border-dashed border-border-primary bg-fill/30 px-[8px] text-text-tertiary"
            >
              <PinLine size={16} />
              <span className="text-center text-[9px] leading-[1.3]">
                {emptyText}
              </span>
            </div>
          ),
        )}
      </div>
    </div>
  );
}

export function SocialPanel() {
  const { t } = useTranslation();
  const statuses = useLiveStatus();
  const compatibility = useCompatibility();
  const { profile, save } = useProfile();
  const { user, signOut } = useAuth();
  const nickname = useLocalProfile((state) => state.nickname);
  const setNickname = useLocalProfile((state) => state.setNickname);
  const tracks = useListeningStatsStore((state) => state.tracks);
  const playlists = useListeningStatsStore((state) => state.playlists);
  const totalMs = useListeningStatsStore((state) => state.totalMs);
  const totalPlays = useListeningStatsStore((state) => state.totalPlays);
  const pinned = useListeningStatsStore((state) => state.pinned);
  const setPinned = useListeningStatsStore((state) => state.setPinned);
  const localPlaylists = useLocalPlaylistsStore((state) => state.playlists);
  const likedTracks = useLocalLikesStore((state) => state.tracks);
  const stats = useMemo(
    () => ({ tracks, playlists, totalMs, totalPlays }),
    [tracks, playlists, totalMs, totalPlays],
  );
  const [editing, setEditing] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [bio, setBio] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const friendRequestRef = useRef(0);
  const [friendError, setFriendError] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [selectedFriend, setSelectedFriend] = useState<FriendProfile | null>(
    null,
  );
  const {
    friends,
    requests,
    addFriend,
    removeFriend,
    acceptRequest,
    declineRequest,
    cancelRequest,
    searchUsers,
  } = useFriends(statuses);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<GearMusicProfile[]>([]);
  const [pinPickerOpen, setPinPickerOpen] = useState(false);
  const [pinTab, setPinTab] = useState<"tracks" | "playlists">("tracks");
  const [pinQuery, setPinQuery] = useState("");
  const [remoteStats, setRemoteStats] = useState<RemoteStats | null>(null);
  const friendErrorText = (err: string): string => {
    if (err === "User not found") return t("social.friendNotFound");
    if (err === "Cannot add yourself") return t("social.cannotAddSelf");
    if (err === "Not signed in") return t("social.notSignedIn");
    return err;
  };

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.display_name ?? nickname ?? "");
      setBio(profile.bio ?? "");
      setAvatarUrl(profile.avatar_url ?? "");
    }
  }, [profile, nickname]);

  const recent = useMemo(
    () =>
      Object.values(stats.tracks)
        .sort((a, b) => (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0))
        .slice(0, 5),
    [stats.tracks],
  );
  const topArtists = useMemo(() => {
    const counts = new Map<string, number>();
    Object.values(stats.tracks).forEach((track) => {
      const name = track.artist.split(",")[0].trim();
      if (name) counts.set(name, (counts.get(name) ?? 0) + track.plays);
    });
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  }, [stats.tracks]);
  const topTracks = useMemo(
    () =>
      Object.values(stats.tracks)
        .sort((a, b) => b.plays - a.plays)
        .slice(0, 5),
    [stats.tracks],
  );
  const topPlaylists = useMemo(
    () =>
      Object.values(stats.playlists)
        .filter(
          (playlist) =>
            Boolean(playlist.coverUrl) &&
            playlist.plays > 0 &&
            playlist.title !== "Playlist" &&
            playlist.title !== "__unknown__",
        )
        .sort((a, b) => b.plays - a.plays)
        .slice(0, 4),
    [stats.playlists],
  );

  const pinnableTracks = useMemo(() => {
    const byId = new Map<string, PinTrackOption>();
    for (const track of Object.values(stats.tracks)) {
      byId.set(track.id, {
        id: track.id,
        title: track.title,
        artist: track.artist,
        coverUrl: track.coverUrl,
        plays: track.plays,
      });
    }
    // Tracks that were never played still live in the device library (likes
    // and local playlists); the picker must find them too.
    for (const track of likedTracks) {
      if (byId.has(track.id)) continue;
      byId.set(track.id, {
        id: track.id,
        title: track.title,
        artist: track.artists,
        coverUrl: track.coverUrl,
        plays: 0,
      });
    }
    for (const playlist of localPlaylists) {
      for (const track of playlist.tracks) {
        if (byId.has(track.id)) continue;
        byId.set(track.id, {
          id: track.id,
          title: track.title,
          artist: track.artists,
          coverUrl: track.coverUrl,
          plays: 0,
        });
      }
    }
    return [...byId.values()].sort((a, b) => b.plays - a.plays);
  }, [stats.tracks, likedTracks, localPlaylists]);

  const pinnablePlaylists = useMemo(() => {
    const byId = new Map<string, PinPlaylistOption>();
    for (const playlist of Object.values(stats.playlists)) {
      if (
        playlist.plays <= 0 ||
        playlist.title === "__unknown__" ||
        playlist.title === "Playlist"
      ) {
        continue;
      }
      byId.set(playlist.id, {
        id: playlist.id,
        title: playlist.title,
        coverUrl: playlist.coverUrl,
        plays: playlist.plays,
        subtitle: "",
      });
    }
    for (const playlist of localPlaylists) {
      if (byId.has(playlist.id)) continue;
      byId.set(playlist.id, {
        id: playlist.id,
        title: playlist.title,
        coverUrl: playlist.tracks[0]?.coverUrl ?? "",
        plays: 0,
        subtitle: `${playlist.tracks.length} ${t("social.tracks")}`,
      });
    }
    return [...byId.values()].sort((a, b) => b.plays - a.plays);
  }, [stats.playlists, localPlaylists, t]);
  const pinFilter = pinQuery.trim().toLowerCase();
  const [pinRemoteItems, setPinRemoteItems] = useState<SearchResult[]>([]);
  const [pinSearchLoading, setPinSearchLoading] = useState(false);

  // Album tracks and albums that were never played are not in the listening
  // stats, so the picker also searches the catalogs and merges those results.
  // SoundCloud answers quickly; YouTube Music is given a short budget because
  // its search can be blocked for a long time, and the local results above
  // remain usable either way.
  useEffect(() => {
    const query = pinQuery.trim();
    if (!pinPickerOpen || query.length < 2) {
      setPinRemoteItems([]);
      setPinSearchLoading(false);
      return;
    }

    let cancelled = false;
    let pending = 3;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 3500);
    setPinRemoteItems([]);
    setPinSearchLoading(true);

    const done = () => {
      pending -= 1;
      if (pending === 0 && !cancelled) setPinSearchLoading(false);
    };

    const merge = (incoming: SearchResult[]) => {
      if (cancelled) return;
      setPinRemoteItems((current) => {
        const seen = new Set(current.map((item) => `${item.type}:${item.id}`));
        return [
          ...current,
          ...incoming.filter((item) => {
            const key = `${item.type}:${item.id}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          }),
        ];
      });
    };

    const timer = window.setTimeout(() => {
      void searchSoundCloudTracks(query, controller.signal)
        .then((hits) => merge(hits.map((hit) => hit.track)))
        .catch(() => undefined)
        .finally(done);
      void searchRaw(query, "track", controller.signal)
        .then((items) => merge(items))
        .catch(() => undefined)
        .finally(done);
      void searchRaw(query, "album", controller.signal)
        .then((items) => merge(items))
        .catch(() => undefined)
        .finally(done);
    }, 300);

    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(timer);
      window.clearTimeout(timeout);
    };
  }, [pinPickerOpen, pinQuery]);

  const remotePinTracks = useMemo(() => {
    if (!pinFilter) return [];
    return pinRemoteItems
      .filter(
        (item): item is Extract<SearchResult, { type: "track" }> =>
          item.type === "track",
      )
      .slice(0, 20)
      .map((track) => ({
        id: track.id,
        title: track.title,
        artist: track.artists
          .map((artist) => artist.name)
          .filter(Boolean)
          .join(", "),
        coverUrl: track.cover ? mediaUrl(track.cover.url) : "",
      }));
  }, [pinFilter, pinRemoteItems]);

  const remotePinAlbums = useMemo(() => {
    if (!pinFilter) return [];
    return pinRemoteItems
      .filter(
        (item): item is Extract<SearchResult, { type: "album" }> =>
          item.type === "album",
      )
      .slice(0, 20)
      .map((album) => ({
        id: album.id,
        title: album.title,
        subtitle: album.artists
          .map((artist) => artist.name)
          .filter(Boolean)
          .join(", "),
        coverUrl: album.cover ? mediaUrl(album.cover.url) : "",
        plays: 0,
      }));
  }, [pinFilter, pinRemoteItems]);

  const filteredTracks = useMemo(() => {
    const local = pinFilter
      ? pinnableTracks.filter((track) =>
          `${track.title} ${track.artist}`.toLowerCase().includes(pinFilter),
        )
      : pinnableTracks;
    if (!pinFilter) return local.slice(0, 12);
    const seen = new Set(local.map((track) => track.id));
    return [
      ...local,
      ...remotePinTracks.filter((track) => !seen.has(track.id)),
    ].slice(0, 60);
  }, [pinnableTracks, pinFilter, remotePinTracks]);

  const filteredPlaylists = useMemo(() => {
    const local = pinFilter
      ? pinnablePlaylists.filter((playlist) =>
          playlist.title.toLowerCase().includes(pinFilter),
        )
      : pinnablePlaylists;
    if (!pinFilter) return local.slice(0, 12);
    const seen = new Set(local.map((playlist) => playlist.id));
    return [
      ...local,
      ...remotePinAlbums.filter((album) => !seen.has(album.id)),
    ].slice(0, 60);
  }, [pinnablePlaylists, pinFilter, remotePinAlbums]);

  const friendTracks = useMemo(
    () => Object.values(remoteStats?.tracks ?? {}),
    [remoteStats],
  );
  const friendRecent = useMemo(
    () =>
      [...friendTracks]
        .sort((a, b) => (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0))
        .slice(0, 5),
    [friendTracks],
  );
  const friendTopArtists = useMemo(() => {
    const counts = new Map<string, number>();
    friendTracks.forEach((track) => {
      track.artist.split(",").forEach((name) => {
        const key = name.trim();
        if (key) counts.set(key, (counts.get(key) ?? 0) + track.plays);
      });
    });
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  }, [friendTracks]);
  const friendTopTracks = useMemo(
    () => [...friendTracks].sort((a, b) => b.plays - a.plays).slice(0, 5),
    [friendTracks],
  );
  const friendPlaylists = useMemo(
    () =>
      Object.values(remoteStats?.playlists ?? {})
        .filter(
          (playlist) =>
            playlist.plays > 0 &&
            playlist.title !== "__unknown__" &&
            playlist.title !== "Playlist",
        )
        .sort((a, b) => b.plays - a.plays),
    [remoteStats],
  );
  const featuredPlaylist =
    friendPlaylists.find((playlist) =>
      /liked|liké|favori/i.test(playlist.title),
    ) ??
    friendPlaylists[0] ??
    null;
  const selectedStatus = selectedFriend
    ? (statuses.find((status) => status.user_id === selectedFriend.id) ??
      selectedFriend.status)
    : undefined;

  useEffect(() => {
    if (searchQuery.trim().length < 2) {
      setSearchResults([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void searchUsers(searchQuery).then((results) => {
        if (!cancelled) setSearchResults(results);
      });
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery, searchUsers]);

  const openFriendProfile = (profile: FriendProfile) => {
    const requestId = ++friendRequestRef.current;
    setSelectedFriend(profile);
    setRemoteStats(null);
    void getRemoteStats(profile.id).then((stats) => {
      // Ignore a slow response for a profile the user already left.
      if (friendRequestRef.current === requestId) setRemoteStats(stats);
    });
  };

  const pinItem = (item: PinnedItem) => {
    setPinned(
      [
        ...pinned.filter(
          (entry) => !(entry.kind === item.kind && entry.id === item.id),
        ),
        item,
      ].slice(-2),
    );
    setPinPickerOpen(false);
  };

  const pickAvatar = (file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const image = new Image();
      image.onload = () => {
        const canvas = document.createElement("canvas");
        const size = 256;
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        const scale = Math.max(size / image.width, size / image.height);
        const w = image.width * scale;
        const h = image.height * scale;
        ctx.drawImage(image, (size - w) / 2, (size - h) / 2, w, h);
        setAvatarUrl(canvas.toDataURL("image/jpeg", 0.82));
      };
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  if (!user) {
    return (
      <div className="flex flex-col gap-[20px]">
        <div className={`${SOCIAL_CARD} flex flex-col gap-[12px] border-dashed p-[20px]`}>
          <p className="m-0 text-[13px] font-[600] text-text-tertiary">
            {t("social.local_section_title")}
          </p>
          <p className="m-0 text-[12px] leading-[1.5] text-text-tertiary">
            {t("social.local_section_desc")}
          </p>
          <button
            type="button"
            onClick={() => {
              setNickname("");
              window.dispatchEvent(new Event("gearmusic:show-account"));
            }}
            className="h-[36px] w-fit cursor-pointer rounded-full border-0 bg-btn-primary-bg px-[15px] text-[12px] font-semibold text-btn-primary-text shadow-[0_8px_22px_rgba(0,0,0,0.32)] transition-transform duration-150 hover:-translate-y-px active:scale-[0.97]"
          >
            {t("social.create_account")}
          </button>
        </div>
      </div>
    );
  }

  const title = profile?.display_name || nickname || "GearMusic";
  const handle = profile?.username || user.email?.split("@")[0] || "gearmusic";
  const totalMinutes = Math.round(stats.totalMs / 60000);

  return (
    <div className="flex flex-col gap-[20px]">
      <section className={`${SOCIAL_CARD} p-[18px]`}>
        <div className="flex items-start gap-[14px]">
          <div className="flex h-[62px] w-[62px] shrink-0 items-center justify-center overflow-hidden rounded-[16px] bg-fill-hover text-[22px] font-[700] text-text-secondary">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt=""
                className="h-full w-full object-cover"
              />
            ) : (
              title.slice(0, 1).toUpperCase()
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="m-0 truncate text-[22px] font-[700] text-text-primary">
              {title}
            </p>
            <p className="m-0 text-[12px] text-text-tertiary">
              {t("social.handle", { name: handle })}
            </p>
            {profile?.bio ? (
              <p className="m-0 mt-[6px] text-[12px] text-text-secondary">
                {profile.bio}
              </p>
            ) : null}
          </div>
          <div className="flex flex-col items-end gap-[8px]">
            <button
              type="button"
              onClick={() => void signOut()}
              className="h-[28px] cursor-pointer rounded-full border border-border-alpha-14 bg-fill px-[11px] text-[11px] text-text-secondary backdrop-blur-[18px] hover:bg-fill-hover hover:text-text-primary"
            >
              {t("social.sign_out")}
            </button>
            <button
              type="button"
              onClick={() => {
                setEditing((v) => !v);
                setProfileError(null);
              }}
              className="h-[28px] cursor-pointer rounded-full border border-border-alpha-14 bg-fill px-[11px] text-[11px] text-text-secondary backdrop-blur-[18px] hover:bg-fill-hover hover:text-text-primary"
            >
              {t("social.editProfile")}
            </button>
          </div>
        </div>
        <p className="m-0 mt-[12px] text-[11px] text-text-tertiary">
          {stats.totalPlays} {t("social.tracks")} · {totalMinutes}{" "}
          {t("social.min")} · {friends.length} {t("social.friends")}
        </p>

        {editing ? (
          <div className="mt-[14px] flex flex-col gap-[8px] border-t border-border-primary pt-[14px]">
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                pickAvatar(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <div className="flex gap-[8px]">
              <button
                type="button"
                onClick={() => avatarInputRef.current?.click()}
                className="h-[30px] cursor-pointer rounded-full border border-border-alpha-14 bg-fill px-[11px] text-[11px] text-text-secondary backdrop-blur-[18px] hover:bg-fill-hover hover:text-text-primary"
              >
                {t("social.changeAvatar") || "Changer l'avatar"}
              </button>
              {avatarUrl ? (
                <button
                  type="button"
                  onClick={() => setAvatarUrl("")}
                  className="h-[30px] cursor-pointer rounded-full border border-border-alpha-14 bg-fill px-[11px] text-[11px] text-text-secondary backdrop-blur-[18px] hover:bg-fill-hover hover:text-text-primary"
                >
                  {t("social.removeAvatar") || "Retirer"}
                </button>
              ) : null}
            </div>
            <input
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder={t("social.display_name")}
              className="h-[34px] rounded-full border border-border-alpha-14 bg-fill px-[12px] text-[12px] text-text-primary outline-none backdrop-blur-[18px]"
            />
            <textarea
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder={t("social.bio")}
              className="min-h-[56px] rounded-[12px] border border-border-alpha-14 bg-fill p-[10px] text-[12px] text-text-primary outline-none backdrop-blur-[18px]"
            />
            <div className="flex gap-[8px]">
              <input
                value={linkUrl}
                onChange={(e) => setLinkUrl(e.target.value)}
                placeholder={t("social.link_url")}
                className="h-[34px] min-w-0 flex-1 rounded-full border border-border-alpha-14 bg-fill px-[12px] text-[12px] text-text-primary outline-none backdrop-blur-[18px]"
              />
            </div>
            {profileError ? (
              <p className="m-0 text-[11px] text-red-400">{profileError}</p>
            ) : null}
            <button
              type="button"
              onClick={() => {
                const links = [...(profile?.links ?? [])];
                if (linkUrl.trim()) {
                  let label = linkUrl.trim();
                  try {
                    label = new URL(linkUrl.trim()).hostname.replace(
                      /^www\./,
                      "",
                    );
                  } catch {}
                  links.push({ label, url: linkUrl.trim() });
                }
                void save({
                  bio,
                  display_name: displayName,
                  links,
                  banner_url: profile?.banner_url ?? "",
                  avatar_url: avatarUrl,
                }).then((ok) => {
                  if (!ok) {
                    setProfileError(t("settings.profile.save_failed"));
                    return;
                  }
                  setProfileError(null);
                  setEditing(false);
                  setLinkUrl("");
                });
              }}
              className="h-[34px] w-fit cursor-pointer rounded-full border-0 bg-btn-primary-bg px-[15px] text-[12px] font-semibold text-btn-primary-text shadow-[0_8px_22px_rgba(0,0,0,0.32)] transition-transform duration-150 hover:-translate-y-px active:scale-[0.97]"
            >
              {t("social.save")}
            </button>
          </div>
        ) : null}

        {!editing && profile?.links?.length ? (
          <div className="mt-[12px] flex flex-wrap gap-[6px]">
            {profile.links
              .filter((link) => isSafeHttpUrl(link.url))
              .map((link, i) => (
                <a
                  key={i}
                  href={link.url}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-full border border-border-alpha-14 bg-fill px-[10px] py-[4px] text-[11px] text-text-secondary no-underline backdrop-blur-[18px] hover:bg-fill-hover hover:text-text-primary"
                >
                  {link.label}
                </a>
              ))}
          </div>
        ) : null}

        {editing && profile?.links?.length ? (
          <div className="mt-[12px] flex flex-wrap gap-[6px]">
            {profile.links
              .filter((link) => isSafeHttpUrl(link.url))
              .map((link, i) => (
                <span
                  key={i}
                  className="flex items-center gap-[4px] rounded-full border border-border-alpha-14 bg-fill py-[3px] pl-[10px] pr-[4px] backdrop-blur-[18px]"
                >
                  <a
                    href={link.url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[11px] text-text-secondary no-underline hover:text-text-primary"
                  >
                    {link.label}
                  </a>
                  <button
                    type="button"
                    aria-label="Remove link"
                    title="Remove link"
                    onClick={() => {
                      void save({
                        links: (profile?.links ?? []).filter(
                          (entry) => entry !== link,
                        ),
                      }).then((ok) => {
                        setProfileError(
                          ok ? null : t("settings.profile.save_failed"),
                        );
                      });
                    }}
                    className="flex h-[18px] w-[18px] cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-text-tertiary hover:bg-white/10 hover:text-text-primary"
                  >
                    <svg
                      width="10"
                      height="10"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      aria-hidden
                    >
                      <path d="M6 6l12 12M18 6L6 18" />
                    </svg>
                  </button>
                </span>
              ))}
          </div>
        ) : null}
      </section>

      <div className="grid grid-cols-2 gap-[12px]">
        <section className={`${SOCIAL_CARD} flex h-full flex-col p-[14px]`}>
          <p className="m-0 mb-[10px] text-[13px] font-[600] text-text-primary">
            {t("social.recent")}
          </p>
          {recent.length === 0 ? (
            <p className="m-0 text-[11px] text-text-tertiary">
              {t("social.noData")}
            </p>
          ) : (
            recent.map((track) => (
              <div
                key={track.id}
                className="mb-[6px] flex items-center gap-[7px]"
              >
                <div className="h-[26px] w-[26px] shrink-0 overflow-hidden rounded-[6px] bg-fill-hover">
                  {track.coverUrl ? (
                    <img
                      src={track.coverUrl}
                      alt=""
                      className="h-full w-full object-cover"
                    />
                  ) : null}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="m-0 truncate text-[10px] font-[500] text-text-primary">
                    {track.title}
                  </p>
                  <p className="m-0 truncate text-[9px] text-text-tertiary">
                    {track.artist}
                  </p>
                </div>
                <span className="shrink-0 text-[8px] text-text-tertiary">
                  {ago(track.lastPlayedAt, t)}
                </span>
              </div>
            ))
          )}
          <PinnedBlock
            items={pinned}
            label={t("social.pinned")}
            emptyText={t("social.pinPrompt")}
            addLabel={t("social.pinAdd")}
            unpinLabel={t("social.unpin")}
            onAdd={() => {
              setPinTab("tracks");
              setPinQuery("");
              setPinPickerOpen(true);
            }}
            onRemove={(item) =>
              setPinned(pinned.filter((entry) => entry !== item))
            }
          />
        </section>

        <div className="flex flex-col gap-[12px]">
          {topPlaylists.length === 0 ? (
            <p className="m-0 text-[11px] text-text-tertiary">
              {t("social.noData")}
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-[8px]">
              {topPlaylists.map((playlist) => (
                <div
                  key={playlist.id}
                  className="overflow-hidden rounded-[12px] border border-border-alpha-14 bg-fill"
                >
                  <div className="aspect-square w-full bg-fill-hover">
                    {playlist.coverUrl ? (
                      <img
                        src={playlist.coverUrl}
                        alt=""
                        className="h-full w-full object-cover"
                      />
                    ) : null}
                  </div>
                  <p className="m-0 truncate px-[8px] pt-[6px] text-[10px] font-[600] text-text-primary">
                    {playlist.title}
                  </p>
                  <p className="m-0 truncate px-[8px] pb-[8px] text-[9px] text-text-tertiary">
                    {playlist.plays} {t("social.tracks")}
                  </p>
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 gap-[8px]">
            <section className={`${SOCIAL_CARD} min-w-0 p-[10px]`}>
              <p className="m-0 mb-[8px] text-[12px] font-[600] text-text-primary">
                {t("social.topArtists")}
              </p>
              {topArtists.map(([name], i) => (
                <div
                  key={name}
                  className="mb-[4px] flex items-center gap-[6px] rounded-[7px] bg-fill px-[7px] py-[4px]"
                >
                  <span className="text-[10px] font-[700] text-text-tertiary">
                    {i + 1}
                  </span>
                  <span className="truncate text-[10px] text-text-primary">
                    {name}
                  </span>
                </div>
              ))}
            </section>

            <section className={`${SOCIAL_CARD} min-w-0 p-[10px]`}>
              <div className="mb-[8px] flex items-center justify-between gap-[4px]">
                <p className="m-0 text-[12px] font-[600] text-text-primary">
                  {t("social.topTracks")}
                </p>
                <span className="shrink-0 text-[9px] text-text-tertiary">
                  {Math.round(
                    Object.values(stats.tracks).reduce(
                      (sum, x) => sum + x.listenedMs,
                      0,
                    ) / 60000,
                  )}{" "}
                  {t("social.min")}
                </span>
              </div>
              {topTracks.map((track, i) => (
                <div
                  key={track.id}
                  className="mb-[4px] flex items-center gap-[6px]"
                >
                  <span className="text-[10px] font-[700] text-text-tertiary">
                    {i + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="m-0 truncate text-[10px] text-text-primary">
                      {track.title}
                    </p>
                    <p className="m-0 truncate text-[9px] text-text-tertiary">
                      {track.artist}
                    </p>
                  </div>
                </div>
              ))}
            </section>
          </div>
        </div>
      </div>

      <section className={`${SOCIAL_CARD} p-[14px]`}>
        <div className="mb-[10px] flex items-center justify-between gap-[8px]">
          <p className="m-0 text-[13px] font-[600] text-text-primary">
            {t("social.live_status")}
          </p>
          <input
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setFriendError(null);
            }}
            placeholder={t("social.searchUsers") || "Search username"}
            className="h-[30px] w-[170px] rounded-full border border-border-alpha-14 bg-fill px-[11px] text-[11px] text-text-primary outline-none backdrop-blur-[18px]"
          />
        </div>
        {searchResults.length > 0 ? (
          <div className="mb-[10px] flex flex-col gap-[4px] rounded-[10px] bg-fill p-[6px]">
            {searchResults.map((result) => (
              <div key={result.id} className="flex items-center gap-[8px]">
                <button
                  type="button"
                  onClick={() =>
                    openFriendProfile({
                      ...result,
                      status: statuses.find((s) => s.user_id === result.id),
                    })
                  }
                  className="min-w-0 flex-1 cursor-pointer truncate rounded-[7px] border-0 bg-transparent px-[6px] py-[5px] text-left text-[11px] text-text-primary hover:bg-white/5"
                >
                  {result.display_name || result.username}{" "}
                  <span className="text-text-tertiary">@{result.username}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void addFriend(result.username).then((err) => {
                      if (err) setFriendError(friendErrorText(err));
                      else setSearchQuery("");
                    })
                  }
                  className="h-[24px] cursor-pointer rounded-full border-0 bg-btn-primary-bg px-[10px] text-[10px] font-[600] text-btn-primary-text"
                >
                  {t("social.addFriend")}
                </button>
              </div>
            ))}
          </div>
        ) : null}
        {friendError ? (
          <p className="m-0 mb-[8px] text-[11px] text-red-400">{friendError}</p>
        ) : null}
        {requests.length > 0 ? (
          <div className="mb-[10px] rounded-[10px] bg-fill p-[8px]">
            <p className="m-0 mb-[6px] text-[9px] font-[600] uppercase tracking-[0.08em] text-text-tertiary">
              {t("social.friendRequests")} · {requests.length}
            </p>
            {requests.map((request) => (
              <div
                key={`${request.direction}-${request.id}`}
                className="mb-[6px] flex items-center gap-[8px] last:mb-0"
              >
                <div className="flex h-[28px] w-[28px] shrink-0 items-center justify-center overflow-hidden rounded-[7px] bg-fill-hover text-[11px] font-[700] text-text-secondary">
                  {request.avatar_url ? (
                    <img
                      src={request.avatar_url}
                      alt=""
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    (request.display_name || request.username || "?")
                      .slice(0, 1)
                      .toUpperCase()
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="m-0 truncate text-[11px] font-[600] text-text-primary">
                    {request.display_name || request.username}
                  </p>
                  <p className="m-0 truncate text-[9px] text-text-tertiary">
                    {request.direction === "incoming"
                      ? t("social.wantsToAddYou")
                      : t("social.requestSent")}
                  </p>
                </div>
                {request.direction === "incoming" ? (
                  <>
                    <button
                      type="button"
                      onClick={() => void acceptRequest(request.id)}
                      className="h-[24px] shrink-0 cursor-pointer rounded-full border-0 bg-btn-primary-bg px-[10px] text-[10px] font-[600] text-btn-primary-text"
                    >
                      {t("social.acceptRequest")}
                    </button>
                    <button
                      type="button"
                      aria-label={t("social.declineRequest")}
                      title={t("social.declineRequest")}
                      onClick={() => void declineRequest(request.id)}
                      className="flex h-[24px] w-[24px] shrink-0 cursor-pointer items-center justify-center rounded-[7px] border-0 bg-transparent text-text-tertiary hover:bg-white/10 hover:text-text-primary"
                    >
                      ✕
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => void cancelRequest(request.id)}
                    className="h-[24px] shrink-0 cursor-pointer rounded-full border border-border-alpha-14 bg-fill px-[9px] text-[10px] text-text-secondary backdrop-blur-[18px] hover:bg-fill-hover"
                  >
                    {t("social.cancelRequest")}
                  </button>
                )}
              </div>
            ))}
          </div>
        ) : null}
        {friends.length === 0 ? (
          <p className="m-0 text-[12px] text-text-tertiary">
            {t("social.noFriendsYet")}
          </p>
        ) : (
          friends.map((friend) => (
            <div
              key={friend.id}
              className="mb-[8px] flex items-center gap-[8px] rounded-[10px] bg-fill p-[8px]"
            >
              <div className="flex h-[30px] w-[30px] shrink-0 items-center justify-center overflow-hidden rounded-[8px] bg-fill-hover text-[12px] font-[700] text-text-secondary">
                {friend.avatar_url ? (
                  <img
                    src={friend.avatar_url}
                    alt=""
                    className="h-full w-full object-cover"
                  />
                ) : (
                  (friend.display_name || friend.username || "?")
                    .slice(0, 1)
                    .toUpperCase()
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="m-0 truncate text-[12px] font-[600] text-text-primary">
                  {friend.display_name || friend.username}
                </p>
                <p className="m-0 truncate text-[10px] text-text-tertiary">
                  {friend.status?.track_title
                    ? `${t("social.listeningTo")} ${friend.status.track_title}${friend.status.track_artist ? ` — ${friend.status.track_artist}` : ""}`
                    : t("social.offline")}
                </p>
              </div>
              <button
                type="button"
                onClick={() => openFriendProfile(friend)}
                className="h-[24px] cursor-pointer rounded-full border border-border-alpha-14 bg-fill px-[9px] text-[10px] text-text-secondary backdrop-blur-[18px] hover:bg-fill-hover"
              >
                {t("social.viewProfile")}
              </button>
              <button
                type="button"
                aria-label={t("social.removeFriend")}
                title={t("social.removeFriend")}
                onClick={() => void removeFriend(friend.id)}
                className="flex h-[24px] w-[24px] cursor-pointer items-center justify-center rounded-[7px] border-0 bg-transparent text-text-tertiary hover:bg-white/10 hover:text-text-primary"
              >
                ✕
              </button>
            </div>
          ))
        )}
      </section>

      <section className={`${SOCIAL_CARD} p-[14px]`}>
        <p className="m-0 mb-[8px] text-[13px] font-[600] text-text-primary">
          {t("social.compatibility")}
        </p>
        {compatibility.length === 0 ? (
          <p className="m-0 text-[12px] text-text-tertiary">
            {t("social.no_compatibility")}
          </p>
        ) : (
          compatibility.map((c) => (
            <p key={c.friendId} className="m-0 text-[11px] text-text-secondary">
              {c.friendName} — {c.percent}%
            </p>
          ))
        )}
      </section>

      <Dialog
        open={Boolean(selectedFriend)}
        onOpenChange={(next) => {
          if (!next) {
            setSelectedFriend(null);
            setRemoteStats(null);
          }
        }}
        maxWidth={820}
        className="p-0"
      >
        {selectedFriend ? (
          <div className="flex max-h-[85vh] flex-col overflow-y-auto font-sans">
            <div className="flex items-start gap-[16px] p-[20px] pb-[14px]">
              <div className="flex h-[72px] w-[72px] shrink-0 items-center justify-center overflow-hidden rounded-[18px] bg-fill-hover text-[24px] font-[700] text-text-secondary">
                {selectedFriend.avatar_url ? (
                  <img
                    src={selectedFriend.avatar_url}
                    alt=""
                    className="h-full w-full object-cover"
                  />
                ) : (
                  (
                    selectedFriend.display_name ||
                    selectedFriend.username ||
                    "?"
                  )
                    .slice(0, 1)
                    .toUpperCase()
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="m-0 truncate text-[22px] font-[700] text-text-primary">
                  {selectedFriend.display_name || selectedFriend.username}
                </p>
                <p className="m-0 text-[12px] text-text-tertiary">
                  @{selectedFriend.username}
                </p>
                {selectedFriend.bio ? (
                  <p className="m-0 mt-[6px] text-[12px] text-text-secondary">
                    {selectedFriend.bio}
                  </p>
                ) : null}
                <p className="m-0 mt-[8px] text-[11px] text-text-tertiary">
                  {remoteStats?.totalPlays ?? 0} {t("social.tracks")} ·{" "}
                  {Math.round((remoteStats?.totalMs ?? 0) / 60000)}{" "}
                  {t("social.min")}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                title="Close"
                onClick={() => {
                  setSelectedFriend(null);
                  setRemoteStats(null);
                }}
                className="flex h-[28px] w-[28px] shrink-0 cursor-pointer items-center justify-center rounded-[8px] border-0 bg-transparent text-[14px] text-text-tertiary hover:bg-white/10 hover:text-text-primary"
              >
                ✕
              </button>
            </div>

            <div className={`${SOCIAL_CARD} mx-[20px] p-[12px]`}>
              <p className="m-0 text-[10px] font-[600] uppercase tracking-[0.08em] text-text-tertiary">
                {t("social.listeningTo")}
              </p>
              {selectedStatus?.track_title ? (
                <div className="mt-[8px] flex items-center gap-[10px]">
                  <div className="flex h-[38px] w-[38px] shrink-0 items-center justify-center overflow-hidden rounded-[8px] bg-fill-hover">
                    {selectedStatus.track_cover ? (
                      <img
                        src={selectedStatus.track_cover}
                        alt=""
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <Music2Fill size={18} className="text-text-tertiary" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="m-0 truncate text-[12px] font-[600] text-text-primary">
                      {selectedStatus.track_title}
                    </p>
                    <p className="m-0 truncate text-[10px] text-text-tertiary">
                      {selectedStatus.track_artist}
                    </p>
                  </div>
                  {selectedStatus.is_playing ? (
                    <span className="flex shrink-0 items-center gap-[5px] text-[9px] text-emerald-400">
                      <span className="h-[6px] w-[6px] animate-pulse rounded-full bg-emerald-400" />
                      Live
                    </span>
                  ) : (
                    <span className="shrink-0 text-[9px] text-text-tertiary">
                      {t("social.paused")}
                    </span>
                  )}
                </div>
              ) : (
                <p className="m-0 mt-[6px] text-[12px] text-text-tertiary">
                  {t("social.offline")}
                </p>
              )}
            </div>

            <div className="grid grid-cols-[1.05fr_1fr] gap-[12px] p-[20px] pt-[12px]">
              <section className={`${SOCIAL_CARD} flex h-full flex-col p-[12px]`}>
                <p className="m-0 mb-[10px] text-[13px] font-[600] text-text-primary">
                  {t("social.recent")}
                </p>
                {friendRecent.length === 0 ? (
                  <p className="m-0 text-[11px] text-text-tertiary">
                    {t("social.noData")}
                  </p>
                ) : (
                  friendRecent.map((track) => (
                    <div
                      key={track.title + track.artist}
                      className="mb-[6px] flex items-center gap-[7px]"
                    >
                      <div className="flex h-[26px] w-[26px] shrink-0 items-center justify-center overflow-hidden rounded-[6px] bg-fill-hover">
                        {track.coverUrl ? (
                          <img
                            src={track.coverUrl}
                            alt=""
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <Music2Fill
                            size={14}
                            className="text-text-tertiary"
                          />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="m-0 truncate text-[10px] font-[500] text-text-primary">
                          {track.title}
                        </p>
                        <p className="m-0 truncate text-[9px] text-text-tertiary">
                          {track.artist}
                        </p>
                      </div>
                      <span className="shrink-0 text-[8px] text-text-tertiary">
                        {ago(track.lastPlayedAt, t)}
                      </span>
                    </div>
                  ))
                )}
                <PinnedBlock
                  items={remoteStats?.pinned ?? []}
                  label={t("social.pinned")}
                  emptyText={t("social.pinEmpty")}
                />
              </section>

              <div className="flex min-w-0 flex-col gap-[10px]">
                <section className={`${SOCIAL_CARD} overflow-hidden p-[10px]`}>
                  <div className="relative aspect-[1.9] w-full overflow-hidden rounded-[10px] bg-gradient-to-br from-[#8b5cf6] via-[#c026d3] to-[#ec4899]">
                    {featuredPlaylist?.coverUrl ? (
                      <img
                        src={featuredPlaylist.coverUrl}
                        alt=""
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center">
                        <HeartFill size={46} className="text-white/90" />
                      </div>
                    )}
                  </div>
                  <p className="m-0 mt-[8px] truncate text-[12px] font-[600] text-text-primary">
                    {featuredPlaylist?.title ||
                      t("library.liked_songs") ||
                      "Liked Music"}
                  </p>
                  <p className="m-0 text-[10px] text-text-tertiary">
                    {featuredPlaylist?.plays ?? friendTracks.length}{" "}
                    {t("social.tracks")}
                  </p>
                </section>

                <div className="grid grid-cols-2 gap-[8px]">
                  <section className={`${SOCIAL_CARD} min-w-0 p-[10px]`}>
                    <p className="m-0 mb-[8px] text-[12px] font-[600] text-text-primary">
                      {t("social.topArtists")}
                    </p>
                    {friendTopArtists.length === 0 ? (
                      <p className="m-0 text-[10px] text-text-tertiary">
                        {t("social.noData")}
                      </p>
                    ) : (
                      friendTopArtists.map(([name], i) => (
                        <div
                          key={name}
                          className="mb-[4px] flex items-center gap-[6px] rounded-[7px] bg-fill px-[7px] py-[4px]"
                        >
                          <span className="text-[10px] font-[700] text-text-tertiary">
                            {i + 1}
                          </span>
                          <span className="truncate text-[10px] text-text-primary">
                            {name}
                          </span>
                        </div>
                      ))
                    )}
                  </section>

                  <section className={`${SOCIAL_CARD} min-w-0 p-[10px]`}>
                    <div className="mb-[8px] flex items-center justify-between gap-[4px]">
                      <p className="m-0 text-[12px] font-[600] text-text-primary">
                        {t("social.topTracks")}
                      </p>
                      <span className="shrink-0 text-[9px] text-text-tertiary">
                        {Math.round((remoteStats?.totalMs ?? 0) / 60000)}{" "}
                        {t("social.min")}
                      </span>
                    </div>
                    {friendTopTracks.length === 0 ? (
                      <p className="m-0 text-[10px] text-text-tertiary">
                        {t("social.noData")}
                      </p>
                    ) : (
                      friendTopTracks.map((track, i) => (
                        <div
                          key={track.title + track.artist}
                          className="mb-[4px] flex items-center gap-[6px]"
                        >
                          <span className="text-[10px] font-[700] text-text-tertiary">
                            {i + 1}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="m-0 truncate text-[10px] text-text-primary">
                              {track.title}
                            </p>
                            <p className="m-0 truncate text-[9px] text-text-tertiary">
                              {track.artist}
                            </p>
                          </div>
                        </div>
                      ))
                    )}
                  </section>
                </div>
              </div>
            </div>

            {selectedFriend.links?.length ? (
              <div className="flex flex-wrap gap-[6px] px-[20px] pb-[18px]">
                {selectedFriend.links
                  .filter((link) => isSafeHttpUrl(link.url))
                  .map((link, i) => (
                    <a
                      key={i}
                      href={link.url}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-full border border-border-alpha-14 bg-fill px-[10px] py-[4px] text-[11px] text-text-secondary no-underline backdrop-blur-[18px]"
                    >
                      {link.label}
                    </a>
                  ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </Dialog>

      <Dialog
        open={pinPickerOpen}
        onOpenChange={(open) => {
          setPinPickerOpen(open);
          if (!open) setPinQuery("");
        }}
        maxWidth={520}
        className="p-0"
      >
        <div className="flex max-h-[70vh] flex-col font-sans">
          <div className="flex items-start justify-between gap-[10px] p-[18px] pb-[12px]">
            <div className="min-w-0">
              <p className="m-0 text-[16px] font-[700] text-text-primary">
                {t("social.pinDialogTitle")}
              </p>
              <p className="m-0 mt-[2px] text-[11px] text-text-tertiary">
                {t("social.pinDialogDesc")}
              </p>
            </div>
            <button
              type="button"
              aria-label="Close"
              title="Close"
              onClick={() => setPinPickerOpen(false)}
              className="flex h-[26px] w-[26px] shrink-0 cursor-pointer items-center justify-center rounded-[8px] border-0 bg-transparent text-[13px] text-text-tertiary hover:bg-white/10 hover:text-text-primary"
            >
              ✕
            </button>
          </div>

          <div className="mx-[18px] flex gap-[2px] rounded-[9px] border border-border-alpha-14 bg-fill p-[2px]">
            <button
              type="button"
              onClick={() => setPinTab("tracks")}
              className={`h-[28px] flex-1 cursor-pointer rounded-[7px] border-0 text-[11px] font-medium ${
                pinTab === "tracks"
                  ? "bg-fill-strong text-text-primary shadow-[0_1px_0_rgba(255,255,255,0.08)_inset]"
                  : "bg-transparent text-text-secondary hover:text-text-primary"
              }`}
            >
              {t("social.pinTracks")}
            </button>
            <button
              type="button"
              onClick={() => setPinTab("playlists")}
              className={`h-[28px] flex-1 cursor-pointer rounded-[7px] border-0 text-[11px] font-medium ${
                pinTab === "playlists"
                  ? "bg-fill-strong text-text-primary shadow-[0_1px_0_rgba(255,255,255,0.08)_inset]"
                  : "bg-transparent text-text-secondary hover:text-text-primary"
              }`}
            >
              {t("social.pinAlbums")}
            </button>
          </div>

          <div className="mx-[18px] mt-[10px] flex items-center gap-[8px] rounded-full border border-border-alpha-14 bg-fill px-[12px] backdrop-blur-[18px]">
            <SearchLine size={13} className="shrink-0 text-text-tertiary" />
            <input
              value={pinQuery}
              onChange={(e) => setPinQuery(e.target.value)}
              placeholder={t("social.pinSearch")}
              className="h-[32px] min-w-0 flex-1 border-0 bg-transparent text-[11px] text-text-primary outline-none placeholder:text-text-tertiary"
            />
            {pinQuery ? (
              <button
                type="button"
                aria-label="Clear"
                title="Clear"
                onClick={() => setPinQuery("")}
                className="flex h-[18px] w-[18px] shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-fill-hover text-[9px] text-text-tertiary hover:text-text-primary"
              >
                ✕
              </button>
            ) : null}
          </div>

          <div className="mt-[10px] flex-1 overflow-y-auto px-[12px] pb-[12px]">
            {pinTab === "tracks" ? (
              pinFilter.length >= 2 &&
              pinSearchLoading &&
              filteredTracks.length === 0 ? (
                <p className="m-0 px-[6px] py-[10px] text-[11px] text-text-tertiary">
                  {t("common.loading")}
                </p>
              ) : filteredTracks.length === 0 ? (
                <p className="m-0 px-[6px] py-[10px] text-[11px] text-text-tertiary">
                  {pinFilter
                    ? t("social.pinNoResults")
                    : t("social.pinNoItems")}
                </p>
              ) : (
                <>
                  {pinFilter.length >= 2 && pinSearchLoading ? (
                    <p className="m-0 px-[6px] pb-[6px] text-[10px] text-text-tertiary">
                      {t("common.loading")}
                    </p>
                  ) : null}
                  <div className="grid grid-cols-2 gap-[4px]">
                    {filteredTracks.map((track) => {
                      const active = pinned.some(
                        (entry) =>
                          entry.kind === "track" && entry.id === track.id,
                      );
                      return (
                        <button
                          key={track.id}
                          type="button"
                          onClick={() =>
                            pinItem({
                              kind: "track",
                              id: track.id,
                              title: track.title,
                              subtitle: track.artist,
                              coverUrl: track.coverUrl,
                            })
                          }
                          className={`flex min-w-0 cursor-pointer items-center gap-[8px] rounded-[9px] border-0 p-[6px] text-left ${
                            active
                              ? "bg-fill text-text-primary"
                              : "bg-transparent text-text-secondary hover:bg-fill"
                          }`}
                        >
                          <div className="flex h-[38px] w-[38px] shrink-0 items-center justify-center overflow-hidden rounded-[7px] bg-fill-hover">
                            {track.coverUrl ? (
                              <img
                                src={track.coverUrl}
                                alt=""
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <Music2Fill
                                size={16}
                                className="text-text-tertiary"
                              />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="m-0 truncate text-[11px] font-[600] text-text-primary">
                              {track.title}
                            </p>
                            <p className="m-0 truncate text-[9px] text-text-tertiary">
                              {track.artist}
                            </p>
                          </div>
                          {active ? (
                            <PinFill
                              size={12}
                              className="shrink-0 text-emerald-400"
                            />
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </>
              )
            ) : pinFilter.length >= 2 &&
              pinSearchLoading &&
              filteredPlaylists.length === 0 ? (
              <p className="m-0 px-[6px] py-[10px] text-[11px] text-text-tertiary">
                {t("common.loading")}
              </p>
            ) : filteredPlaylists.length === 0 ? (
              <p className="m-0 px-[6px] py-[10px] text-[11px] text-text-tertiary">
                {pinFilter ? t("social.pinNoResults") : t("social.pinNoItems")}
              </p>
            ) : (
              <>
                {pinFilter.length >= 2 && pinSearchLoading ? (
                  <p className="m-0 px-[6px] pb-[6px] text-[10px] text-text-tertiary">
                    {t("common.loading")}
                  </p>
                ) : null}
                <div className="grid grid-cols-2 gap-[4px]">
                  {filteredPlaylists.map((playlist) => {
                    const active = pinned.some(
                      (entry) =>
                        entry.kind === "playlist" && entry.id === playlist.id,
                    );
                    return (
                      <button
                        key={playlist.id}
                        type="button"
                        onClick={() =>
                          pinItem({
                            kind: "playlist",
                            id: playlist.id,
                            title: playlist.title,
                            subtitle:
                              playlist.plays > 0
                                ? `${playlist.plays} ${t("social.tracks")}`
                                : playlist.subtitle,
                            coverUrl: playlist.coverUrl,
                          })
                        }
                        className={`flex min-w-0 cursor-pointer items-center gap-[8px] rounded-[9px] border-0 p-[6px] text-left ${
                          active
                            ? "bg-fill text-text-primary"
                            : "bg-transparent text-text-secondary hover:bg-fill"
                        }`}
                      >
                        <div className="flex h-[38px] w-[38px] shrink-0 items-center justify-center overflow-hidden rounded-[7px] bg-fill-hover">
                          {playlist.coverUrl ? (
                            <img
                              src={playlist.coverUrl}
                              alt=""
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <Music2Fill
                              size={16}
                              className="text-text-tertiary"
                            />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="m-0 truncate text-[11px] font-[600] text-text-primary">
                            {playlist.title}
                          </p>
                          <p className="m-0 truncate text-[9px] text-text-tertiary">
                            {playlist.plays > 0
                              ? `${playlist.plays} ${t("social.tracks")}`
                              : playlist.subtitle}
                          </p>
                        </div>
                        {active ? (
                          <PinFill
                            size={12}
                            className="shrink-0 text-emerald-400"
                          />
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          {pinned.length > 0 ? (
            <div className="border-t border-border-primary p-[12px]">
              <button
                type="button"
                onClick={() => {
                  setPinned([]);
                  setPinPickerOpen(false);
                }}
                className="h-[30px] w-full cursor-pointer rounded-full border border-border-alpha-14 bg-fill text-[11px] text-text-secondary backdrop-blur-[18px] hover:bg-fill-hover hover:text-text-primary"
              >
                {t("social.unpinAll")}
              </button>
            </div>
          ) : null}
        </div>
      </Dialog>
    </div>
  );
}
