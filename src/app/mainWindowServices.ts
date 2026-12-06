import { initTelemetry } from "@/shared/telemetry";
import {
  forgetStorageAnalytics,
  initBackgroundStorageAnalytics,
} from "@/shared/utils/cacheManager";
import { api } from "@/shared/api/api";
import { initEdgeKey } from "@/shared/api/edgeKey";
import { registerSignOutTask } from "@/shared/api/signOutTasks";
import { initClientVisitorSession } from "@/shared/youtube/session/visitorSession";
import { initBundleStampLog } from "@/shared/utils/bundleStampLog";
import { initSavedTracks } from "@/features/library/saved/store/savedTracksStore";
import { initOfflineMode } from "@/features/connectivity/engine/offlineController";
import { initAuth } from "@/features/auth/store/authStore";

export function initMainWindowServices() {
  initAuth();
  initTelemetry();
  initBackgroundStorageAnalytics();
  initClientVisitorSession();
  initBundleStampLog();
  initOfflineMode();
  initSavedTracks();
  initEdgeKey(() => api.fetchEdgeKey());
  registerSignOutTask(forgetStorageAnalytics);
}
