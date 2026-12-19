// @vitest-environment jsdom
import React, { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const dict: Record<string, string> = {
  "settings.tabs.connections": "Connexions",
  "settings.tabs.youtube": "YouTube",
  "settings.tabs.spotify": "Spotify",
  "settings.tabs.apple_music": "Apple Music",
  "settings.tabs.discord": "Discord RPC",
};

vi.mock("@/languages", () => ({
  useTranslation: () => ({
    t: (key: string) => dict[key] ?? key,
  }),
}));

vi.mock("./YoutubeTab", () => ({
  YoutubeTab: ({ searchQuery }: { searchQuery?: string }) => (
    <div data-tab="Youtube">YouTube {searchQuery}</div>
  ),
}));
vi.mock("./SpotifyTab", () => ({
  SpotifyTab: ({ searchQuery }: { searchQuery?: string }) => (
    <div data-tab="Spotify">Spotify {searchQuery}</div>
  ),
}));
vi.mock("./AppleMusicTab", () => ({
  AppleMusicTab: ({ searchQuery }: { searchQuery?: string }) => (
    <div data-tab="AppleMusic">Apple Music {searchQuery}</div>
  ),
}));
vi.mock("./DiscordTab", () => ({
  DiscordTab: ({ searchQuery }: { searchQuery?: string }) => (
    <div data-tab="Discord">Discord {searchQuery}</div>
  ),
}));

import {
  ConnectionsTab,
  type ConnectionService,
} from "./ConnectionsTab";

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

function Harness({ searchQuery }: { searchQuery?: string }) {
  const [service, setService] = useState<ConnectionService>("Youtube");
  return (
    <ConnectionsTab
      searchQuery={searchQuery}
      service={service}
      onServiceChange={setService}
    />
  );
}

describe("ConnectionsTab", () => {
  afterEach(() => {
    if (mounted) {
      act(() => mounted?.root.unmount());
      mounted.container.remove();
      mounted = null;
    }
    vi.restoreAllMocks();
  });

  it("shows YouTube by default and switches service from the segmented control", () => {
    const container = render(<Harness searchQuery="sync" />);
    expect(container.querySelector('[data-tab="Youtube"]')).toBeTruthy();
    expect(container.querySelector('[data-tab="Youtube"]')?.textContent).toBe(
      "YouTube sync",
    );

    const spotify = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Spotify",
    )!;
    expect(spotify).toBeTruthy();
    act(() => spotify.click());

    expect(container.querySelector('[data-tab="Spotify"]')).toBeTruthy();
    expect(container.querySelector('[data-tab="Youtube"]')).toBeNull();
    expect(container.querySelector('[data-tab="Spotify"]')?.textContent).toBe(
      "Spotify sync",
    );
    expect(spotify.getAttribute("aria-pressed")).toBe("true");
  });

  it("renders the requested service from the parent", () => {
    const container = render(
      <ConnectionsTab service="Discord" onServiceChange={vi.fn()} />,
    );
    expect(container.querySelector('[data-tab="Discord"]')).toBeTruthy();
    expect(container.querySelector('[data-tab="Youtube"]')).toBeNull();
  });
});
