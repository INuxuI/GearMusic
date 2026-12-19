// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const modalState = vi.hoisted(() => ({
  settingsOpen: true,
  settingsTab: null as string | null,
  closeSettings: vi.fn(),
}));

const dict: Record<string, string> = {
  "settings.title": "Paramètres",
  "settings.search_placeholder": "Rechercher des paramètres…",
  "common.close": "Fermer",
  "social.title": "Social",
  "social.description": "Profil, statut en direct et compatibilité",
  "settings.groups.player": "Lecteur",
  "settings.groups.interface": "Interface",
  "settings.groups.integrations": "Intégrations",
  "settings.groups.application": "Application",
  "settings.tabs.playback": "Lecture",
  "settings.tabs.shortcuts": "Raccourcis",
  "settings.tabs.overlay": "Overlay",
  "settings.tabs.discord": "Discord RPC",
  "settings.tabs.youtube": "YouTube",
  "settings.tabs.spotify": "Spotify",
  "settings.tabs.apple_music": "Apple Music",
  "settings.tabs.appearance": "Apparence",
  "settings.tabs.storage": "Stockage",
  "settings.tabs.listening": "Statistiques d'écoute",
  "settings.tabs.about": "À propos",
  "settings.tabs.connections": "Connexions",
  "settings.connections.description":
    "Comptes YouTube, Spotify, Apple Music et Discord.",
  "settings.playback.description": "File d'attente, clics et sortie audio.",
  "settings.shortcuts.description": "Raccourcis clavier du lecteur et du système.",
  "settings.overlay.description": "Comportement et apparence de l'overlay.",
  "settings.discord.description": "Affiche ce que tu écoutes sur Discord.",
  "settings.youtube.description": "Connecte ton compte YouTube.",
  "settings.spotify.description": "Connecte ton compte Spotify.",
  "settings.apple_music.description": "Connecte ton compte Apple Music.",
  "settings.theme.description": "Choisis l'apparence globale de l'application.",
  "settings.storage.description": "Répartition du stockage et cache local.",
  "settings.listening.description": "Tes statistiques d'écoute locales.",
  "settings.about.tagline": "Lecteur de musique moderne pour bureau.",
  "settings.storage.cache_row_title": "Vider le cache",
};

vi.mock("@/languages", () => ({
  useTranslation: () => ({
    t: (key: string, vars?: Record<string, string | number>) => {
      const template = dict[key] ?? key;
      return template.replace(/\{(\w+)\}/g, (_, name) =>
        String(vars?.[name] ?? `{${name}}`),
      );
    },
  }),
  getTranslationsForAllLocales: (key: string) =>
    dict[key] ? [dict[key]] : [],
  loadAllLocales: () => Promise.resolve(),
}));

vi.mock("@/features/library/store/modalStore", () => ({
  useModalStore: (selector: (state: typeof modalState) => unknown) =>
    selector(modalState),
}));

vi.mock("@/shared/hooks", () => ({
  useScrollFade: () => ({ attach: () => {}, onScroll: () => {}, style: {} }),
  isWindowDraggingActive: () => false,
}));

vi.mock("@/shared/ui", () => ({
  DialogHeader: ({
    title,
    description,
    trailing,
  }: {
    title: React.ReactNode;
    description?: React.ReactNode;
    trailing?: React.ReactNode;
  }) => (
    <div>
      <h2>{title}</h2>
      <p>{description}</p>
      {trailing}
    </div>
  ),
  UserAvatar: () => <span data-user-avatar />,
}));

vi.mock("@/features/profile/store/localProfileStore", () => ({
  useLocalProfile: (selector: (state: any) => unknown) =>
    selector({ nickname: "Alex", setNickname: vi.fn() }),
}));

vi.mock("@/features/social/useAuth", () => ({
  useAuth: () => ({ user: null, signOut: vi.fn() }),
}));

vi.mock("@/features/social", () => ({
  SocialPanel: () => <div data-settings-tab-content="Social">Social</div>,
}));

vi.mock("./tabs", () => {
  const names = [
    "Playback",
    "Shortcuts",
    "Overlay",
    "Appearance",
    "Storage",
    "Listening",
    "About",
  ];
  const tabs: Record<string, React.ComponentType<any>> = {};
  for (const name of names) {
    tabs[`${name}Tab`] = () => (
      <div data-settings-tab-content={name}>{name} content</div>
    );
  }
  tabs.ConnectionsTab = ({ service }: { service?: string }) => (
    <div data-settings-tab-content="Connections" data-service={service}>
      Connections content
    </div>
  );
  return tabs;
});

import SettingsModal from "./SettingsModal";

let mounted: { container: HTMLDivElement; root: Root } | null = null;

function renderModal() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(<SettingsModal />);
  });
  mounted = { container, root };
  return container;
}

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("SettingsModal", () => {
  beforeEach(() => {
    modalState.settingsOpen = true;
    modalState.settingsTab = null;
    modalState.closeSettings.mockClear();
  });

  afterEach(() => {
    if (mounted) {
      act(() => mounted?.root.unmount());
      mounted.container.remove();
      mounted = null;
    }
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("uses the dashboard header and a simplified nine-item sidebar", () => {
    renderModal();

    const header = document.querySelector("[data-settings-header]")!;
    expect(header).toBeTruthy();
    const h1 = header.querySelector("h1")!;
    expect(h1.textContent).toBe("Lecture");
    expect(h1.className).toContain("text-[29px]");
    expect(h1.className).toContain("font-[650]");
    expect(header.textContent).toContain("File d'attente, clics et sortie audio.");
    expect(
      header.querySelector<HTMLButtonElement>('button[aria-label="Fermer"]'),
    ).toBeTruthy();

    const groups = [...document.querySelectorAll("[data-settings-group]")];
    expect(groups.map((group) => group.getAttribute("data-settings-group"))).toEqual([
      "player",
      "interface",
      "integrations",
      "application",
    ]);
    const groupLabels = groups.map(
      (group) => group.querySelector("p")?.textContent,
    );
    expect(groupLabels).toEqual([
      "Lecteur",
      "Interface",
      "Intégrations",
      "Application",
    ]);
    expect(groupLabels.filter((label) => label === "Interface")).toHaveLength(1);

    const ids = [...document.querySelectorAll("[data-settings-nav-item]")].map(
      (item) => item.getAttribute("data-settings-nav-item"),
    );
    expect(ids).toEqual([
      "Playback",
      "Shortcuts",
      "Appearance",
      "Overlay",
      "Connections",
      "Social",
      "Storage",
      "Listening",
      "About",
    ]);
    expect(
      document.querySelector('[data-settings-tab-content="Playback"]'),
    ).toBeTruthy();
  });

  it("switches tabs and routes search hits, including setting rows, to their tab", () => {
    renderModal();

    const shortcuts = document.querySelector<HTMLButtonElement>(
      '[data-settings-nav-item="Shortcuts"]',
    )!;
    act(() => shortcuts.click());
    expect(
      document.querySelector("[data-settings-header] h1")?.textContent,
    ).toBe("Raccourcis");
    expect(
      document.querySelector('[data-settings-tab-content="Shortcuts"]'),
    ).toBeTruthy();

    const search = document.querySelector<HTMLInputElement>(
      'input[aria-label="Rechercher des paramètres…"]',
    )!;
    expect(search.className).not.toContain("undefined");
    setInputValue(search, "vider");

    const visibleIds = [
      ...document.querySelectorAll("[data-settings-nav-item]"),
    ].map((item) => item.getAttribute("data-settings-nav-item"));
    expect(visibleIds).toEqual(["Storage"]);
    expect(
      document.querySelector("[data-settings-header] h1")?.textContent,
    ).toBe("Stockage");
    expect(
      document.querySelector('[data-settings-tab-content="Storage"]'),
    ).toBeTruthy();
  });

  it("routes integration searches to Connections with the matching service", () => {
    renderModal();

    const search = document.querySelector<HTMLInputElement>(
      'input[aria-label="Rechercher des paramètres…"]',
    )!;
    setInputValue(search, "spotify");

    const visibleIds = [
      ...document.querySelectorAll("[data-settings-nav-item]"),
    ].map((item) => item.getAttribute("data-settings-nav-item"));
    expect(visibleIds).toEqual(["Connections"]);
    expect(
      document.querySelector("[data-settings-header] h1")?.textContent,
    ).toBe("Connexions");
    const content = document.querySelector(
      '[data-settings-tab-content="Connections"]',
    );
    expect(content).toBeTruthy();
    expect(content?.getAttribute("data-service")).toBe("Spotify");
  });

  it("keeps legacy integration deep links working through Connections", () => {
    modalState.settingsTab = "AppleMusic";
    renderModal();

    expect(
      document.querySelector("[data-settings-header] h1")?.textContent,
    ).toBe("Connexions");
    expect(
      document
        .querySelector('[data-settings-tab-content="Connections"]')
        ?.getAttribute("data-service"),
    ).toBe("AppleMusic");
  });

  it("closes from the dashboard header button", () => {
    renderModal();
    const close = document.querySelector<HTMLButtonElement>(
      '[data-settings-header] button[aria-label="Fermer"]',
    )!;
    act(() => close.click());
    expect(modalState.closeSettings).toHaveBeenCalledTimes(1);
  });
});
