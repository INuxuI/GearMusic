import path from "node:path";
import type { App } from "electron";

declare const __LINER_CHANNEL__: string;
declare const __LINER_FORCE_LOCAL_RENDERER__: boolean;

export const IS_STAGING = __LINER_CHANNEL__ === "staging";

// Custom builds set LINER_FORCE_LOCAL_RENDERER=1 so the packaged app always
// loads the renderer shipped inside the .exe instead of downloading the
// official OTA bundle (which would replace all local modifications).
export const FORCE_LOCAL_RENDERER =
  typeof __LINER_FORCE_LOCAL_RENDERER__ !== "undefined" &&
  __LINER_FORCE_LOCAL_RENDERER__ === true;

export function useChannelData(app: App): void {
  if (IS_STAGING) {
    app.setPath("userData", path.join(app.getPath("appData"), "Liner Staging"));
  }
}
