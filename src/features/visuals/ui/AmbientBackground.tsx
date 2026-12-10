import { useState } from "react";
import { cn } from "@/shared/lib";
import { useWindowFocus } from "@/shared/hooks";
import { rgbString, useCoverPalette } from "../lib/coverPalette";
import {
  useBackgroundStyleStore,
  type BackgroundStyle,
} from "../store/backgroundStyleStore";
import styles from "./AmbientBackground.module.css";

// The backdrop is always blurred and mostly covered; sampling a 256px CDN
// variant yields the same gradients as the full artwork for a fraction of the
// decode cost at every track change.
const AMBIENT_SAMPLE_PX = 256;

export interface AmbientBackgroundProps {
  variant: BackgroundStyle;
  coverUrl?: string;
  opacity?: number;
  className?: string;
  /** False while playback is paused: freezes every background animation. */
  active?: boolean;
}

/**
 * Animated backdrop driven by the playing track's cover art. Shared by the app
 * shell and the fullscreen player so the two backgrounds stay in sync.
 */
export function AmbientBackground({
  variant,
  coverUrl,
  opacity = 0.5,
  className,
  active = true,
}: AmbientBackgroundProps) {
  const windowFocused = useWindowFocus();

  // Freeze the artwork layer while another window owns focus. Swapping a
  // full-screen image forces the compositor to re-rasterise the blur behind
  // the whole UI, which is the expensive part of a track change in the
  // background. The latest cover is adopted the moment focus returns.
  const [shownCover, setShownCover] = useState(coverUrl);
  if (windowFocused && shownCover !== coverUrl) setShownCover(coverUrl);

  const { base, accent, highlight } = useCoverPalette(shownCover, {
    enabled: windowFocused,
    sourcePx: AMBIENT_SAMPLE_PX,
  });
  const blur = useBackgroundStyleStore((state) => state.blur);
  const visibility = useBackgroundStyleStore((state) => state.visibility);
  const motion = useBackgroundStyleStore((state) => state.motion);
  if (variant === "off") return null;

  // Opaque bottom layer: without it the desktop wallpaper shows through the
  // glass surfaces instead of the artwork.
  const baseStyle = {
    background: `radial-gradient(110% 90% at 12% -10%, ${rgbString(accent, 0.55)} 0%, transparent 58%), radial-gradient(100% 85% at 92% 108%, ${rgbString(base, 0.8)} 0%, transparent 64%), linear-gradient(160deg, ${rgbString(base, 1)}, ${rgbString(base, 0.9)} 45%, rgba(6, 6, 8, 1))`,
  };

  return (
    <div
      aria-hidden="true"
      className={cn(
        styles.root,
        !active && styles.paused,
        !windowFocused && styles.sleeping,
        className,
      )}
      style={{ opacity }}
    >
      <div className={styles.base} style={baseStyle} />

      {shownCover ? (
        <div
          className={cn(styles.cover, motion ? styles.motion : undefined)}
          style={{
            backgroundImage: `url("${shownCover.replace(/"/g, '\\"')}")`,
            filter: `blur(${blur}px) saturate(1.25)`,
            opacity: visibility / 100,
          }}
        />
      ) : null}

      {variant === "aurora" ? (
        <>
          <div
            className={cn(styles.blob, styles.blobA)}
            style={{ backgroundColor: rgbString(accent, 0.62) }}
          />
          <div
            className={cn(styles.blob, styles.blobB)}
            style={{ backgroundColor: rgbString(base, 0.78) }}
          />
          <div
            className={cn(styles.blob, styles.blobC)}
            style={{ backgroundColor: rgbString(highlight, 0.4) }}
          />
          <div className={styles.grain} />
        </>
      ) : null}

      {variant === "waves" ? (
        <>
          <div
            className={cn(styles.wave, styles.waveA)}
            style={{
              background: `linear-gradient(100deg, transparent, ${rgbString(accent, 0.7)}, transparent)`,
            }}
          />
          <div
            className={cn(styles.wave, styles.waveB)}
            style={{
              background: `linear-gradient(80deg, transparent, ${rgbString(highlight, 0.5)}, ${rgbString(base, 0.7)}, transparent)`,
            }}
          />
          <div className={styles.grain} />
        </>
      ) : null}

      {variant === "grain" ? <div className={styles.grain} /> : null}
    </div>
  );
}

export default AmbientBackground;
