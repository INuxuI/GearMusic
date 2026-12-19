// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const dictionary: Record<string, string> = {
  "common.sidebar.home": "Accueil",
  "common.sidebar.search": "Rechercher",
  "common.sidebar.library": "Bibliothèque",
  "common.sidebar.friends": "Amis",
  "common.sidebar.settings": "Paramètres",
  "common.sidebar.playlists": "Tes playlists",
  "common.sidebar.new_playlist": "Nouvelle playlist",
  "common.sidebar.collapse": "Réduire la barre latérale",
  "common.sidebar.expand": "Épingler la barre latérale",
  "common.sidebar.local_session": "Session locale",
  "common.playlist_kind": "Playlist",
  "common.pin_to_sidebar": "Épingler la playlist",
  "common.unpin_from_sidebar": "Désépingler la playlist",
  "library.liked_songs": "Titres aimés",
  "listenTogether.title": "Écouter entre potes",
  "listenTogether.sidebarSubtitle": "Salon partagé en direct",
};

vi.mock("@/languages", () => ({
  useTranslation: () => ({
    t: (key: string, vars?: Record<string, string | number>) => {
      if (key === "common.plays" && typeof vars?.count === "number") {
        return `${vars.count} écoutes`;
      }
      return dictionary[key] ?? key;
    },
  }),
}));

vi.mock("@/features/covers/ui/CoverImage", () => ({
  default: ({ src, alt }: { src?: string; alt?: string }) => (
    <img src={src} alt={alt} />
  ),
}));

vi.mock("@/features/library/ui/PlaylistCard", () => ({
  CoverCollage: ({ title }: { title: string }) => <span>{title}</span>,
}));

vi.mock("@/features/library/lib/playlistLinks", () => ({
  resolvePlaylistHref: (id: string, fallback?: string) =>
    fallback ?? `/library/playlist?id=${encodeURIComponent(id)}`,
  localPlaylistHref: (id: string) =>
    `/library/playlist?id=${encodeURIComponent(id)}`,
}));

vi.mock("@/features/library/hooks/useYoutubeLibraryItems", () => ({
  getCachedYoutubePlaylists: () => [
    { id: "yt1", title: "YT List", thumbnailUrl: "yt.jpg" },
  ],
}));
vi.mock("@/features/library/hooks/useSpotifyLibraryItems", () => ({
  getCachedSpotifyPlaylists: () => [
    { id: "sp1", title: "SP List", imageUrl: "sp.jpg" },
  ],
}));
vi.mock("@/features/library/hooks/useAppleMusicLibraryItems", () => ({
  getCachedAppleMusicPlaylists: () => [
    { id: "am1", title: "AM List", imageUrl: "am.jpg" },
  ],
}));

import Sidebar, { type SidebarProps } from "./Sidebar";
import { useListeningStatsStore } from "@/features/stats/store/listeningStatsStore";
import { useModalStore } from "@/features/library/store/modalStore";
import {
  toPinnedPlaylist,
  usePinnedPlaylistsStore,
} from "@/features/library/store/pinnedPlaylistsStore";
import { useHiddenPlaylistsStore } from "@/features/library/store/hiddenPlaylistsStore";
import { useLocalProfile } from "@/features/profile/store/localProfileStore";

const statsPlaylists = {
  "playlist:p2": {
    id: "playlist:p2",
    title: "COOKED",
    coverUrl: "p3.jpg",
    listenedMs: 1000,
    plays: 96,
    lastPlayedAt: 100,
  },
  "playlist:p1": {
    id: "playlist:p1",
    title: "Cherche pas c'est un gigantesque bordel",
    coverUrl: "p1.jpg",
    listenedMs: 2000,
    plays: 333,
    lastPlayedAt: 200,
  },
  "playlist:LM": {
    id: "playlist:LM",
    title: "Liked Music",
    coverUrl: "lm.jpg",
    listenedMs: 9000,
    plays: 386,
    lastPlayedAt: 300,
  },
  "context:direct": {
    id: "context:direct",
    title: "Direct",
    coverUrl: "",
    listenedMs: 3000,
    plays: 5,
    lastPlayedAt: 900,
  },
};

const likedMusicPin = {
  id: "LM",
  title: "Liked Music",
  coverUrl: "lm.jpg",
  coverUrls: ["lm.jpg"],
  href: "/collection?type=playlist&id=LM",
  pinnedAt: 1,
};

function playlistLinks(container: HTMLElement) {
  return [...container.querySelectorAll(".gm-playlist-list a")];
}

let mounted: { container: HTMLDivElement; root: Root } | null = null;

function renderSidebar(props: Partial<SidebarProps> = {}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      <MemoryRouter>
        <Sidebar
          searchOpen={false}
          onSearchToggle={() => {}}
          collapsed={false}
          onToggleCollapsed={() => {}}
          {...props}
        />
      </MemoryRouter>,
    );
  });
  mounted = { container, root };
  return container;
}

describe("Sidebar", () => {
  beforeEach(() => {
    localStorage.clear();
    useListeningStatsStore.setState({
      playlists: statsPlaylists,
      tracks: {},
    });
    usePinnedPlaylistsStore.setState({ items: [] });
    useHiddenPlaylistsStore.setState({ hidden: [] });
    useLocalProfile.setState({ nickname: "MOGGED" });
    useModalStore.setState({
      searchOpen: false,
      settingsOpen: false,
      createPlaylistOpen: false,
      listenTogetherOpen: false,
    });
  });

  afterEach(() => {
    if (mounted) {
      act(() => mounted?.root.unmount());
      mounted.container.remove();
      mounted = null;
    }
  });

  it("shows brand, labelled navigation and the profile block", () => {
    const container = renderSidebar();
    expect(container.textContent).toContain("GearMusic");
    expect(container.textContent).toContain("Accueil");
    expect(container.textContent).toContain("Rechercher");
    expect(container.textContent).toContain("Bibliothèque");
    expect(container.textContent).toContain("MOGGED");
    expect(container.textContent).toContain("Session locale");
  });

  it("lists only pinned playlists, ignoring stats and cached providers", () => {
    usePinnedPlaylistsStore.setState({
      items: [
        {
          id: "p1",
          title: "Cherche pas c'est un gigantesque bordel",
          coverUrl: "p1.jpg",
          coverUrls: ["p1.jpg"],
          href: "/library/playlist?id=p1",
          pinnedAt: 2,
        },
        likedMusicPin,
      ],
    });
    const container = renderSidebar();
    expect(container.textContent).toContain("Tes playlists");

    const links = playlistLinks(container);
    expect(links.map((a) => a.getAttribute("aria-label"))).toEqual([
      "Cherche pas c'est un gigantesque bordel",
      "Liked Music",
    ]);
    expect(links[0].textContent).toContain("Playlist");
    expect(links[1].textContent).toContain("Titres aimés");
    expect(container.textContent).not.toContain("COOKED");
    expect(container.textContent).not.toContain("YT List");
    expect(container.textContent).not.toContain("SP List");
    expect(container.textContent).not.toContain("AM List");
  });

  it("pinning one playlist only adds that playlist to the sidebar", () => {
    const container = renderSidebar();
    expect(playlistLinks(container)).toHaveLength(0);

    act(() => {
      usePinnedPlaylistsStore.getState().pin(
        toPinnedPlaylist({
          id: "p2",
          title: "COOKED",
          coverUrl: "p3.jpg",
          href: "/library/playlist?id=p2",
        }),
      );
    });
    expect(
      playlistLinks(container).map((a) => a.getAttribute("aria-label")),
    ).toEqual(["COOKED"]);

    act(() => {
      usePinnedPlaylistsStore.getState().pin(
        toPinnedPlaylist({
          id: "LM",
          title: "Liked Music",
          coverUrl: "lm.jpg",
          href: "/collection?type=playlist&id=LM",
        }),
      );
    });
    expect(
      playlistLinks(container).map((a) => a.getAttribute("aria-label")),
    ).toEqual(["COOKED", "Liked Music"]);
  });

  it("opens the create playlist modal from the + button", () => {
    const container = renderSidebar();
    const plus = container.querySelector(
      'button[aria-label="Nouvelle playlist"]',
    ) as HTMLButtonElement | null;
    expect(plus).not.toBeNull();
    act(() => plus!.click());
    expect(useModalStore.getState().createPlaylistOpen).toBe(true);
  });

  it("opens listen together from the footer card and settings from the gear", () => {
    const container = renderSidebar();
    const listen = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Écouter entre potes"),
    );
    expect(listen).toBeTruthy();
    act(() => listen!.click());
    expect(useModalStore.getState().listenTogetherOpen).toBe(true);

    const gear = container.querySelector(
      'button[aria-label="Paramètres"]',
    ) as HTMLButtonElement | null;
    expect(gear).not.toBeNull();
    act(() => gear!.click());
    expect(useModalStore.getState().settingsOpen).toBe(true);
  });

  it("offers the collapse toggle and search trigger", () => {
    const onToggleCollapsed = vi.fn();
    const onSearchToggle = vi.fn();
    const container = renderSidebar({ onToggleCollapsed, onSearchToggle });

    const collapse = container.querySelector(
      'button[aria-label="Réduire la barre latérale"]',
    ) as HTMLButtonElement | null;
    expect(collapse).not.toBeNull();
    act(() => collapse!.click());
    expect(onToggleCollapsed).toHaveBeenCalledTimes(1);

    const search = container.querySelector(
      'button[aria-label="Rechercher"]',
    ) as HTMLButtonElement | null;
    expect(search).not.toBeNull();
    act(() => search!.click());
    expect(onSearchToggle).toHaveBeenCalledTimes(1);
  });

  it("switches the toggle label to pin when collapsed", () => {
    usePinnedPlaylistsStore.setState({ items: [likedMusicPin] });
    const container = renderSidebar({ collapsed: true });
    const toggle = container.querySelector(
      'button[aria-label="Épingler la barre latérale"]',
    );
    expect(toggle).not.toBeNull();
    expect(container.textContent).toContain("Liked Music");
  });

  it("adds an extended mouse hit zone outside the clipped body when collapsed", () => {
    const container = renderSidebar({ collapsed: true });
    const rail = container.querySelector(".gm-sidebar") as HTMLElement;
    const hitZone = rail.querySelector(
      '[data-sidebar-hit-zone="true"]',
    ) as HTMLElement | null;

    expect(hitZone).not.toBeNull();
    expect(hitZone?.className).toContain("left-full");
    expect(hitZone?.className).toContain("w-4");
    // The hit zone must not be clipped by the sidebar's overflow-hidden.
    expect(rail.className).not.toContain("overflow-hidden");
    expect(rail.firstElementChild).toBe(hitZone);
    expect((rail.children[1] as HTMLElement).className).toContain(
      "overflow-hidden",
    );
  });

  it("does not add the extended hit zone when the sidebar is expanded", () => {
    const container = renderSidebar({ collapsed: false });
    expect(container.querySelector('[data-sidebar-hit-zone]')).toBeNull();
  });

  it("releases link focus after a pointer click so the collapsed rail folds back on mouse leave", () => {
    usePinnedPlaylistsStore.setState({ items: [likedMusicPin] });
    const container = renderSidebar({ collapsed: true });
    const link = container.querySelector(
      'a[href="/collection?type=playlist&id=LM"]',
    ) as HTMLAnchorElement;
    expect(link).not.toBeNull();

    link.focus();
    act(() => {
      link.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          detail: 1,
          button: 0,
        }),
      );
    });
    expect(document.activeElement).not.toBe(link);
  });

  it("keeps keyboard focus on links so focus-within still expands the rail", () => {
    usePinnedPlaylistsStore.setState({ items: [likedMusicPin] });
    const container = renderSidebar({ collapsed: true });
    const link = container.querySelector(
      'a[href="/collection?type=playlist&id=LM"]',
    ) as HTMLAnchorElement;

    link.focus();
    act(() => {
      link.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          detail: 0,
        }),
      );
    });
    expect(document.activeElement).toBe(link);
  });

  it("unpins a pinned playlist that also appears in the listening stats", async () => {
    usePinnedPlaylistsStore.setState({
      items: [
        {
          id: "p1",
          title: "Cherche pas c'est un gigantesque bordel",
          coverUrl: "p1.jpg",
          coverUrls: ["p1.jpg"],
          href: "/library/playlist?id=p1",
          pinnedAt: 1,
        },
      ],
    });
    const container = renderSidebar();
    const link = container.querySelector(
      'a[href="/library/playlist?id=p1"]',
    ) as HTMLAnchorElement;
    expect(link).not.toBeNull();

    const event = new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      clientX: 30,
      clientY: 40,
    });
    act(() => link.dispatchEvent(event));
    expect(event.defaultPrevented).toBe(true);

    const menu = document.querySelector("[data-dropdown-menu]");
    expect(menu).not.toBeNull();
    const unpin = [...menu!.querySelectorAll("button")].find((button) =>
      button.textContent?.includes("Désépingler la playlist"),
    );
    expect(unpin).toBeTruthy();
    await act(async () => {
      unpin!.click();
      await Promise.resolve();
    });
    expect(usePinnedPlaylistsStore.getState().items).toEqual([]);
    expect(
      playlistLinks(container).some(
        (a) => a.getAttribute("href") === "/library/playlist?id=p1",
      ),
    ).toBe(false);
  });

  it("shows a playlist pinned from elsewhere and removes it when unpinned", () => {
    const container = renderSidebar();
    expect(
      container.querySelector('a[href="/library/playlist?id=p1"]'),
    ).toBeNull();

    act(() => {
      usePinnedPlaylistsStore.getState().pin(
        toPinnedPlaylist({
          id: "p1",
          title: "Cherche pas c'est un gigantesque bordel",
          coverUrl: "p1.jpg",
          href: "/library/playlist?id=p1",
        }),
      );
    });

    expect(
      container.querySelector('a[href="/library/playlist?id=p1"]'),
    ).not.toBeNull();

    act(() => {
      usePinnedPlaylistsStore.getState().unpin("p1");
    });

    // The playlist is still in the listening stats, but stays out of the sidebar.
    expect(
      container.querySelector('a[href="/library/playlist?id=p1"]'),
    ).toBeNull();
  });

  it("unpins a pinned-only playlist with a full mousedown + click from the context menu", async () => {
    usePinnedPlaylistsStore.setState({
      items: [
        {
          id: "pinned-only",
          title: "Pinned only",
          coverUrl: "",
          coverUrls: [],
          href: "/library/playlist?id=pinned-only",
          pinnedAt: 1,
        },
      ],
    });
    const container = renderSidebar({ collapsed: true });
    const rail = container.querySelector(".gm-sidebar") as HTMLElement;
    const link = container.querySelector(
      'a[href="/library/playlist?id=pinned-only"]',
    ) as HTMLAnchorElement;
    expect(link).not.toBeNull();

    act(() => {
      link.dispatchEvent(
        new MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          clientX: 30,
          clientY: 40,
        }),
      );
    });
    const menu = document.querySelector("[data-dropdown-menu]");
    expect(menu).not.toBeNull();
    expect(rail.getAttribute("data-rail-open")).toBe("true");
    const unpin = [...menu!.querySelectorAll("button")].find((button) =>
      button.textContent?.includes("Désépingler la playlist"),
    ) as HTMLButtonElement | undefined;
    expect(unpin).toBeTruthy();

    await act(async () => {
      unpin!.dispatchEvent(
        new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }),
      );
      unpin!.dispatchEvent(
        new MouseEvent("mouseup", { bubbles: true, cancelable: true, button: 0 }),
      );
      unpin!.click();
      await Promise.resolve();
    });

    expect(usePinnedPlaylistsStore.getState().items).toEqual([]);
    expect(rail.getAttribute("data-rail-open")).toBeNull();
    expect(
      container.querySelector('a[href="/library/playlist?id=pinned-only"]'),
    ).toBeNull();
  });

  it("keeps the collapsed rail expanded while its context menu is open", async () => {
    usePinnedPlaylistsStore.setState({
      items: [
        {
          id: "pinned-only",
          title: "Pinned only",
          coverUrl: "",
          coverUrls: [],
          href: "/library/playlist?id=pinned-only",
          pinnedAt: 1,
        },
      ],
    });
    const container = renderSidebar({ collapsed: true });
    const rail = container.querySelector(".gm-sidebar") as HTMLElement;
    const link = container.querySelector(
      'a[href="/library/playlist?id=pinned-only"]',
    ) as HTMLAnchorElement;

    act(() => {
      link.dispatchEvent(
        new MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          clientX: 30,
          clientY: 40,
        }),
      );
    });
    expect(rail.getAttribute("data-rail-open")).toBe("true");

    // Escape closes the menu and releases the rail.
    await act(async () => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
      await Promise.resolve();
    });
    expect(rail.getAttribute("data-rail-open")).toBeNull();
  });

});
