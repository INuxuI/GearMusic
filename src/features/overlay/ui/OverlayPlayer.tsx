import { useEffect, useState, useRef, useCallback } from "react";
import { motion } from "framer-motion";
import { SkipNext, SkipPrevious } from "@solar-icons/react";
import {
  PlayerMorphIcon,
  ICON_PLAY,
  ICON_PAUSE,
} from "@/features/player/ui/morphPlayerIcons";
import { HeartFill, HeartLine } from "@mingcute/react";
import { LuLock } from "react-icons/lu";
import { useOverlaySettingsStore } from "@/features/overlay/store/overlaySettingsStore";
import CoverImage from "@/features/covers/ui/CoverImage";
import { ScrollableText } from "@/shared/ui/ScrollableText";
import { useDisableButtonFocus } from "@/features/navigation/hooks/useDisableButtonFocus";
import type {
  OverlayAction,
  OverlayStatePayload,
  OverlayTheme,
} from "../contracts";
import { useShortcutsStore, matchesShortcut } from "@/features/shortcuts";
import { isLocalTrackId } from "@/shared/media/local/localTrackIds";
import { useCoverFluidColors } from "@/features/home/hooks/useCoverFluidColors";

function withAlpha(rgb: string, alpha: number): string {
  return rgb.replace("rgb(", "rgba(").replace(")", `, ${alpha})`);
}

function sampledPositionMs({
  status,
  positionMs,
  positionAt,
  playbackRate,
}: Pick<
  OverlayStatePayload,
  "status" | "positionMs" | "positionAt" | "playbackRate"
>): number {
  if (status !== "playing" || typeof positionAt !== "number") {
    return positionMs;
  }
  const rate = playbackRate && playbackRate > 0 ? playbackRate : 1;
  return positionMs + Math.max(0, Date.now() - positionAt) * rate;
}

const OVERLAY_CARD_TRANSITION = {
  duration: 0.08,
  ease: [0.16, 1, 0.3, 1],
} as const;

// The overlay only shows a small progress bar. Cap its React updates at 60 Hz
// so 144/240 Hz displays do not trigger a full overlay render every frame.
const OVERLAY_FRAME_MS = 1000 / 60;

export function OverlayPlayer() {
  useDisableButtonFocus();

  const [state, setState] = useState<OverlayStatePayload>({
    status: "idle",
    track: null,
    positionMs: 0,
    durationMs: 0,
    volume: 1,
    isLiked: false,
  });

  const [isInfoHovered, setIsInfoHovered] = useState(false);
  const [isVisible, setIsVisible] = useState(true);
  const [isShown, setIsShown] = useState(
    () => !window.linerElectron?.onOverlayVisibility,
  );
  const [isLocked, setIsLocked] = useState(false);
  const [isCardHovered, setIsCardHovered] = useState(false);
  // The overlay window keeps backgroundThrottling off, so stop its progress
  // animation entirely while the window itself is hidden.
  const [docVisible, setDocVisible] = useState(() => !document.hidden);
  const [theme, setTheme] = useState<OverlayTheme>(
    () => useOverlaySettingsStore.getState().theme,
  );

  useEffect(() => {
    window.linerElectron?.getOverlayTheme?.().then((value) => {
      if (
        value === "classic" ||
        value === "cover" ||
        value === "glass" ||
        value === "minimal" ||
        value === "neon"
      ) {
        setTheme(value);
      }
    });
    if (!window.linerElectron?.onOverlayThemeChanged) return;
    return window.linerElectron.onOverlayThemeChanged((value) => {
      if (
        value === "classic" ||
        value === "cover" ||
        value === "glass" ||
        value === "minimal" ||
        value === "neon"
      ) {
        setTheme(value);
      }
    });
  }, []);
  const [viewport, setViewport] = useState(() => ({
    w: window.innerWidth,
    h: window.innerHeight,
  }));

  useEffect(() => {
    const onResize = () =>
      setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const overlayScale = Math.max(1, viewport.h / 56);
  const logicalWidth = Math.max(160, (viewport.w - 8) / overlayScale);
  const logicalHeight = Math.max(44, (viewport.h - 8) / overlayScale);

  const anchorPosRef = useRef(state.positionMs);
  const anchorTimeRef = useRef(performance.now());
  const [interpolatedPosMs, setInterpolatedPosMs] = useState(state.positionMs);
  const lastTrackIdRef = useRef<string | null>(null);

  const pullLatestState = useCallback(() => {
    window.linerElectron?.getOverlayInitialState?.().then((initial) => {
      if (initial) {
        const pos = sampledPositionMs(initial);
        anchorPosRef.current = pos;
        anchorTimeRef.current = performance.now();
        setInterpolatedPosMs(pos);
        setState(initial);
      }
    });
  }, []);

  useEffect(() => {
    pullLatestState();

    if (window.linerElectron?.onOverlayState) {
      const cleanupState = window.linerElectron.onOverlayState((newState) => {
        setState(newState);
      });
      return cleanupState;
    }
  }, [pullLatestState]);

  useEffect(() => {
    const signal = setTimeout(() => window.linerElectron?.overlayReady?.(), 0);
    return () => clearTimeout(signal);
  }, []);

  useEffect(() => {
    if (!window.linerElectron?.onOverlayVisibility) return;
    const cleanupVisibility = window.linerElectron.onOverlayVisibility(
      (visible) => {
        setIsVisible(visible);
        setIsShown(visible);
        if (visible) pullLatestState();
      },
    );
    return cleanupVisibility;
  }, [pullLatestState]);

  useEffect(() => {
    if (!window.linerElectron?.onOverlayLockState) return;
    window.linerElectron.getOverlayLocked?.().then(setIsLocked);
    return window.linerElectron.onOverlayLockState(setIsLocked);
  }, []);

  const startCornerResize = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.stopPropagation();
      const startX = event.clientX;
      const startY = event.clientY;
      const startWidth = window.innerWidth;
      const startHeight = window.innerHeight;
      const onMove = (moveEvent: PointerEvent) => {
        window.linerElectron?.resizeOverlay?.(
          startWidth + moveEvent.clientX - startX,
          startHeight + moveEvent.clientY - startY,
        );
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    },
    [],
  );

  const sendAction = useCallback((action: OverlayAction) => {
    window.linerElectron?.sendOverlayAction?.(action);
  }, []);

  const coverColors = useCoverFluidColors(
    state.track?.coverUrl || state.track?.cover || undefined,
  );

  const isCoverTheme = theme === "cover";
  const isNeonTheme = theme === "neon";
  const isGlassTheme = theme === "glass";
  const isMinimalTheme = theme === "minimal";
  const cardBackground = isCoverTheme
    ? `linear-gradient(100deg, ${coverColors.color1} 0%, rgba(13, 13, 16, 0.93) 62%, rgba(13, 13, 16, 0.97) 100%)`
    : isNeonTheme
      ? `linear-gradient(100deg, ${withAlpha(coverColors.color2, 0.2)} 0%, rgba(10, 10, 14, 0.96) 70%)`
      : isGlassTheme
        ? "linear-gradient(135deg, rgba(255, 255, 255, 0.24) 0%, rgba(255, 255, 255, 0.07) 45%, rgba(45, 50, 66, 0.32) 100%)"
        : isMinimalTheme
          ? "rgba(13, 13, 16, 0.86)"
          : "rgb(13, 13, 16)";
  const cardBorder = isNeonTheme
    ? coverColors.color2
    : isGlassTheme
      ? "rgba(255, 255, 255, 0.3)"
      : isCoverTheme
        ? withAlpha(coverColors.color2, 0.18)
        : "rgba(255, 255, 255, 0.08)";
  const cardGlow = isNeonTheme
    ? `, 0 0 18px ${withAlpha(coverColors.color2, 0.35)}`
    : isGlassTheme
      ? ", inset 0 1px 0 rgba(255, 255, 255, 0.35), 0 8px 30px rgba(0, 0, 0, 0.35)"
      : "";
  const cardRadius = isGlassTheme ? "16px" : "10px";
  const progressColor =
    isCoverTheme || isNeonTheme
      ? withAlpha(coverColors.color2, isNeonTheme ? 0.5 : 0.3)
      : isGlassTheme
        ? "rgba(255, 255, 255, 0.35)"
        : "rgba(255, 255, 255, 0.14)";
  const titleColor =
    isCoverTheme || isNeonTheme ? coverColors.logoColor : "white";

  const isPlaying = state.status === "playing";
  const rate =
    state.playbackRate && state.playbackRate > 0 ? state.playbackRate : 1;
  const durationMs = Math.max(
    1,
    state.durationMs || state.track?.durationMs || 1,
  );

  const interpolatedPosRef = useRef(interpolatedPosMs);
  useEffect(() => {
    interpolatedPosRef.current = interpolatedPosMs;
  }, [interpolatedPosMs]);

  const {
    status: stateStatus,
    positionMs: statePositionMs,
    positionAt: statePositionAt,
    playbackRate: statePlaybackRate,
  } = state;
  const stateTrackId = state.track?.id;

  useEffect(() => {
    const syncedPos = sampledPositionMs({
      status: stateStatus,
      positionMs: statePositionMs,
      positionAt: statePositionAt,
      playbackRate: statePlaybackRate,
    });
    if (stateTrackId !== lastTrackIdRef.current) {
      lastTrackIdRef.current = stateTrackId ?? null;
      setInterpolatedPosMs(syncedPos);
      anchorPosRef.current = syncedPos;
      anchorTimeRef.current = performance.now();
      return;
    }

    if (stateStatus === "paused") {
      const pos = syncedPos > 0 ? syncedPos : interpolatedPosRef.current;
      setInterpolatedPosMs(pos);
      anchorPosRef.current = pos;
      anchorTimeRef.current = performance.now();
      return;
    }

    if (syncedPos > 0 || interpolatedPosRef.current === 0) {
      setInterpolatedPosMs(syncedPos);
      anchorPosRef.current = syncedPos;
      anchorTimeRef.current = performance.now();
    }
  }, [
    statePositionMs,
    statePositionAt,
    stateStatus,
    statePlaybackRate,
    stateTrackId,
  ]);

  useEffect(() => {
    const onVisibility = () => setDocVisible(!document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  useEffect(() => {
    if (!isPlaying || !isShown || !docVisible) return;
    let animId: number;
    let lastPaintAt = 0;

    const step = (now: number) => {
      animId = requestAnimationFrame(step);
      if (now - lastPaintAt < OVERLAY_FRAME_MS - 0.5) return;
      lastPaintAt = now;
      const elapsed = now - anchorTimeRef.current;
      const current = Math.min(
        durationMs,
        anchorPosRef.current + elapsed * rate,
      );
      setInterpolatedPosMs(current);
    };
    animId = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(animId);
      const elapsed = performance.now() - anchorTimeRef.current;
      anchorPosRef.current = Math.min(
        durationMs,
        anchorPosRef.current + elapsed * rate,
      );
      anchorTimeRef.current = performance.now();
    };
  }, [isPlaying, isShown, docVisible, durationMs, rate]);

  const currentPosMs = interpolatedPosMs;
  const progressRatio = Math.min(1, Math.max(0, currentPosMs / durationMs));

  // Keyboard Shortcuts (Miniplayer mode)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;

      const { miniplayer, volumeHoldRepeats } = useShortcutsStore.getState();

      // Sound up / down shortcuts
      if (matchesShortcut(e, miniplayer.volumeUp)) {
        e.preventDefault();
        if (e.repeat && !volumeHoldRepeats) return;
        sendAction({ type: "volumeUp" });
        return;
      }

      if (matchesShortcut(e, miniplayer.volumeDown)) {
        e.preventDefault();
        if (e.repeat && !volumeHoldRepeats) return;
        sendAction({ type: "volumeDown" });
        return;
      }

      // Switch to main app
      if (matchesShortcut(e, miniplayer.focusMainWindow)) {
        e.preventDefault();
        sendAction({ type: "focusMainWindow" });
        return;
      }

      // Playback toggle
      if (matchesShortcut(e, miniplayer.playPause)) {
        e.preventDefault();
        sendAction({ type: "togglePlay" });
        return;
      }

      // Seek left / right
      if (matchesShortcut(e, miniplayer.seekBackward)) {
        e.preventDefault();
        sendAction({
          type: "seek",
          payload: { positionMs: Math.max(0, currentPosMs - 5000) },
        });
        return;
      }

      if (matchesShortcut(e, miniplayer.seekForward)) {
        e.preventDefault();
        sendAction({
          type: "seek",
          payload: { positionMs: Math.min(durationMs, currentPosMs + 5000) },
        });
        return;
      }

      // Like
      if (matchesShortcut(e, miniplayer.likeTrack)) {
        e.preventDefault();
        if (!isLocalTrackId(stateTrackId)) sendAction({ type: "like" });
        return;
      }

      // Previous
      if (matchesShortcut(e, miniplayer.prevTrack)) {
        e.preventDefault();
        sendAction({ type: "prev" });
        return;
      }

      // Next
      if (matchesShortcut(e, miniplayer.nextTrack)) {
        e.preventDefault();
        sendAction({ type: "next" });
        return;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [currentPosMs, durationMs, sendAction, state.volume, stateTrackId]);

  return (
    <div
      className="flex h-screen w-screen select-none flex-col justify-start bg-transparent antialiased overflow-hidden font-sans p-1 m-0 border-0"
      style={{ WebkitAppRegion: "drag" } as React.CSSProperties}
    >
      {isLocked ? (
        <div
          className="pointer-events-none absolute left-[3px] top-[3px] z-20 flex h-[14px] w-[14px] items-center justify-center rounded-full bg-black/45 text-white/60"
          title="Overlay verrouillé — appuie sur ta touche de verrouillage pour déverrouiller"
        >
          <LuLock size={10} />
        </div>
      ) : null}

      {/* ── Main Overlay Card ── */}
      <motion.div
        initial={false}
        animate={{
          opacity: isVisible ? 1 : 0,
          scale: isVisible ? 1 : 0.92,
        }}
        transition={OVERLAY_CARD_TRANSITION}
        className="h-full w-full shrink-0"
        style={{
          willChange: "transform, opacity",
          transformOrigin: "center center",
        }}
      >
        <div
          className="relative flex flex-col overflow-hidden"
          style={{
            width: `${logicalWidth}px`,
            height: `${logicalHeight}px`,
            borderRadius: cardRadius,
            transform: `scale(${overlayScale})`,
            transformOrigin: "top left",
            background: cardBackground,
            backdropFilter: isGlassTheme
              ? "blur(28px) saturate(180%) brightness(1.08)"
              : undefined,
            boxShadow: `inset 0 0 0 1px ${cardBorder}${cardGlow}`,
          }}
          onMouseEnter={() => setIsCardHovered(true)}
          onMouseLeave={() => setIsCardHovered(false)}
        >
          {/* Background Progress Fill - Straight rectangular without rounding */}
          <div
            className="pointer-events-none absolute inset-y-0 left-0 z-[1] rounded-none"
            style={{
              backgroundColor: progressColor,
              width: `${progressRatio * 100}%`,
              transition: "width 200ms cubic-bezier(0.22, 1, 0.36, 1)",
            }}
          />

          {/* Content Row */}
          <div className="relative z-[2] flex h-full w-full items-center justify-between px-2.5">
            {/* Left: Artwork + Track Info (Fully draggable to drag window) */}
            <div
              className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden cursor-default pr-2"
              onMouseEnter={() => setIsInfoHovered(true)}
              onMouseLeave={() => setIsInfoHovered(false)}
            >
              <div className="relative h-[32px] w-[32px] shrink-0 overflow-hidden rounded-item bg-[#16161a]">
                {state.track?.coverUrl || state.track?.cover ? (
                  <CoverImage
                    key={state.track.coverUrl || state.track.cover}
                    src={state.track.coverUrl || state.track.cover || ""}
                    alt={state.track?.title || "Artwork"}
                    fill
                    sizes="32px"
                    priority
                    unoptimized
                    draggable={false}
                    className="rounded-item object-cover pointer-events-none select-none"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-[11px] text-white/30 select-none">
                    ♪
                  </div>
                )}
              </div>

              <div className="flex min-w-0 flex-1 flex-col justify-center overflow-hidden">
                <ScrollableText
                  text={state.track?.title || "No track playing"}
                  isParentHovered={isInfoHovered}
                  className="text-body font-normal leading-[16px] tracking-tight"
                  style={{ color: titleColor }}
                />
                <ScrollableText
                  text={state.track?.artist || ""}
                  isParentHovered={isInfoHovered}
                  className="mt-[1px] text-[11px] font-light leading-[14px] text-white/50"
                />
              </div>
            </div>

            {/* Right: Like Button + Playback Controls (Previous, Play/Pause, Next) */}
            <div
              className="flex items-center gap-0.5 shrink-0 pl-1"
              style={
                {
                  WebkitAppRegion: "no-drag",
                  opacity: isMinimalTheme && !isCardHovered ? 0 : 1,
                  transition: "opacity 140ms ease-out",
                } as React.CSSProperties
              }
              onMouseDown={(e) => e.stopPropagation()}
            >
              {!isLocalTrackId(state.track?.id) && (
                <button
                  type="button"
                  tabIndex={-1}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    sendAction({ type: "like" });
                  }}
                  className={`flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-lg border-0 bg-transparent transition-colors outline-none cursor-pointer active:scale-90 ${
                    state.isLiked
                      ? "text-[#ff3b5c]"
                      : "text-white/40 hover:text-white"
                  }`}
                  aria-label={state.isLiked ? "Unlike" : "Like"}
                >
                  {state.isLiked ? (
                    <HeartFill size={16} />
                  ) : (
                    <HeartLine size={16} />
                  )}
                </button>
              )}

              <button
                type="button"
                tabIndex={-1}
                onMouseDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  sendAction({ type: "prev" });
                }}
                className="flex h-[26px] w-[26px] items-center justify-center rounded-lg border-0 bg-transparent text-white/60 hover:text-white active:scale-90 transition-all outline-none cursor-pointer"
                aria-label="Previous"
              >
                <SkipPrevious size={16} weight="Bold" />
              </button>

              <button
                type="button"
                tabIndex={-1}
                onMouseDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  sendAction({ type: "togglePlay" });
                }}
                className="inline-flex h-[28px] w-[28px] items-center justify-center rounded-full bg-white text-black shadow transition-all duration-150 ease-out hover:scale-105 active:scale-95 border-none cursor-pointer"
                aria-label={isPlaying ? "Pause" : "Play"}
              >
                <span
                  className={`flex items-center justify-center transition-transform ${
                    isPlaying ? "" : "translate-x-[0.5px]"
                  }`}
                >
                  <PlayerMorphIcon
                    icon={isPlaying ? ICON_PAUSE : ICON_PLAY}
                    size={14}
                  />
                </span>
              </button>

              <button
                type="button"
                tabIndex={-1}
                onMouseDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  sendAction({ type: "next" });
                }}
                className="flex h-[26px] w-[26px] items-center justify-center rounded-lg border-0 bg-transparent text-white/60 hover:text-white active:scale-90 transition-all outline-none cursor-pointer"
                aria-label="Next"
              >
                <SkipNext size={16} weight="Bold" />
              </button>
            </div>
          </div>

          {/* Corner grip: drag to resize like a normal window */}
          <div
            className="absolute bottom-0 right-0 z-30 flex h-[16px] w-[16px] cursor-nwse-resize touch-none items-end justify-end"
            style={{ WebkitAppRegion: "no-drag" } as React.CSSProperties}
            onPointerDown={startCornerResize}
            title="Glisse le coin pour redimensionner"
          >
            <svg
              width="12"
              height="12"
              viewBox="0 0 12 12"
              className="mb-[2px] mr-[2px] opacity-50"
              aria-hidden="true"
            >
              <path d="M11 3L3 11M11 7L7 11" stroke="white" strokeWidth="1.2" />
            </svg>
          </div>
        </div>
      </motion.div>
    </div>
  );
}

export default OverlayPlayer;
