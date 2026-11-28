import { useCallback, useEffect, useState } from "react";
import {
  Dialog,
  DialogActions,
  DialogButton,
  DialogHeader,
  useToast,
} from "@/shared/ui";
import CoverImage from "@/features/covers/ui/CoverImage";
import { searchRaw } from "@/shared/youtube";
import { audioCache } from "@/shared/storage/audioCache";
import { useTranslation } from "@/languages";
import { playerEngine, usePlayerStore } from "../engine/playerEngine";
import { forgetYoutubeStandIn } from "../engine/youtubeStandIn";
import { clearExactSongVersions } from "../engine/exactSongVersion";
import { useTrackSourceModalStore } from "../store/trackSourceModalStore";
import { useTrackSourceOverrideStore } from "../store/trackSourceOverrideStore";

interface Candidate {
  id: string;
  title: string;
  artists: string;
  durationMs: number;
  coverUrl: string;
}

function toCandidate(item: unknown): Candidate | null {
  if (!item || typeof item !== "object") return null;
  const row = item as Record<string, unknown>;
  if (
    row.type !== "track" ||
    typeof row.id !== "string" ||
    !/^[a-zA-Z0-9_-]{11}$/.test(row.id)
  ) {
    return null;
  }
  const rawArtists = row.artists;
  const artists = Array.isArray(rawArtists)
    ? rawArtists
        .map((artist) =>
          artist && typeof artist === "object" && "name" in artist
            ? String((artist as { name?: unknown }).name ?? "")
            : "",
        )
        .filter(Boolean)
        .join(", ")
    : typeof rawArtists === "string"
      ? rawArtists
      : "";
  const cover = row.cover as { url?: unknown } | undefined;

  return {
    id: row.id,
    title: typeof row.title === "string" ? row.title : "",
    artists,
    durationMs: typeof row.durationMs === "number" ? row.durationMs : 0,
    coverUrl:
      typeof cover?.url === "string"
        ? cover.url
        : typeof row.coverUrl === "string"
          ? row.coverUrl
          : "",
  };
}

function extractVideoId(text: string): string | null {
  const fromUrl = text.match(
    /(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|shorts\/|embed\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/,
  );
  if (fromUrl) return fromUrl[1];
  const trimmed = text.trim();
  return /^[a-zA-Z0-9_-]{11}$/.test(trimmed) ? trimmed : null;
}

function formatDuration(ms: number) {
  if (!ms) return "--:--";
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.floor((ms % 60_000) / 1000);
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

/** Lets the user pick the exact YouTube upload for a mis-matched track. */
export function TrackSourceModal() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const track = useTrackSourceModalStore((state) => state.track);
  const close = useTrackSourceModalStore((state) => state.close);
  const setOverride = useTrackSourceOverrideStore((state) => state.setOverride);
  const removeOverride = useTrackSourceOverrideStore(
    (state) => state.removeOverride,
  );
  const override = useTrackSourceOverrideStore((state) =>
    track ? state.overrides[track.id] : undefined,
  );

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Candidate[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  const search = useCallback(
    async (customQuery?: string) => {
      if (!track) return;
      const q =
        (customQuery ?? query).trim() || `${track.artists} ${track.title}`;
      setLoading(true);
      setFailed(false);
      try {
        const queries = [
          q,
          `${track.title} ${track.artists}`.trim(),
          `${q} official audio`.trim(),
        ];
        const batches = await Promise.all(
          queries.flatMap((text) => [
            searchRaw(text, "track"),
            searchRaw(text, "video"),
          ]),
        );
        const seen = new Set<string>();
        const normalized = (value: string) =>
          value.toLowerCase().replace(/[^a-z0-9]/g, "");
        const wantedTitle = normalized(track.title);
        const wantedArtist = normalized(track.artists.split(",")[0] ?? "");
        const candidates = batches
          .flat()
          .map(toCandidate)
          .filter((item): item is Candidate => {
            if (!item || seen.has(item.id)) return false;
            seen.add(item.id);
            return true;
          })
          .map((item) => {
            const title = normalized(item.title);
            const artist = normalized(item.artists);
            const delta = Math.abs(item.durationMs - track.durationMs);
            let score = 0;
            if (title.includes(wantedTitle) || wantedTitle.includes(title))
              score += 3;
            if (wantedArtist && artist.includes(wantedArtist)) score += 2;
            if (delta < 2000) score += 3;
            else if (delta < 5000) score += 2;
            else if (delta < 10000) score += 1;
            return { item, score };
          })
          .sort((a, b) => b.score - a.score)
          .map(({ item }) => item);

        // A pasted YouTube URL/ID is the most reliable signal: use it directly.
        const pastedId = extractVideoId(q);
        const pasted: Candidate | null = pastedId
          ? {
              id: pastedId,
              title: track.title,
              artists: t("player.version_pasted"),
              durationMs: track.durationMs,
              coverUrl: `https://i.ytimg.com/vi/${pastedId}/hqdefault.jpg`,
            }
          : null;
        setResults(
          pasted && !candidates.some((item) => item.id === pasted.id)
            ? [pasted, ...candidates]
            : candidates,
        );
      } catch {
        setFailed(true);
        setResults([]);
      } finally {
        setLoading(false);
      }
    },
    [track, query, t],
  );

  useEffect(() => {
    if (!track) return;
    setQuery("");
    void search(`${track.artists} ${track.title}`);
    // only re-run when the modal opens for a different track
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track?.id]);

  const replay = async () => {
    if (!track) return;
    const state = usePlayerStore.getState();
    await audioCache.deleteAudio(track.id);
    forgetYoutubeStandIn(track.id);
    clearExactSongVersions();
    void playerEngine.playTrack(
      track,
      state.queue.length > 0 ? state.queue : undefined,
      state.playbackContext ?? undefined,
      state.playbackContextCover ?? undefined,
      state.currentIndex >= 0 ? state.currentIndex : undefined,
    );
  };

  const apply = async (candidate: Candidate) => {
    if (!track) return;
    setOverride({
      trackId: track.id,
      videoId: candidate.id,
      title: candidate.title || track.title,
      channel: candidate.artists,
      durationMs: candidate.durationMs,
    });
    await replay();
    close();
    toast(t("player.version_applied"), "checkmark", {
      description: candidate.title || track.title,
    });
  };

  const reset = async () => {
    if (!track) return;
    removeOverride(track.id);
    await replay();
    close();
    toast(t("player.version_reset"), "checkmark");
  };

  const currentId = override?.videoId ?? track?.id;

  return (
    <Dialog
      open={Boolean(track)}
      onOpenChange={(next) => !next && close()}
      maxWidth={520}
    >
      <div className="flex flex-col px-[20px] pb-[20px]">
        <DialogHeader
          className="mb-[16px]"
          title={t("player.change_version_title")}
          description={t("player.change_version_desc")}
        />

        <form
          className="mb-[12px] flex gap-[8px]"
          onSubmit={(event) => {
            event.preventDefault();
            void search(query);
          }}
        >
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={`${track?.artists ?? ""} ${track?.title ?? ""}`}
            className="min-w-0 flex-1 rounded-item bg-fill px-[12px] py-[8px] text-body text-text-primary outline-none"
          />
          <DialogButton type="submit" disabled={loading}>
            {t("common.search")}
          </DialogButton>
        </form>

        <div className="flex max-h-[360px] min-h-[120px] flex-col gap-[4px] overflow-y-auto">
          {loading ? (
            <p className="m-0 py-[24px] text-center text-body text-text-tertiary">
              {t("common.loading")}
            </p>
          ) : failed ? (
            <p className="m-0 py-[24px] text-center text-body text-text-tertiary">
              {t("player.version_search_failed")}
            </p>
          ) : results.length === 0 ? (
            <p className="m-0 py-[24px] text-center text-body text-text-tertiary">
              {t("player.version_none")}
            </p>
          ) : (
            results.map((candidate) => {
              const isCurrent = candidate.id === currentId;
              return (
                <div
                  key={candidate.id}
                  className="flex items-center gap-[12px] rounded-item px-[8px] py-[7px] hover:bg-fill"
                >
                  <span className="relative h-[40px] w-[40px] shrink-0 overflow-hidden rounded-control bg-border-alpha-14">
                    {candidate.coverUrl ? (
                      <CoverImage
                        src={candidate.coverUrl}
                        alt={candidate.title}
                        fill
                        sizes="40px"
                        className="object-cover"
                        draggable={false}
                        unoptimized
                      />
                    ) : null}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
                    <span className="truncate text-label text-text-primary">
                      {candidate.title}
                    </span>
                    <span className="truncate text-caption text-text-tertiary">
                      {candidate.artists || t("player.version_unknown_channel")}
                    </span>
                  </span>
                  <span className="shrink-0 text-caption tabular-nums text-text-tertiary">
                    {formatDuration(candidate.durationMs)}
                  </span>
                  {isCurrent ? (
                    <span className="shrink-0 rounded-control bg-fill px-[8px] py-[3px] text-caption text-text-secondary">
                      {t("player.version_current")}
                    </span>
                  ) : null}
                  <DialogButton
                    onClick={() => void apply(candidate)}
                    disabled={loading}
                  >
                    {t("player.version_use")}
                  </DialogButton>
                </div>
              );
            })
          )}
        </div>

        <DialogActions className="mt-[16px]">
          <DialogButton onClick={() => void search(query)} disabled={loading}>
            {t("player.version_search_again")}
          </DialogButton>
          {override ? (
            <DialogButton onClick={() => void reset()} disabled={loading}>
              {t("player.version_reset")}
            </DialogButton>
          ) : null}
          <DialogButton onClick={close}>{t("common.close")}</DialogButton>
        </DialogActions>
      </div>
    </Dialog>
  );
}
