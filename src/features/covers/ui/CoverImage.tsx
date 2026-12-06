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
  const [useOriginalSize, setUseOriginalSize] = useState(false);
  const [corsMode, setCorsMode] =
    useState<ImageProps["crossOrigin"]>(preferredCors);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const proxyAttemptedRef = useRef(false);
  const resolveTokenRef = useRef(0);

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
    resolveTokenRef.current += 1;
    setLocalFallback(undefined);
    setRetryCount(0);
    setUseOriginalSize(false);
    proxyAttemptedRef.current = false;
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
    !useOriginalSize && typeof displaySize === "number"
      ? sizedCoverUrl(registrySrc, displaySize, dpr)
      : registrySrc;
  // A failed size rewrite must not point the retry at the same URL again: the
  // original variant is the one the CDN is known to serve.
  const canBypassSize = !useOriginalSize && effectiveSrc !== registrySrc;

  const scheduleRetry = () => {
    if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    retryTimerRef.current = setTimeout(() => {
      setRetryCount((prev) => prev + 1);
    }, 250);
  };

  const handleError = () => {
    // 1. If CORS mode failed (e.g. file:// origin in Electron or CDN lacks CORS
    // headers), immediately fall back to standard no-cors mode so artwork is
    // never blank.
    if (corsMode === "anonymous") {
      setCorsMode(undefined);
      return;
    }

    // 2. The fallback URL itself failed. Dropping it and reloading the original
    // source guarantees progress; without this, re-resolving to the same proxy
    // URL was a state no-op and the cover stayed blank until the track changed.
    if (localFallback) {
      setLocalFallback(undefined);
      if (!useOriginalSize) {
        setUseOriginalSize(true);
        setRetryCount(0);
      }
      return;
    }

    // 3. Try the signed proxy fallback once per source.
    if (!proxyAttemptedRef.current) {
      proxyAttemptedRef.current = true;
      const token = resolveTokenRef.current;
      void prepareCoverFallback(src, pixelSize).then((resolved) => {
        if (token !== resolveTokenRef.current) return;
        if (resolved && resolved !== src) {
          setLocalFallback(resolved);
          return;
        }
        if (retryCount < 2) scheduleRetry();
        else if (canBypassSize) setUseOriginalSize(true);
      });
      return;
    }

    // 4. Transient CDN abort (e.g. during rapid skipping): retry twice.
    if (retryCount < 2) {
      scheduleRetry();
      return;
    }

    // 5. Last resort: bypass the size rewrite so the original CDN variant
    // (e.g. SoundCloud t500x500) is requested instead of a missing one.
    if (canBypassSize) {
      setUseOriginalSize(true);
    }
  };

  return (
    <AppImage
      {...rest}
      key={`${effectiveSrc}-${corsMode ?? "nocors"}-${retryCount}-${useOriginalSize ? "orig" : "sized"}`}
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
