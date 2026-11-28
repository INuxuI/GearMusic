import { useCallback } from "react";
import { useLocation } from "react-router-dom";
import { useIsTrackLiked, useToggleTrackLike } from "@/features/library/hooks";
import { ArtistAvatar, ArtistLink } from "@/features/artist";
import { isLocalTrackId } from "@/shared/media/local";
import { useTranslation } from "@/languages";
import { ScrollableText } from "@/shared/ui";
import { usePlayerStore } from "../store/playerStore";
import { useGlassBlur } from "../store/visualModeStore";
import { useLyricsVisibilityStore } from "../store/lyricsVisibilityStore";
import { useModalStore } from "@/features/library/store/modalStore";
import { cn } from "@/shared/lib";
import { LikeMorphIcon } from "./LikeMorphIcon";

interface FullscreenTrackInfoProps {
  onClose?: () => void;
}

export function FullscreenTrackInfo({ onClose }: FullscreenTrackInfoProps) {
  const { t } = useTranslation();
  const location = useLocation();
  const track = usePlayerStore((s) => s.currentTrack);
  const glassBlur = useGlassBlur();

  const isLocal = isLocalTrackId(track?.id);
  const isLiked = useIsTrackLiked(track?.id);
  const toggleLike = useToggleTrackLike();
  const lyricsVisible = useLyricsVisibilityStore((state) => state.visible);
  const toggleLyrics = useLyricsVisibilityStore((state) => state.toggle);
  const openListenTogether = useModalStore((state) => state.openListenTogether);

  const handleLikeToggle = useCallback(() => {
    if (!track) return;
    toggleLike(track);
  }, [track, toggleLike]);

  return (
    <div className="flex w-full items-center gap-[12px]">
      <div className="flex min-w-0 flex-1 flex-col gap-[4px]">
        <ScrollableText
          text={track?.title || ""}
          className="font-montserrat m-0 text-[20px] font-[600] leading-[1.2] tracking-[-0.01em] text-white"
        />
        <p className="font-montserrat m-0 flex min-w-0 items-center gap-[6px] text-label font-[500] text-white/70 leading-snug">
          {track?.explicit && (
            <span
              aria-label="Explicit"
              className="inline-flex h-[18px] w-[18px] shrink-0 -translate-y-px items-center justify-center rounded-[5px] bg-white/70 text-black/80"
            >
              <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
                <path
                  d="M2.2 1H7.8V2.4H3.8V4.3H7.2V5.7H3.8V7.6H7.8V9H2.2Z"
                  fill="currentColor"
                />
              </svg>
            </span>
          )}
          {!isLocal && (
            <ArtistAvatar
              artistId={track?.artistId}
              artistList={track?.artistList}
              size={18}
              className="-translate-y-px"
            />
          )}
          <ArtistLink
            name={track?.artists || ""}
            artistId={track?.artistId}
            artistList={track?.artistList}
            plain={isLocal}
            onNavigate={() => {
              if (location.pathname !== "/player") onClose?.();
            }}
            className="truncate text-white/70"
          />
        </p>
      </div>

      {!isLocal && (
        <button
          type="button"
          aria-label={isLiked ? t("common.unlike") : t("common.like")}
          onClick={handleLikeToggle}
          className={cn(
            "relative inline-flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-[11px] border-none bg-white/[0.06] cursor-pointer text-white transition-colors duration-200 ease-out hover:bg-white/[0.12] active:scale-[0.92]",
            glassBlur && "backdrop-blur-xl backdrop-brightness-[1.15]",
          )}
        >
          <LikeMorphIcon liked={Boolean(isLiked)} size={20} />
        </button>
      )}

      <button
        type="button"
        aria-label={lyricsVisible ? "Hide lyrics" : "Show lyrics"}
        aria-pressed={lyricsVisible}
        title={lyricsVisible ? "Hide lyrics" : "Show lyrics"}
        onClick={toggleLyrics}
        className={cn(
          "relative inline-flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-[11px] border-none cursor-pointer transition-colors duration-200 ease-out active:scale-[0.92]",
          lyricsVisible
            ? "bg-white/20 text-white"
            : "bg-white/[0.06] text-white/60 hover:bg-white/[0.12] hover:text-white",
          glassBlur && "backdrop-blur-xl backdrop-brightness-[1.15]",
        )}
      >
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          <path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.2a8.4 8.4 0 0 1-.9-3.8 8.4 8.4 0 0 1 8.4-8.4h.6a8.4 8.4 0 0 1 8 8v.4z" />
          <circle
            cx="8.5"
            cy="11.5"
            r="0.9"
            fill="currentColor"
            stroke="none"
          />
          <circle cx="12" cy="11.5" r="0.9" fill="currentColor" stroke="none" />
          <circle
            cx="15.5"
            cy="11.5"
            r="0.9"
            fill="currentColor"
            stroke="none"
          />
        </svg>
      </button>

      <button
        type="button"
        aria-label="Écouter entre potes"
        title="Écouter entre potes"
        onClick={openListenTogether}
        className="relative inline-flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-[11px] border-none bg-white/[0.06] cursor-pointer text-white/60 transition-colors duration-200 ease-out hover:bg-white/[0.12] hover:text-white active:scale-[0.92]"
      >
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          <circle cx="9" cy="8" r="3.2" />
          <path d="M3 20a6 6 0 0 1 12 0" />
          <circle cx="17" cy="9" r="2.4" />
          <path d="M16 15.2a5 5 0 0 1 5 4.8" />
        </svg>
      </button>
    </div>
  );
}
