import { useEffect, useState, useRef, useCallback } from "react";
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
import { useShortcutsStore } from "@/features/shortcuts/store/shortcutsStore";
import { matchesShortcut } from "@/features/shortcuts/utils/shortcutMatching";
import { isLocalTrackId } from "@/shared/media/local/localTrackIds";
import { useCoverFluidColors } from "@/features/home/hooks/useCoverFluidColors";

function withAlpha(rgb: string, alpha: number): string {
  return rgb.replace("rgb(", "rgba(").replace(")", `, ${alpha})`);
}

function clamp(min: number, value: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function formatOverlayTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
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

const OVERLAY_CARD_TRANSITION =
  "opacity 80ms cubic-bezier(0.16, 1, 0.3, 1), transform 80ms cubic-bezier(0.16, 1, 0.3, 1)";

// The overlay progress fill is a thin bar; 30 Hz halves the React renders and
// GPU compositing it causes while remaining visually smooth at this size.
const OVERLAY_FRAME_MS = 1000 / 30;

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

  const [isVisible, setIsVisible] = useState(true);
  const [isShown, setIsShown] = useState(
    () => !window.gearmusicElectron?.onOverlayVisibility,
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
    window.gearmusicElectron?.getOverlayTheme?.().then((value) => {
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
    if (!window.gearmusicElectron?.onOverlayThemeChanged) return;
    return window.gearmusicElectron.onOverlayThemeChanged((value) => {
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

  const anchorPosRef = useRef(state.positionMs);
  const anchorTimeRef = useRef(performance.now());
  const [interpolatedPosMs, setInterpolatedPosMs] = useState(state.positionMs);
  const lastTrackIdRef = useRef<string | null>(null);

  const pullLatestState = useCallback(() => {
    window.gearmusicElectron?.getOverlayInitialState?.().then((initial) => {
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

    if (window.gearmusicElectron?.onOverlayState) {
      const cleanupState = window.gearmusicElectron.onOverlayState(
        (newState) => {
          setState(newState);
        },
      );
      return cleanupState;
    }
  }, [pullLatestState]);

  useEffect(() => {
    // Report readiness only after the browser has painted two frames.
    // `setTimeout(0)` can fire before WebView2 has a transparent frame to
    // present, which lets the native reveal race the first paint and flash
    // the window's startup surface. Two animation frames guarantee the card
    // is composed before the window becomes visible.
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        window.gearmusicElectron?.overlayReady?.();
      });
    });
    return () => {
      cancelAnimationFrame(first);
      if (second) cancelAnimationFrame(second);
    };
  }, []);

  useEffect(() => {
    if (!window.gearmusicElectron?.onOverlayVisibility) return;
    const cleanupVisibility = window.gearmusicElectron.onOverlayVisibility(
      (visible) => {
        setIsVisible(visible);
        setIsShown(visible);
        if (visible) pullLatestState();
      },
    );
    return cleanupVisibility;
  }, [pullLatestState]);

  useEffect(() => {
    if (!window.gearmusicElectron?.onOverlayLockState) return;
    window.gearmusicElectron.getOverlayLocked?.().then(setIsLocked);
    return window.gearmusicElectron.onOverlayLockState(setIsLocked);
  }, []);

  const sendAction = useCallback((action: OverlayAction) => {
    window.gearmusicElectron?.sendOverlayAction?.(action);
  }, []);

  const isCoverTheme = theme === "cover";
  const isNeonTheme = theme === "neon";
  const isGlassTheme = theme === "glass";
  const isMinimalTheme = theme === "minimal";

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

  // ── Responsive geometry ──────────────────────────────────────────────
  // The overlay reflows instead of scaling its compact bar: the artwork grows
  // with the window, and tall/narrow sizes switch to a stacked Apple-style
  // card while wide sizes keep the artwork on the left of the text.
  const frameW = Math.max(0, viewport.w);
  const frameH = Math.max(0, viewport.h);
  const isBar = frameH < 96;
  const aspectRatio = frameH > 0 ? frameW / frameH : 1;
  const isStacked = !isBar && aspectRatio < 1.25;
  const cardPadding = isBar
    ? clamp(5, frameH * 0.14, 10)
    : clamp(8, frameH * 0.055, 20);
  const contentGap = isBar
    ? clamp(4, frameH * 0.12, 8)
    : clamp(8, frameH * 0.06, 16);
  const contentW = Math.max(1, frameW - cardPadding * 2);
  const contentH = Math.max(1, frameH - cardPadding * 2);
  // Keep the corners soft but close to the compact player bar from the
  // reference: a large 22px+ radius makes the overlay look pill-shaped.
  const cardRadius = isBar ? 12 : Math.round(clamp(14, contentH * 0.06, 20));

  const coverSize = isStacked
    ? clamp(42, Math.min(contentW * 0.82, contentH - 116), 300)
    : isBar
      ? clamp(24, contentH, 96)
      : clamp(40, Math.min(contentH, contentW * 0.45), 300);
  const coverRadius = Math.round(clamp(7, coverSize * 0.16, 20));
  const rightColumnW = Math.max(0, contentW - coverSize - contentGap);
  // The compact bar has two gaps: cover→info and info→controls. Reserve both,
  // plus a minimum readable info width, so the next button never spills past
  // the card on narrow windows.
  const controlsAvail = isBar
    ? Math.max(
        0,
        contentW - coverSize - contentGap * 2 - clamp(56, contentW * 0.3, 160),
      )
    : isStacked
      ? contentW
      : rightColumnW;
  const showTimes =
    !isBar && !isStacked && rightColumnW >= 250 && contentH >= 96;
  const controlSize = Math.round(
    clamp(
      18,
      Math.min(contentH * 0.75, (controlsAvail - (showTimes ? 68 : 0)) / 4.6),
      38,
    ),
  );
  const playSize = controlSize + 2;
  const controlGap = Math.round(clamp(1, controlSize * 0.08, 4));
  const iconSize = Math.round(clamp(12, controlSize * 0.56, 19));
  const titleSize = isBar
    ? Math.round(clamp(11, contentH * 0.4, 15))
    : Math.round(clamp(15, contentH * 0.12, isStacked ? 24 : 22));
  const artistSize = Math.round(clamp(9, titleSize * 0.72, 15));
  const albumSize = Math.round(clamp(9, titleSize * 0.62, 13));
  const timeSize = Math.round(clamp(9, titleSize * 0.52, 11));
  const showAlbum =
    Boolean(state.track?.album) && contentH >= (isBar ? 66 : 108);
  const progressHeight = isBar ? 2 : 3;
  const stackGap = clamp(6, contentH * 0.045, 14);
  const infoGap = isBar ? 1 : clamp(2, contentH * 0.015, 5);

  const title = state.track?.title || "No track playing";
  const artist = state.track?.artist || "";
  const album = state.track?.album || "";

  // Every theme now tints its compact-bar progress with the artwork colour,
  // like the main player does, so keep the palette for all of them. Palette
  // work is deferred while the overlay window sleeps and samples a reduced
  // CDN variant instead of decoding the full-resolution cover.
  const coverColors = useCoverFluidColors(
    state.track?.coverUrl || state.track?.cover || undefined,
    { enabled: isShown && docVisible, sourcePx: coverSize },
  );
  const cardBackground = isCoverTheme
    ? `linear-gradient(112deg, ${coverColors.color1} 0%, rgba(20, 20, 23, 0.9) 56%, rgba(13, 13, 16, 0.96) 100%)`
    : isNeonTheme
      ? `linear-gradient(100deg, ${withAlpha(coverColors.color2, 0.2)} 0%, rgba(10, 10, 14, 0.96) 70%)`
      : isGlassTheme
        ? "linear-gradient(135deg, rgba(255, 255, 255, 0.2) 0%, rgba(28, 30, 38, 0.58) 42%, rgba(14, 15, 20, 0.76) 100%)"
        : isMinimalTheme
          ? "rgba(20, 20, 22, 0.9)"
          : "rgba(18, 18, 20, 0.96)";
  const cardBorder = isNeonTheme
    ? coverColors.color2
    : isGlassTheme
      ? "rgba(255, 255, 255, 0.3)"
      : isCoverTheme
        ? withAlpha(coverColors.color2, 0.18)
        : "rgba(255, 255, 255, 0.08)";
  const cardGlow = isNeonTheme
    ? `, inset 0 0 18px ${withAlpha(coverColors.color2, 0.32)}`
    : isGlassTheme
      ? ", inset 0 0 24px rgba(255, 255, 255, 0.12)"
      : "";
  const progressColor =
    isCoverTheme || isNeonTheme
      ? withAlpha(coverColors.color2, isNeonTheme ? 0.7 : 0.85)
      : isGlassTheme
        ? "rgba(255, 255, 255, 0.62)"
        : "rgba(255, 255, 255, 0.55)";
  const progressTrack = isGlassTheme
    ? "rgba(255, 255, 255, 0.16)"
    : "rgba(255, 255, 255, 0.1)";
  // The compact bar fills the whole card with the artwork colour, matching
  // the in-app mini player. The expanded card keeps the thinner bottom line.
  const barProgressFill = withAlpha(
    coverColors.color2,
    isNeonTheme ? 0.24 : isCoverTheme ? 0.22 : 0.18,
  );
  const titleColor =
    isCoverTheme || isNeonTheme ? coverColors.logoColor : "white";

  const cover = (
    <div
      className="relative z-[2] shrink-0 overflow-hidden"
      data-overlay-cover="true"
      style={{
        width: coverSize,
        height: coverSize,
        borderRadius: coverRadius,
        backgroundColor: "rgba(255, 255, 255, 0.06)",
        boxShadow:
          "inset 0 0 0 1px rgba(255, 255, 255, 0.08), 0 4px 14px rgba(0, 0, 0, 0.28)",
      }}
    >
      {state.track?.coverUrl || state.track?.cover ? (
        <CoverImage
          key={state.track.coverUrl || state.track.cover}
          src={state.track.coverUrl || state.track.cover || ""}
          alt={state.track?.title || "Artwork"}
          fill
          sizes={`${Math.ceil(coverSize)}px`}
          priority
          unoptimized
          draggable={false}
          className="object-cover pointer-events-none select-none"
        />
      ) : (
        <div
          className="flex h-full w-full items-center justify-center text-white/30 select-none"
          style={{ fontSize: Math.round(coverSize * 0.32) }}
        >
          ♪
        </div>
      )}
    </div>
  );

  const info = (
    <div
      className={`flex min-w-0 flex-col justify-center ${
        isBar ? "flex-1" : "w-full"
      } ${isStacked ? "items-center" : ""}`}
    >
      <ScrollableText
        text={title}
        isParentHovered={isCardHovered}
        className="w-full font-medium tracking-tight"
        style={{
          color: titleColor,
          fontSize: `${titleSize}px`,
          lineHeight: `${Math.round(titleSize * 1.24)}px`,
          textAlign: isStacked ? "center" : "left",
          textShadow: "0 1px 3px rgba(0, 0, 0, 0.5)",
        }}
      />
      <ScrollableText
        text={artist}
        isParentHovered={isCardHovered}
        className="w-full font-light"
        style={{
          color: "rgba(255, 255, 255, 0.55)",
          fontSize: `${artistSize}px`,
          lineHeight: `${Math.round(artistSize * 1.3)}px`,
          marginTop: `${infoGap}px`,
          textAlign: isStacked ? "center" : "left",
          textShadow: "0 1px 2px rgba(0, 0, 0, 0.45)",
        }}
      />
      {showAlbum && album ? (
        <ScrollableText
          text={album}
          isParentHovered={isCardHovered}
          className="w-full font-light"
          style={{
            color: "rgba(255, 255, 255, 0.38)",
            fontSize: `${albumSize}px`,
            lineHeight: `${Math.round(albumSize * 1.3)}px`,
            marginTop: "1px",
            textAlign: isStacked ? "center" : "left",
          }}
        />
      ) : null}
    </div>
  );

  const controls = (
    <div
      className="flex shrink-0 items-center justify-center"
      style={
        {
          gap: controlGap,
          WebkitAppRegion: "no-drag",
          opacity: isMinimalTheme && !isCardHovered ? 0 : 1,
          transition: "opacity 160ms ease-out",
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
          className={`flex shrink-0 items-center justify-center border-0 bg-transparent transition-[background-color,color,transform] duration-200 ease-out outline-none cursor-pointer active:scale-[0.95] hover:bg-white/10 ${
            state.isLiked ? "text-[#ff3b5c]" : "text-white/40 hover:text-white"
          }`}
          style={{
            width: controlSize,
            height: controlSize,
            borderRadius: Math.round(controlSize * 0.34),
          }}
          aria-label={state.isLiked ? "Unlike" : "Like"}
        >
          {state.isLiked ? (
            <HeartFill size={iconSize} />
          ) : (
            <HeartLine size={iconSize} />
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
        className="flex items-center justify-center border-0 bg-transparent text-white/60 hover:text-white hover:bg-white/10 active:scale-[0.95] transition-[background-color,color,transform] duration-200 ease-out outline-none cursor-pointer"
        style={{
          width: controlSize,
          height: controlSize,
          borderRadius: Math.round(controlSize * 0.34),
        }}
        aria-label="Previous"
      >
        <SkipPrevious size={iconSize} weight="Bold" />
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
        className="inline-flex items-center justify-center rounded-full bg-white text-black shadow-[0_2px_8px_rgba(0,0,0,0.28)] transition-[transform,box-shadow] duration-200 ease-out hover:scale-[1.04] active:scale-[0.97] border-none cursor-pointer"
        style={{ width: playSize, height: playSize }}
        aria-label={isPlaying ? "Pause" : "Play"}
      >
        <span
          className={`flex items-center justify-center transition-transform ${
            isPlaying ? "" : "translate-x-[0.5px]"
          }`}
        >
          <PlayerMorphIcon
            icon={isPlaying ? ICON_PAUSE : ICON_PLAY}
            size={Math.round(iconSize * 0.95)}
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
        className="flex items-center justify-center border-0 bg-transparent text-white/60 hover:text-white hover:bg-white/10 active:scale-[0.95] transition-[background-color,color,transform] duration-200 ease-out outline-none cursor-pointer"
        style={{
          width: controlSize,
          height: controlSize,
          borderRadius: Math.round(controlSize * 0.34),
        }}
        aria-label="Next"
      >
        <SkipNext size={iconSize} weight="Bold" />
      </button>
    </div>
  );

  return (
    <div
      className="relative flex h-screen w-screen select-none flex-col justify-start overflow-hidden bg-transparent m-0 border-0 font-sans antialiased"
      style={{ WebkitAppRegion: "drag" } as React.CSSProperties}
    >
      {isLocked ? (
        <div
          className="pointer-events-none absolute left-[7px] top-[7px] z-20 flex h-[16px] w-[16px] items-center justify-center rounded-full bg-black/45 text-white/60"
          title="Overlay verrouillé — appuie sur ta touche de verrouillage pour déverrouiller"
        >
          <LuLock size={10} />
        </div>
      ) : null}

      {/* ── Main Overlay Card ── */}
      <div
        className="relative h-full w-full shrink-0"
        style={{
          willChange: "transform, opacity",
          transformOrigin: "center center",
          opacity: isVisible ? 1 : 0,
          transform: isVisible ? "scale(1)" : "scale(0.92)",
          transition: OVERLAY_CARD_TRANSITION,
        }}
      >
        <div
          className={`group relative flex h-full w-full overflow-hidden ${
            isStacked
              ? "flex-col items-center justify-center"
              : "flex-row items-center"
          }`}
          style={{
            padding: `${cardPadding}px`,
            gap: isStacked ? `${stackGap}px` : `${contentGap}px`,
            borderRadius: cardRadius,
            background: cardBackground,
            backdropFilter: isGlassTheme
              ? "blur(26px) saturate(165%) brightness(0.9)"
              : undefined,
            boxShadow: `inset 0 0 0 1px ${cardBorder}, inset 0 1px 0 rgba(255, 255, 255, 0.07)${cardGlow}`,
          }}
          onMouseEnter={() => setIsCardHovered(true)}
          onMouseLeave={() => setIsCardHovered(false)}
        >
          {/* Compact bar: the progress washes the whole card like the
              in-app mini player. Expanded card: thin bottom line. */}
          <div
            className={`pointer-events-none absolute z-[1] ${
              isBar ? "inset-0" : "inset-x-0 bottom-0"
            }`}
            style={
              isBar
                ? undefined
                : { height: progressHeight, backgroundColor: progressTrack }
            }
          >
            <div
              className="h-full origin-left"
              style={{
                backgroundColor: isBar ? barProgressFill : progressColor,
                width: `${progressRatio * 100}%`,
                transition: isBar
                  ? undefined
                  : "width 200ms cubic-bezier(0.22, 1, 0.36, 1)",
              }}
            />
          </div>

          {isStacked ? (
            <>
              {cover}
              <div className="relative z-[2] w-full min-w-0">{info}</div>
              <div className="relative z-[2] flex w-full items-center justify-center">
                {controls}
              </div>
            </>
          ) : isBar ? (
            <div
              className="relative z-[2] flex h-full w-full min-w-0 items-center"
              style={{ gap: `${contentGap}px` }}
            >
              {cover}
              {info}
              {controls}
            </div>
          ) : (
            <div
              className="relative z-[2] flex h-full w-full min-w-0 items-center"
              style={{ gap: `${contentGap}px` }}
            >
              {cover}
              <div
                className="flex h-full min-w-0 flex-1 flex-col justify-center"
                style={{ gap: `${clamp(6, contentH * 0.06, 12)}px` }}
              >
                {info}
                <div
                  className="flex min-w-0 items-center"
                  style={{ gap: `${contentGap}px` }}
                >
                  {showTimes ? (
                    <span
                      className="shrink-0 tabular-nums text-white/40"
                      style={{ fontSize: `${timeSize}px` }}
                    >
                      {formatOverlayTime(currentPosMs)} /{" "}
                      {formatOverlayTime(durationMs)}
                    </span>
                  ) : null}
                  {controls}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* The card fills the window, so its visible rounded corner sits on the
          native resize border. Grabbing that corner would otherwise start a
          window drag; this invisible handle hands the gesture to the native
          resize loop instead. */}
      <div
        aria-hidden="true"
        data-overlay-resize-handle="se"
        className="absolute bottom-0 right-0 z-30"
        style={
          {
            width: 14,
            height: 14,
            cursor: "nwse-resize",
            WebkitAppRegion: "no-drag",
          } as React.CSSProperties
        }
        onMouseDown={(event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          event.stopPropagation();
          window.gearmusicElectron?.startOverlayResize?.();
        }}
      />
    </div>
  );
}

export default OverlayPlayer;
