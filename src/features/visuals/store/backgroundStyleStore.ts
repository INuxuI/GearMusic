import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { debouncedStorage } from "@/shared/utils/storage";

export const BACKGROUND_STYLES = [
  "off",
  "aurora",
  "waves",
  "gradient",
  "grain",
] as const;

export type BackgroundStyle = (typeof BACKGROUND_STYLES)[number];

interface BackgroundStyleState {
  style: BackgroundStyle;
  /** Blur radius applied to the cover backdrop, in px (0 = sharp). */
  blur: number;
  /** How strongly the cover shows through, 0..100. */
  visibility: number;
  /** Slowly rotate/zoom the cover in the background. */
  motion: boolean;
  setStyle: (style: BackgroundStyle) => void;
  setBlur: (blur: number) => void;
  setVisibility: (visibility: number) => void;
  setMotion: (motion: boolean) => void;
}

export const useBackgroundStyleStore = create<BackgroundStyleState>()(
  persist(
    (set) => ({
      style: "aurora",
      blur: 32,
      visibility: 80,
      motion: false,
      setStyle: (style) => set({ style }),
      setBlur: (blur) =>
        set({ blur: Math.min(80, Math.max(0, Math.round(blur))) }),
      setVisibility: (visibility) =>
        set({ visibility: Math.min(100, Math.max(0, Math.round(visibility))) }),
      setMotion: (motion) => set({ motion }),
    }),
    {
      name: "gearmusic_background_style_v1",
      storage: createJSONStorage(() => debouncedStorage),
      partialize: (state) => ({
        style: state.style,
        blur: state.blur,
        visibility: state.visibility,
        motion: state.motion,
      }),
    },
  ),
);
