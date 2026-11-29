import AppImage, { type ImageProps } from "./AppImage";
import { useEffect, useState, useRef } from "react";
import {
  markCoverReady,
  useCoverCrossOrigin,
  useRenderedCoverSrc,
} from "../lib/coverArt";
import {
  bucketedCoverSize,
  parseSizesPx,
  sizedCoverUrl,
} from "../lib/coverSize";
import { prepareCoverFallback } from "../lib/coverSigner";

type CoverImageProps = Omit<ImageProps, "src" | "onError"> & {
  src: string;
  /** Rendered size in CSS pixels when it cannot be derived from the props. */
  size?: number;
};

// cover art renderer with automatic proxy fallback on direct cdn failure and self-healing retries
export default function CoverImage({
  src,
  size,
  onLoad,
  crossOrigin = "anonymous",
  ...rest
}: CoverImageProps) {
  const centralSrc = useRenderedCoverSrc(src);
  const registryCors = useCoverCrossOrigin(src);
  const preferredCors = crossOrigin ? registryCors : undefined;
  const [localFallback, setLocalFallback] = useState<string | undefined>(
    undefined,
  );
  const [retryCount, setRetryCount] = useState(0);
  const [corsMode, setCorsMode] =
    useState<ImageProps["crossOrigin"]>(preferredCors);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const viewportWidth =
    typeof window !== "undefined" ? window.innerWidth : 1280;
  const viewportHeight =
    typeof window !== "undefined" ? window.innerHeight : 800;
  const displaySize =
    size ??
    parseSizesPx(
      typeof rest.sizes === "string" ? rest.sizes : undefined,
      viewportWidth,
      viewportHeight,
    ) ??
    (typeof rest.width === "number" ? rest.width : undefined) ??
    (typeof rest.height === "number" ? rest.height : undefined);
  const dpr = typeof window !== "undefined" ? window.devicePixelRatio : 1;
  const pixelSize =
    typeof displaySize === "number" && displaySize > 0
      ? bucketedCoverSize(displaySize, dpr)
      : undefined;

  useEffect(() => {
    setLocalFallback(undefined);
    setRetryCount(0);
    setCorsMode(preferredCors);
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, [src, preferredCors]);

  useEffect(() => {
    return () => {
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
      }
    };
  }, []);

  const registrySrc = localFallback || centralSrc || src;
  const effectiveSrc =
    typeof displaySize === "number"
      ? sizedCoverUrl(registrySrc, displaySize, dpr)
      : registrySrc;

  const handleError = () => {
    // If CORS mode failed (e.g. file:// origin in Electron or CDN lacks CORS headers),
    // immediately fallback to standard no-cors mode so artwork is never blank
    if (corsMode === "anonymous") {
      setCorsMode(undefined);
      return;
    }

    void prepareCoverFallback(src, pixelSize).then((resolved) => {
      if (resolved && resolved !== src) {
        setLocalFallback(resolved);
        return;
      }
      // If direct CDN had a transient network abort (e.g. during rapid skipping),
      // retry up to 2 times after brief debounce
      if (retryCount < 2) {
        if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
        retryTimerRef.current = setTimeout(() => {
          setRetryCount((prev) => prev + 1);
        }, 250);
      }
    });
  };

  return (
    <AppImage
      {...rest}
      key={`${effectiveSrc}-${corsMode ?? "nocors"}-${retryCount}`}
      src={effectiveSrc}
      crossOrigin={corsMode}
      onLoad={(event) => {
        markCoverReady(src, registrySrc, corsMode !== "anonymous");
        if (effectiveSrc !== registrySrc) {
          markCoverReady(effectiveSrc, effectiveSrc, corsMode !== "anonymous");
        }
        onLoad?.(event);
      }}
      onError={handleError}
    />
  );
}
