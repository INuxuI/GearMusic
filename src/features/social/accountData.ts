import { useLocalProfile } from "@/features/profile/store/localProfileStore";
import { useLocalPlaylistsStore } from "@/features/library/store/localPlaylistsStore";
import { useLocalLikesStore } from "@/features/library/store/localLikesStore";
import { usePinnedPlaylistsStore } from "@/features/library/store/pinnedPlaylistsStore";
import { useHiddenPlaylistsStore } from "@/features/library/store/hiddenPlaylistsStore";
import { useListeningStatsStore } from "@/features/stats/store/listeningStatsStore";

/** Reload all per-account stores after a login or logout. */
export async function rehydrateAccountData(): Promise<void> {
  await Promise.allSettled([
    useLocalProfile.persist.rehydrate(),
    useLocalPlaylistsStore.persist.rehydrate(),
    useLocalLikesStore.persist.rehydrate(),
    usePinnedPlaylistsStore.persist.rehydrate(),
    useHiddenPlaylistsStore.persist.rehydrate(),
    useListeningStatsStore.persist.rehydrate(),
  ]);
}
