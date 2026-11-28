import { create } from "zustand";
import type { Track } from "@/shared/types";

interface TrackSourceModalState {
  track: Track | null;
  open: (track: Track) => void;
  close: () => void;
}

export const useTrackSourceModalStore = create<TrackSourceModalState>(
  (set) => ({
    track: null,
    open: (track) => set({ track }),
    close: () => set({ track: null }),
  }),
);
