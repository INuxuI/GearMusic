import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type {
  OverlayPosition,
  OverlaySettings,
  OverlayTheme,
} from "../contracts";
import { normalizeShortcutToEnglish } from "../lib/shortcutUtils";

interface OverlaySettingsState extends OverlaySettings {
  setEnabled: (enabled: boolean) => void;
  setPosition: (position: OverlayPosition) => void;
  setShortcut: (shortcut: string) => void;
  setLockShortcut: (shortcut: string) => void;
  setAutoShowOnMinimize: (autoShowOnMinimize: boolean) => void;
  setAlwaysOnTop: (alwaysOnTop: boolean) => void;
  setWidth: (width: number) => void;
  setTheme: (theme: OverlayTheme) => void;
}

const DEFAULT_SETTINGS: OverlaySettings = {
  enabled: true,
  position: "top-center",
  shortcut: "Alt+Shift+O",
  lockShortcut: "Alt+Shift+K",
  autoShowOnMinimize: true,
  alwaysOnTop: true,
  width: 320,
  theme: "cover",
};

function notifyElectron(patch: Partial<OverlaySettings>) {
  if (
    typeof window !== "undefined" &&
    window.gearmusicElectron?.updateOverlaySettings
  ) {
    window.gearmusicElectron.updateOverlaySettings(patch);
  }
}

export const useOverlaySettingsStore = create<OverlaySettingsState>()(
  persist(
    (set) => ({
      ...DEFAULT_SETTINGS,
      setEnabled: (enabled) => {
        set({ enabled });
        notifyElectron({ enabled });
      },
      setPosition: (position) => {
        set({ position });
        notifyElectron({ position });
      },
      setShortcut: (rawShortcut) => {
        const shortcut =
          normalizeShortcutToEnglish(rawShortcut) || DEFAULT_SETTINGS.shortcut;
        set({ shortcut });
        notifyElectron({ shortcut });
      },
      setLockShortcut: (rawShortcut) => {
        const lockShortcut =
          normalizeShortcutToEnglish(rawShortcut) ||
          DEFAULT_SETTINGS.lockShortcut;
        set({ lockShortcut });
        notifyElectron({ lockShortcut });
      },
      setTheme: (theme) => {
        set({ theme });
        notifyElectron({ theme });
      },
      setWidth: (width) => {
        const clamped = Math.round(Math.min(800, Math.max(200, width)));
        set({ width: clamped });
        notifyElectron({ width: clamped });
      },
      setAutoShowOnMinimize: (autoShowOnMinimize) => {
        set({ autoShowOnMinimize });
        notifyElectron({ autoShowOnMinimize });
      },
      setAlwaysOnTop: (alwaysOnTop) => {
        set({ alwaysOnTop });
        notifyElectron({ alwaysOnTop });
      },
    }),
    {
      name: "gearmusic_overlay_settings_v1",
      storage: createJSONStorage(() => localStorage),
      onRehydrateStorage: () => (state) => {
        if (state?.shortcut) {
          state.shortcut =
            normalizeShortcutToEnglish(state.shortcut) ||
            DEFAULT_SETTINGS.shortcut;
        }
      },
    },
  ),
);
