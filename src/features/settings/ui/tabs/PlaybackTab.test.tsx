// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const dict: Record<string, string> = {
  "settings.autoplay_similar.title": "Lecture automatique",
  "settings.autoplay_similar.description": "Ajoute des titres similaires.",
  "settings.track_double_click.title": "Double-clic",
  "settings.track_double_click.description": "Action au double-clic.",
  "settings.track_double_click.play": "Lire",
  "settings.track_double_click.queue": "File",
  "settings.default_playback_context.title": "Contexte par défaut",
  "settings.default_playback_context.description": "File au démarrage.",
  "settings.default_playback_context.resume": "Reprendre",
  "settings.default_playback_context.empty": "Vide",
  "settings.audio.pause_on_device_change.title": "Pause périphérique",
  "settings.audio.pause_on_device_change.description": "Pause au changement.",
  "settings.playback.section_behavior": "Comportement",
  "settings.playback.section_startup": "Démarrage",
  "settings.launch_at_login.title": "Ouvrir au démarrage",
  "settings.launch_at_login.description": "Lance GearMusic avec Windows.",
};

vi.mock("@/languages", () => ({
  useTranslation: () => ({
    t: (key: string) => dict[key] ?? key,
  }),
  getTranslationsForAllLocales: (key: string) =>
    dict[key] ? [dict[key]] : [],
}));

vi.mock("@/features/player", () => ({
  usePlayerStore: (selector: (state: any) => unknown) =>
    selector({
      autoplaySimilar: false,
      setAutoplaySimilar: vi.fn(),
      trackDoubleClickBehavior: "play",
      setTrackDoubleClickBehavior: vi.fn(),
      defaultPlaybackContext: "resume",
      setDefaultPlaybackContext: vi.fn(),
      pauseOnDeviceChange: false,
      setPauseOnDeviceChange: vi.fn(),
    }),
}));

vi.mock("../../hooks/useLaunchAtLogin", () => ({
  useLaunchAtLogin: () => ({ enabled: false, setEnabled: vi.fn() }),
}));

vi.mock("@/shared/ui", () => ({
  PANEL_FILL_CLASS: "rounded-item bg-fill",
  ToggleSwitch: ({ ariaLabel }: { ariaLabel?: string }) => (
    <button type="button" role="switch" aria-label={ariaLabel} />
  ),
}));

import { PlaybackTab } from "./PlaybackTab";

let mounted: { container: HTMLDivElement; root: Root } | null = null;

function render(node: React.ReactNode) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(node);
  });
  mounted = { container, root };
  return container;
}

describe("PlaybackTab", () => {
  beforeEach(() => {
    (window as any).gearmusicElectron = {
      getLaunchAtLogin: vi.fn().mockResolvedValue(false),
    };
  });

  afterEach(() => {
    if (mounted) {
      act(() => mounted?.root.unmount());
      mounted.container.remove();
      mounted = null;
    }
    delete (window as any).gearmusicElectron;
    vi.restoreAllMocks();
  });

  it("groups playback settings and translates the startup section", () => {
    const container = render(<PlaybackTab />);
    expect(container.textContent).toContain("Comportement");
    expect(container.textContent).toContain("Démarrage");
    expect(container.textContent).toContain("Ouvrir au démarrage");
    expect(container.textContent).toContain("Lance GearMusic avec Windows.");
    expect(container.textContent).not.toContain("Open GearMusic at startup");
  });

  it("filters the translated startup row with the settings search", () => {
    const hidden = render(<PlaybackTab searchQuery="zzz" />);
    expect(hidden.textContent).not.toContain("Ouvrir au démarrage");
  });
});
