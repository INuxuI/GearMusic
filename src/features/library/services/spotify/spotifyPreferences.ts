import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

interface SpotifyPreferencesState {
  clientId: string;
  setClientId: (clientId: string) => void;
}

export const useSpotifyPreferences = create<SpotifyPreferencesState>()(
  persist(
    (set) => ({
      clientId: "",
      setClientId: (clientId) => set({ clientId: clientId.trim() }),
    }),
    {
      name: "gearmusic_spotify_preferences",
      storage: createJSONStorage(() => localStorage),
    },
  ),
);
