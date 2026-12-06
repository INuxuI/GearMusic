import path from "node:path";
import fs from "node:fs";
import type { App } from "electron";

declare const __GEARMUSIC_CHANNEL__: string;
declare const __GEARMUSIC_FORCE_LOCAL_RENDERER__: boolean;

export const IS_STAGING = __GEARMUSIC_CHANNEL__ === "staging";

// Custom builds set GEARMUSIC_FORCE_LOCAL_RENDERER=1 so the packaged app always
// loads the renderer shipped inside the .exe instead of downloading the
// official OTA bundle (which would replace all local modifications).
export const FORCE_LOCAL_RENDERER =
  typeof __GEARMUSIC_FORCE_LOCAL_RENDERER__ !== "undefined" &&
  __GEARMUSIC_FORCE_LOCAL_RENDERER__ === true;

export function useChannelData(app: App): void {
  if (IS_STAGING) {
    const appData = app.getPath("appData");
    const target = path.join(appData, "GearMusic Staging");
    const legacy = path.join(appData, "Liner Staging");
    if (!fs.existsSync(target) && fs.existsSync(legacy)) {
      try {
        fs.renameSync(legacy, target);
      } catch {
        // Start with a fresh staging profile if the move is not possible.
      }
    }
    app.setPath("userData", target);
  }
}
