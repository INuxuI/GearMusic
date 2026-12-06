import type { GearMusicElectronApi } from "../electron/preload";

declare global {
  interface Window {
    gearmusicElectron?: GearMusicElectronApi;
  }
}

export {};
