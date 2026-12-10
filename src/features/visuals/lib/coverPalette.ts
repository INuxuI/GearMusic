import { useMemo } from "react";
import {
  useCoverFluidColors,
  type CoverFluidColorsOptions,
} from "@/features/home/hooks/useCoverFluidColors";

export type Rgb = [number, number, number];

export function parseRgb(value: string): Rgb {
  const match = value.match(/-?\d+/g);
  if (!match || match.length < 3) return [120, 140, 175];
  return [
    Math.min(255, Math.max(0, Number(match[0]))),
    Math.min(255, Math.max(0, Number(match[1]))),
    Math.min(255, Math.max(0, Number(match[2]))),
  ];
}

export function rgbString([r, g, b]: Rgb, alpha?: number): string {
  return alpha === undefined
    ? `rgb(${r}, ${g}, ${b})`
    : `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function normalized([r, g, b]: Rgb): Rgb {
  return [r / 255, g / 255, b / 255];
}

export interface CoverPalette {
  base: Rgb;
  accent: Rgb;
  highlight: Rgb;
}

/** Colors extracted from the playing track's cover, with safe defaults. */
export function useCoverPalette(
  imageUrl?: string,
  options?: CoverFluidColorsOptions,
): CoverPalette {
  const colors = useCoverFluidColors(imageUrl, options);
  return useMemo(
    () => ({
      base: parseRgb(colors.color1),
      accent: parseRgb(colors.color2),
      highlight: parseRgb(colors.logoColor),
    }),
    [colors.color1, colors.color2, colors.logoColor],
  );
}
