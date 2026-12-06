import { YOUTUBE_THUMBNAIL_HOST } from "@/shared/youtube/playlist/youtubeUrl";

// Cover thumbnails are often served at 500-1280px while the UI renders them at
// 34-180px. Decoding the full-size image costs several MB per cover, so we ask
// the CDN for the smallest variant that still covers the rendered size.
//
// Every branch is deliberately conservative: a URL is only rewritten when the
// target is *smaller* than the source variant, so a cover can never be
// upscaled and a missing higher-resolution variant can never 404.

const YOUTUBE_THUMBNAIL_HOSTS = new Set([
  YOUTUBE_THUMBNAIL_HOST,
  "img.youtube.com",
  "i9.ytimg.com",
]);

const GOOGLE_IMAGE_HOST = /(^|\.)(googleusercontent|ggpht)\.com$/i;
const SNDCDN_HOST = /(^|\.)sndcdn\.com$/i;
const COVER_PROXY_HOST = "covers.tryliner.fun";

const SIZE_BUCKETS = [64, 96, 128, 192, 256, 384, 512, 768, 1024];

// YouTube thumbnails come in two aspect-ratio families. Swapping families
// changes the crop the app applies to letterboxed artwork, so each original
// variant is only replaced by another variant of the same family.
const YOUTUBE_4_3 = [
  { name: "default", width: 120 },
  { name: "hqdefault", width: 480 },
  { name: "sddefault", width: 640 },
];

const YOUTUBE_16_9 = [
  { name: "mqdefault", width: 320 },
  { name: "hq720", width: 1280 },
  { name: "maxresdefault", width: 1280 },
];

// SoundCloud artwork variants: 20/60/80/120/200/300/500. There is no
// 100x100 artwork variant — requesting `-t100x100` returns 404 even when the
// other sizes resolve, so it must never be used as a target.
const SOUNDCLOUD_SIZES = [20, 60, 80, 120, 200, 300, 500];
const SOUNDCLOUD_MISSING_SIZE = 100;
const SOUNDCLOUD_MISSING_FALLBACK = 120;

const YOUTUBE_VARIANT = /\/([a-z0-9]+)\.(jpe?g|webp|png)$/i;
const GOOGLE_SIZE_SUFFIX = /=(?:w(\d+)-h(\d+)|s(\d+))(?:-[a-zA-Z0-9_-]+)*$/;
const SOUNDCLOUD_SIZE = /-t(\d+)x(\d+)(\.[a-z0-9]+)$/i;

/**
 * Round a requested pixel size up to a small set of buckets so the same cover
 * is not fetched at a dozen slightly different sizes across the UI.
 */
export function bucketedCoverSize(displayPx: number, dpr = 1): number {
  const ratio =
    Number.isFinite(dpr) && dpr > 0 ? Math.min(Math.max(dpr, 1), 2) : 1;
  const requested = Math.min(1024, Math.max(32, displayPx * ratio));
  for (const bucket of SIZE_BUCKETS) {
    if (requested <= bucket) return bucket;
  }
  return 1024;
}

/**
 * Read the width the browser would use from an `sizes` attribute. The app
 * passes either a single length ("175px") or a responsive list whose last
 * entry is the desktop default; media queries are not evaluated here.
 */
export function parseSizesPx(
  sizes: string | undefined,
  viewportWidth = 1280,
  viewportHeight = 800,
): number | undefined {
  if (!sizes) return undefined;

  const trimmed = sizes.trim();
  const min = /^min\(([^)]+)\)$/i.exec(trimmed);
  if (min) {
    const values: number[] = [];
    for (const part of min[1].split(",")) {
      const value = parseSizesPx(part.trim(), viewportWidth, viewportHeight);
      if (typeof value !== "number") return undefined;
      values.push(value);
    }
    return values.length > 0 ? Math.min(...values) : undefined;
  }

  const last = sizes.split(",").pop()?.trim();
  if (!last) return undefined;

  const exact = /^(\d+(?:\.\d+)?)(px|vw|vh)$/i.exec(last);
  if (exact) {
    const value = Number(exact[1]);
    if (!Number.isFinite(value)) return undefined;
    const unit = exact[2].toLowerCase();
    if (unit === "px") return value;
    if (unit === "vw") return (value / 100) * viewportWidth;
    return (value / 100) * viewportHeight;
  }

  return undefined;
}

function sizeYoutube(url: URL, target: number): string | undefined {
  const match = YOUTUBE_VARIANT.exec(url.pathname);
  if (!match) return undefined;

  const variant = match[1].toLowerCase();
  const extension = match[2];
  const family = YOUTUBE_4_3.some((item) => item.name === variant)
    ? YOUTUBE_4_3
    : YOUTUBE_16_9.some((item) => item.name === variant)
      ? YOUTUBE_16_9
      : undefined;
  if (!family) return undefined;

  const original = family.find((item) => item.name === variant);
  if (!original || target >= original.width) return undefined;

  const candidate = family.find((item) => item.width >= target);
  if (!candidate || candidate.width >= original.width) return undefined;

  const next = new URL(url.href);
  next.pathname = next.pathname.replace(
    /[^/]+$/,
    `${candidate.name}.${extension}`,
  );
  return next.href;
}

function sizeGoogle(url: URL, target: number): string | undefined {
  const match = GOOGLE_SIZE_SUFFIX.exec(url.pathname);
  if (!match) return undefined;

  const width = Number(match[1] ?? match[3]);
  const height = Number(match[2] ?? match[3]);
  if (!width || !height) return undefined;

  const minDimension = Math.min(width, height);
  if (target >= minDimension) return undefined;

  // Non-square artwork must keep its aspect ratio: object-cover crops it, so
  // the short side (not the long side) has to stay at least as large as the
  // rendered box.
  const maxDimension = Math.max(width, height);
  const scale = Math.min(target / minDimension, 2048 / maxDimension);
  if (scale >= 1) return undefined;

  const suffix =
    width === height
      ? `=s${target}-c`
      : `=w${Math.max(1, Math.round(width * scale))}-h${Math.max(
          1,
          Math.round(height * scale),
        )}`;

  const next = new URL(url.href);
  next.pathname = next.pathname.replace(GOOGLE_SIZE_SUFFIX, suffix);
  return next.href;
}

function sizeSoundCloud(url: URL, target: number): string | undefined {
  const match = SOUNDCLOUD_SIZE.exec(url.pathname);
  if (!match) return undefined;

  const rawOriginal = Math.min(Number(match[1]), Number(match[2]));
  if (!rawOriginal) return undefined;

  const rewrite = (size: number): string => {
    const next = new URL(url.href);
    next.pathname = next.pathname.replace(
      SOUNDCLOUD_SIZE,
      `-t${size}x${size}${match[3]}`,
    );
    return next.href;
  };

  // A source that already points at the missing variant cannot be served at
  // all, so it is repaired even when the UI asks for a larger size.
  const brokenSource = rawOriginal === SOUNDCLOUD_MISSING_SIZE;
  const original = brokenSource ? SOUNDCLOUD_MISSING_FALLBACK : rawOriginal;

  if (target >= original) {
    return brokenSource ? rewrite(SOUNDCLOUD_MISSING_FALLBACK) : undefined;
  }

  const candidate = SOUNDCLOUD_SIZES.find(
    (size) => size >= target && size < original,
  );
  if (!candidate) {
    return brokenSource ? rewrite(SOUNDCLOUD_MISSING_FALLBACK) : undefined;
  }
  return rewrite(candidate);
}

function sizeProxy(url: URL, target: number): string | undefined {
  if (url.hostname !== COVER_PROXY_HOST) return undefined;
  const current = Number(url.searchParams.get("size") ?? 0);
  if (!current || target >= current) return undefined;

  const next = new URL(url.href);
  next.searchParams.set("size", String(target));
  return next.href;
}

/**
 * Rewrite a cover URL so its source variant matches the rendered size.
 * Unknown hosts, blob/data URLs and URLs without a recognisable size suffix
 * are returned untouched.
 */
export function sizedCoverUrl(
  url: string,
  displayPx: number | undefined,
  dpr = 1,
): string {
  if (!url || !displayPx || !Number.isFinite(displayPx) || displayPx <= 0) {
    return url;
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }

  const target = bucketedCoverSize(displayPx, dpr);

  if (YOUTUBE_THUMBNAIL_HOSTS.has(parsed.hostname)) {
    return sizeYoutube(parsed, target) ?? url;
  }
  if (GOOGLE_IMAGE_HOST.test(parsed.hostname)) {
    return sizeGoogle(parsed, target) ?? url;
  }
  if (SNDCDN_HOST.test(parsed.hostname)) {
    return sizeSoundCloud(parsed, target) ?? url;
  }
  return sizeProxy(parsed, target) ?? url;
}
