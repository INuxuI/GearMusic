// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const dict: Record<string, string> = {
  "settings.appearance.section_language": "Langue",
  "settings.appearance.section_look": "Thème et arrière-plan",
  "settings.appearance.section_window": "Fenêtre",
  "settings.language.label": "Langue de l'application",
  "settings.language.description": "Langue de l'interface.",
  "settings.theme.title": "Thème",
  "settings.theme.description": "Choisis un thème.",
  "settings.theme.system": "Système",
  "settings.theme.light": "Clair",
  "settings.theme.dark": "Sombre",
  "settings.background.title": "Arrière-plan",
  "settings.background.description": "Style de fond.",
  "settings.background.blur_title": "Flou",
  "settings.background.blur_description": "Flou de pochette.",
  "settings.background.visibility_title": "Visibilité",
  "settings.background.visibility_description": "Visibilité de pochette.",
  "settings.remember_window_bounds.title": "Mémoriser la fenêtre",
  "settings.remember_window_bounds.description": "Rouvre à la même taille.",
  "settings.close_to_tray.title": "Zone de notification",
  "settings.close_to_tray.description": "Continue en arrière-plan.",
};

vi.mock("@/languages", () => ({
  useTranslation: () => ({
    t: (key: string) => dict[key] ?? key,
    locale: "fr",
    setLocale: vi.fn(),
  }),
  getTranslationsForAllLocales: (key: string) =>
    dict[key] ? [dict[key]] : [],
  LOCALE_OPTIONS: [{ value: "fr", label: "Français" }],
}));

vi.mock("next-themes", () => ({
  useTheme: () => ({ theme: "dark", setTheme: vi.fn() }),
}));

vi.mock("@/shared/lib", () => ({
  revealThemeChange: (fn: () => void) => fn(),
}));

vi.mock("@/features/visuals", () => ({
  BACKGROUND_STYLES: ["off", "aurora"],
  useBackgroundStyleStore: (selector: (state: any) => unknown) =>
    selector({
      style: "off",
      setStyle: vi.fn(),
      blur: 0,
      setBlur: vi.fn(),
      visibility: 50,
      setVisibility: vi.fn(),
    }),
}));

vi.mock("@/shared/ui", () => ({
  MenuSelect: ({ "aria-label": ariaLabel }: { "aria-label"?: string }) => (
    <button type="button" aria-label={ariaLabel} />
  ),
  Slider: ({ ariaLabel }: { ariaLabel?: string }) => (
    <button type="button" aria-label={ariaLabel} />
  ),
  ToggleSwitch: ({ ariaLabel }: { ariaLabel?: string }) => (
    <button type="button" role="switch" aria-label={ariaLabel} />
  ),
}));

vi.mock("./ThemeCard", () => ({
  ThemeCard: ({ label }: { label: string }) => (
    <button type="button">{label}</button>
  ),
}));

import { AppearanceTab } from "./AppearanceTab";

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

describe("AppearanceTab", () => {
  beforeEach(() => {
    (window as any).gearmusicElectron = {
      getRememberWindowBounds: vi.fn().mockResolvedValue(true),
      getCloseToTray: vi.fn().mockResolvedValue(true),
      setRememberWindowBounds: vi.fn().mockResolvedValue(true),
      setCloseToTray: vi.fn().mockResolvedValue(true),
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

  it("groups appearance settings into language, look and window sections", () => {
    const container = render(<AppearanceTab />);
    const headings = Array.from(container.querySelectorAll("h2")).map(
      (heading) => heading.textContent,
    );
    expect(headings).toEqual(["Langue", "Thème et arrière-plan", "Fenêtre"]);
    expect(container.textContent).toContain("Langue de l'application");
    expect(container.textContent).toContain("Mémoriser la fenêtre");
    expect(container.textContent).toContain("Zone de notification");
  });

  it("filters rows with the settings search across sections", () => {
    const container = render(<AppearanceTab searchQuery="fenêtre" />);
    expect(container.textContent).toContain("Mémoriser la fenêtre");
    expect(container.textContent).not.toContain("Langue de l'application");
    expect(container.textContent).not.toContain("Choisis un thème.");
    expect(container.textContent).not.toContain("Zone de notification");
  });
});
