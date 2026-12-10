import { useEffect, useState } from "react";
import {
  loadCoverElement,
  loadCoverElementSized,
} from "@/features/covers/lib/coverArt";
import {
  extractColorsFromImage,
  DEFAULT_FLUID_COLORS,
  type FluidColors,
} from "../lib/extractFluidColors";

export type { FluidColors };

// A palette is three short CSS strings, but the hook can be mounted for every
// card on screen; keep the cache small so browsing never accumulates entries.
const FLUID_COLOR_CACHE_LIMIT = 64;
const fluidColorCache = new Map<string, FluidColors>();

function rememberFluidColors(imageUrl: string, colors: FluidColors): void {
  fluidColorCache.delete(imageUrl);
  fluidColorCache.set(imageUrl, colors);
  while (fluidColorCache.size > FLUID_COLOR_CACHE_LIMIT) {
    const oldest = fluidColorCache.keys().next().value;
    if (oldest === undefined) break;
    fluidColorCache.delete(oldest);
  }
}

/** Test helper: drop every cached palette. */
export function clearFluidColorCache(): void {
  fluidColorCache.clear();
}

export interface CoverFluidColorsOptions {
  /** Skip extraction while false (e.g. overlay hidden); runs once it flips true. */
  enabled?: boolean;
  /** Rendered cover width: sample a reduced CDN variant instead of the full image. */
  sourcePx?: number;
}

export function useCoverFluidColors(
  imageUrl: string | undefined,
  options: CoverFluidColorsOptions = {},
): FluidColors {
  const { enabled = true, sourcePx } = options;
  const [colors, setColors] = useState<FluidColors>(() => {
    if (!imageUrl) return DEFAULT_FLUID_COLORS;
    return fluidColorCache.get(imageUrl) ?? DEFAULT_FLUID_COLORS;
  });

  useEffect(() => {
    if (!imageUrl) {
      setColors(DEFAULT_FLUID_COLORS);
      return;
    }

    const cached = fluidColorCache.get(imageUrl);
    if (cached) {
      rememberFluidColors(imageUrl, cached);
      setColors(cached);
      return;
    }

    // Deferred work: no decode and no canvas while the surface sleeps. The
    // effect re-runs when `enabled` flips, so the palette still lands on wake.
    if (!enabled) return;

    let active = true;

    const load =
      sourcePx && sourcePx > 0
        ? loadCoverElementSized(imageUrl, sourcePx)
        : loadCoverElement(imageUrl);

    void load.then((element) => {
      if (!active || !element) return;
      const extracted = extractColorsFromImage(element);
      rememberFluidColors(imageUrl, extracted);
      setColors(extracted);
    });

    return () => {
      active = false;
    };
  }, [imageUrl, enabled, sourcePx]);

  return colors;
}
