import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { scopedStorage } from "@/features/social/accountScope";

interface LocalProfileState {
  nickname: string | null;
  setNickname: (nickname: string) => void;
}

export const useLocalProfile = create<LocalProfileState>()(
  persist(
    (set) => ({
      nickname: null,
      setNickname: (nickname) => set({ nickname: nickname.trim() || null }),
    }),
    {
      name: "gearmusic_local_profile",
      storage: createJSONStorage(() => scopedStorage(localStorage)),
    },
  ),
);
