import { useEffect, useMemo, useState } from "react";
import { ConfirmPill, SegmentBar, ToggleSwitch } from "@/shared/ui";
import { useTranslation } from "@/languages";
import CoverImage from "@/features/covers/ui/CoverImage";
import {
  useListeningStatsStore,
  formatListeningTime,
  formatCount,
  sortByListened,
  topTracks,
  lastNDays,
  resolvePlaylistDisplay,
  rawPlaylistId,
  type PlaylistListeningStat,
  type TrackListeningStat,
} from "@/features/stats";
import {
  SettingRow,
  SettingSection,
  SETTINGS_HERO_CLASS,
  SETTINGS_PANEL_CLASS,
} from "../controls";

const SWATCHES = [
  "bg-text-primary",
  "bg-[#7a4dff]",
  "bg-[#4d71ff]",
  "bg-[#2ec4b6]",
  "bg-text-tertiary/60",
];

function StatTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-[6px]">
      <span className="text-caption text-text-tertiary">{label}</span>
      <span
        className="truncate text-[24px] font-[600] leading-none tracking-[-0.02em] tabular-nums text-text-primary"
        style={{ fontFamily: "var(--font-sf)" }}
      >
        {value}
      </span>
    </div>
  );
}

function PlaylistRow({
  stat,
  rank,
  max,
}: {
  stat: PlaylistListeningStat;
  rank: number;
  max: number;
}) {
  return (
    <div className="flex min-h-[44px] items-center gap-[11px] rounded-[12px] px-[10px] py-[6px] transition-colors hover:bg-fill">
      <span className="w-[18px] shrink-0 text-center text-[12px] font-semibold tabular-nums text-text-tertiary">
        {rank}
      </span>
      <span className="relative h-[36px] w-[36px] shrink-0 overflow-hidden rounded-[8px] bg-fill shadow-[0_3px_10px_rgba(0,0,0,0.35)]">
        {stat.coverUrl ? (
          <CoverImage
            src={stat.coverUrl}
            alt={stat.title}
            fill
            sizes="34px"
            className="object-cover"
            draggable={false}
            unoptimized
          />
        ) : null}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-[4px]">
        <span className="truncate text-label text-text-primary">
          {stat.title}
        </span>
        <span className="h-[3px] w-full overflow-hidden rounded-full bg-border-alpha-14">
          <span
            className="block h-full rounded-full bg-text-primary/70"
            style={{ width: `${Math.max(4, (stat.listenedMs / max) * 100)}%` }}
          />
        </span>
      </span>
      <span className="flex shrink-0 flex-col items-end gap-[2px]">
        <span className="text-label tabular-nums text-text-primary">
          {formatListeningTime(stat.listenedMs)}
        </span>
        <span className="text-caption tabular-nums text-text-tertiary">
          {formatCount(stat.plays)}
        </span>
      </span>
    </div>
  );
}

function TrackRow({ stat, rank }: { stat: TrackListeningStat; rank: number }) {
  return (
    <div className="flex min-h-[44px] items-center gap-[11px] rounded-[12px] px-[10px] py-[6px] transition-colors hover:bg-fill">
      <span className="w-[18px] shrink-0 text-center text-[12px] font-semibold tabular-nums text-text-tertiary">
        {rank}
      </span>
      <span className="relative h-[36px] w-[36px] shrink-0 overflow-hidden rounded-[8px] bg-fill shadow-[0_3px_10px_rgba(0,0,0,0.35)]">
        {stat.coverUrl ? (
          <CoverImage
            src={stat.coverUrl}
            alt={stat.title}
            fill
            sizes="34px"
            className="object-cover"
            draggable={false}
            unoptimized
          />
        ) : null}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
        <span className="truncate text-label text-text-primary">
          {stat.title}
        </span>
        <span className="truncate text-caption text-text-tertiary">
          {stat.artist}
        </span>
      </span>
      <span className="flex shrink-0 flex-col items-end gap-[2px]">
        <span className="text-label tabular-nums text-text-primary">
          {formatListeningTime(stat.listenedMs)}
        </span>
        <span className="text-caption tabular-nums text-text-tertiary">
          {formatCount(stat.plays)}
        </span>
      </span>
    </div>
  );
}

export function ListeningTab({ searchQuery = "" }: { searchQuery?: string }) {
  const { t } = useTranslation();
  const stats = useListeningStatsStore();
  const enabled = useListeningStatsStore((state) => state.enabled);
  const setEnabled = useListeningStatsStore((state) => state.setEnabled);
  const clear = useListeningStatsStore((state) => state.clear);

  // Titles/covers can become available after the stats were recorded (library
  // load, YouTube sync, pinning), so refresh when those sources change.
  const [, setRefreshTick] = useState(0);
  useEffect(() => {
    const refresh = () => setRefreshTick((value) => value + 1);
    window.addEventListener("library:changed", refresh);
    window.addEventListener("auth:changed", refresh);
    return () => {
      window.removeEventListener("library:changed", refresh);
      window.removeEventListener("auth:changed", refresh);
    };
  }, []);

  const playlists = sortByListened(stats.playlists, 6).map((stat) => {
    const id = rawPlaylistId(stat.id);
    const resolved = id ? resolvePlaylistDisplay(id) : null;
    if (resolved) {
      return {
        ...stat,
        title: resolved.title,
        coverUrl: resolved.coverUrl || stat.coverUrl,
      };
    }
    if (
      stat.title === "__unknown__" ||
      /^[A-Za-z0-9_-]{16,}$/.test(stat.title)
    ) {
      return { ...stat, title: t("settings.listening.unknown_playlist") };
    }
    return stat;
  });
  const tracks = useMemo(() => topTracks(stats.tracks, 6), [stats.tracks]);
  const days = useMemo(() => lastNDays(stats.daily, 7), [stats.daily]);
  const maxDay = Math.max(...days.map((day) => day.ms), 1);
  const maxPlaylist = playlists[0]?.listenedMs ?? 1;
  const matches = (title: string) =>
    !searchQuery.trim() ||
    title.toLowerCase().includes(searchQuery.trim().toLowerCase());

  const segments = playlists.slice(0, 4).map((playlist, index) => ({
    key: playlist.id,
    value: playlist.listenedMs,
    swatch: SWATCHES[index],
    label: playlist.title,
  }));
  const otherMs = playlists
    .slice(4)
    .reduce((sum, playlist) => sum + playlist.listenedMs, 0);
  if (otherMs > 0) {
    segments.push({
      key: "other",
      value: otherMs,
      swatch: SWATCHES[4],
      label: t("settings.listening.other"),
    });
  }

  return (
    <div className="flex flex-col gap-[20px]">
      {stats.totalMs > 0 ? (
        <>
          <div
            className={`${SETTINGS_HERO_CLASS} flex flex-col gap-[18px] p-[18px]`}
            style={{ fontFamily: "var(--font-sf)" }}
          >
            <div className="flex items-start gap-[12px]">
              <StatTile
                label={t("settings.listening.total_time")}
                value={formatListeningTime(stats.totalMs)}
              />
              <StatTile
                label={t("settings.listening.plays")}
                value={formatCount(stats.totalPlays)}
              />
              <StatTile
                label={t("settings.listening.playlists")}
                value={formatCount(Object.keys(stats.playlists).length)}
              />
            </div>
            {playlists[0] ? (
              <p className="m-0 text-caption text-text-tertiary">
                {t("settings.listening.most_played", {
                  name: playlists[0].title,
                })}
              </p>
            ) : null}
            <SegmentBar segments={segments} />
            {segments.length > 0 ? (
              <div className="flex flex-wrap gap-x-[16px] gap-y-[6px]">
                {segments.map((segment) => (
                  <span
                    key={segment.key}
                    className="flex items-center gap-[6px] text-caption text-text-tertiary"
                  >
                    <span
                      className={`h-[7px] w-[7px] rounded-full ${segment.swatch}`}
                    />
                    {segment.label}
                  </span>
                ))}
              </div>
            ) : null}
          </div>

          <SettingSection label={t("settings.listening.activity")}>
            <div className="flex h-[96px] items-end gap-[8px] px-[12px] py-[12px]">
              {days.map((day) => (
                <div
                  key={day.key}
                  className="flex h-full flex-1 flex-col items-center justify-end gap-[6px]"
                  title={`${day.key}: ${formatListeningTime(day.ms)}`}
                >
                  <span
                    className="w-full rounded-t-[4px] bg-text-primary/70 transition-all duration-300"
                    style={{
                      height: `${Math.max(2, (day.ms / maxDay) * 100)}%`,
                      opacity: day.ms > 0 ? 1 : 0.15,
                    }}
                  />
                  <span className="text-caption text-text-tertiary">
                    {new Date(`${day.key}T00:00:00`).toLocaleDateString(
                      undefined,
                      { weekday: "short" },
                    )}
                  </span>
                </div>
              ))}
            </div>
          </SettingSection>
        </>
      ) : (
        <div className={`${SETTINGS_PANEL_CLASS} flex flex-col items-center gap-[8px] px-[20px] py-[36px] text-center`}>
          <p className="m-0 text-title font-[600] text-text-primary">
            {t("settings.listening.empty_title")}
          </p>
          <p className="m-0 max-w-[420px] text-body text-text-tertiary">
            {t("settings.listening.empty_desc")}
          </p>
        </div>
      )}

      {playlists.length > 0 ? (
        <SettingSection label={t("settings.listening.top_playlists")}>
          {playlists
            .filter((playlist) => matches(playlist.title))
            .map((playlist, index) => (
              <PlaylistRow
                key={playlist.id}
                stat={playlist}
                rank={index + 1}
                max={maxPlaylist}
              />
            ))}
        </SettingSection>
      ) : null}

      {tracks.length > 0 ? (
        <SettingSection label={t("settings.listening.top_tracks")}>
          {tracks
            .filter((track) => matches(track.title) || matches(track.artist))
            .map((track, index) => (
              <TrackRow key={track.id} stat={track} rank={index + 1} />
            ))}
        </SettingSection>
      ) : null}

      <SettingSection label={t("settings.listening.privacy")}>
        <SettingRow
          title={t("settings.listening.enable_title")}
          description={t("settings.listening.enable_desc")}
          titleKey="settings.listening.enable_title"
          descKey="settings.listening.enable_desc"
          searchQuery={searchQuery}
          control={<ToggleSwitch checked={enabled} onChange={setEnabled} />}
        />
        <SettingRow
          title={t("settings.listening.clear_title")}
          description={t("settings.listening.clear_desc")}
          titleKey="settings.listening.clear_title"
          descKey="settings.listening.clear_desc"
          searchQuery={searchQuery}
          control={
            <ConfirmPill
              label={formatCount(stats.totalPlays)}
              actionLabel={t("settings.listening.clear_action")}
              confirmLabel={t("settings.listening.clear_confirm")}
              onConfirm={clear}
              disabled={stats.totalMs === 0}
            />
          }
        />
      </SettingSection>
    </div>
  );
}
