import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { debouncedStorage } from "@/shared/utils/storage";

export interface TrackSourceOverride {
  trackId: string;
  videoId: string;
  title: string;
  channel: string;
  durationMs: number;
  chosenAt: number;
}

interface TrackSourceOverrideState {
  overrides: Record<string, TrackSourceOverride>;
  setOverride: (override: Omit<TrackSourceOverride, "chosenAt">) => void;
  removeOverride: (trackId: string) => void;
}

export const useTrackSourceOverrideStore = create<TrackSourceOverrideState>()(
  persist(
    (set) => ({
      overrides: {},
      setOverride: (override) =>
        set((state) => ({
          overrides: {
            ...state.overrides,
            [override.trackId]: { ...override, chosenAt: Date.now() },
          },
        })),
      removeOverride: (trackId) =>
        set((state) => {
          const next = { ...state.overrides };
          delete next[trackId];
          return { overrides: next };
        }),
    }),
    {
      name: "gearmusic_track_source_overrides_v1",
      storage: createJSONStorage(() => debouncedStorage),
      partialize: (state) => ({ overrides: state.overrides }),
    },
  ),
);

/** Non-reactive helper for the playback engine. */
export function getTrackSourceOverride(
  trackId: string,
): TrackSourceOverride | undefined {
  return useTrackSourceOverrideStore.getState().overrides[trackId];
}
