// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

if (typeof globalThis.ResizeObserver === "undefined") {
  (globalThis as any).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

vi.mock("@/features/artist/lib/artistResolver", () => ({
  cachedArtistIdByName: () => undefined,
  isArtistId: (id: string | undefined) => Boolean(id && id !== "unknown"),
  resolveArtistIdByName: async () => "resolved-artist",
}));

const player = vi.hoisted(() => ({
  engine: {
    playTrack: vi.fn().mockResolvedValue(undefined),
    togglePlayPause: vi.fn(),
    addToQueue: vi.fn(),
    seek: vi.fn(),
  },
  state: {
    currentTrack: null as any,
    positionMs: 0,
    durationMs: 0,
    status: "idle" as string,
    queue: [] as any[],
    currentIndex: -1,
  },
}));

const toggleLike = vi.hoisted(() => vi.fn(() => true));
const songMenu = vi.hoisted(() => ({
  playNext: vi.fn(),
  like: vi.fn(),
}));

vi.mock("framer-motion", () => {
  const cache: Record<string, any> = {};
  return {
    AnimatePresence: ({ children }: any) => <>{children}</>,
    motion: new Proxy(
      {},
      {
        get: (_target, prop: string) => {
          if (!cache[prop]) {
            cache[prop] = React.forwardRef(
              ({ children, ...props }: any, ref: any) => {
                const clean = { ...props };
                for (const key of [
                  "initial",
                  "animate",
                  "exit",
                  "transition",
                  "layoutId",
                ])
                  delete clean[key];
                return React.createElement(prop, { ref, ...clean }, children);
              },
            );
          }
          return cache[prop];
        },
      },
    ),
  };
});

vi.mock("@/features/player", () => ({
  playerEngine: player.engine,
  usePlayerState: () => player.state,
}));

vi.mock("@/features/player/hooks/useSongMenuItems", () => ({
  useSongMenuItems: (ctx: { id?: string; title: string; artists: string }) => [
    {
      id: "play-next",
      label: "Lire ensuite",
      onClick: () =>
        songMenu.playNext({
          id: ctx.id,
          title: ctx.title,
          artists: ctx.artists,
        }),
    },
    {
      id: "like-track",
      label: "J'aime",
      onClick: () => songMenu.like(ctx.id),
    },
  ],
}));

vi.mock("@/features/library/hooks", () => ({
  useIsTrackLiked: () => false,
  useToggleTrackLike: () => toggleLike,
}));

vi.mock("@/features/covers/ui/CoverImage", () => ({
  default: ({ src, alt }: { src?: string; alt?: string }) => (
    <img src={src} alt={alt} />
  ),
}));

vi.mock("@/features/library/hooks/useYoutubeLibraryItems", () => ({
  getCachedYoutubePlaylists: () => [],
}));
vi.mock("@/features/library/hooks/useSpotifyLibraryItems", () => ({
  getCachedSpotifyPlaylists: () => [],
}));
vi.mock("@/features/library/hooks/useAppleMusicLibraryItems", () => ({
  getCachedAppleMusicPlaylists: () => [],
}));

vi.mock("@/features/library/lib/playlistLinks", () => ({
  resolvePlaylistHref: (id: string, fallback?: string) =>
    fallback ?? `/library/playlist?id=${encodeURIComponent(id)}`,
  localPlaylistHref: (id: string) =>
    `/library/playlist?id=${encodeURIComponent(id)}`,
}));

vi.mock("@/shared/lib", () => ({
  cn: (...parts: unknown[]) =>
    parts
      .flat()
      .filter((part) => typeof part === "string" && part)
      .join(" "),
  usePageBackdrop: () => {},
}));

const dict: Record<string, string> = {
  "home.goodMorning": "Bonjour",
  "home.goodAfternoon": "Bon après-midi",
  "home.goodEvening": "Bonsoir",
  "home.goodNight": "Bonne nuit",
  "home.dashboardSubtitle": "Ton son du moment.",
  "home.jumpBackIn": "Reprendre l'écoute",
  "home.nowPlaying": "En cours de lecture",
  "home.resume": "Reprendre",
  "home.upNext": "À suivre",
  "home.open_queue": "Ouvrir la file",
  "home.recentlyListened": "Récemment écoutés",
  "home.yourTopTracks": "Tes plus écoutés",
  "home.period_7d": "7 jours",
  "home.period_30d": "30 jours",
  "home.period_all": "Tout",
  "home.top_empty_7d": "Aucune écoute ces 7 derniers jours",
  "home.top_empty_30d": "Aucune écoute ces 30 derniers jours",
  "home.top_empty_all": "Aucune écoute enregistrée pour l'instant",
  "home.yourPlaylists": "Tes playlists",
  "common.see_all": "Tout voir",
  "common.manage": "Gérer",
  "common.play": "Lire",
  "common.pause": "Pause",
  "common.like": "J'aime",
  "common.unlike": "Je n'aime plus",
  "common.add_to_queue": "Ajouter à la file d'attente",
  "common.pin_to_sidebar": "Épingler à la barre latérale",
  "common.unpin_from_sidebar": "Désépingler de la barre latérale",
  "common.remove_from_library": "Retirer de la bibliothèque",
  "common.playlist_kind": "Playlist",
  "library.liked_songs": "Titres aimés",
  "player.queue_empty": "La file d'attente est vide",
};

vi.mock("@/languages", () => ({
  useTranslation: () => ({
    t: (key: string, vars?: Record<string, string | number>) => {
      if (key === "common.plays" && typeof vars?.count === "number") {
        return `${vars.count} écoutes`;
      }
      if (key === "home.stat_listening_time") {
        return `${vars?.value} d'écoute`;
      }
      return dict[key] ?? key;
    },
  }),
}));

import { LocalHomePage } from "./LocalHomePage";
import { useListeningStatsStore } from "@/features/stats/store/listeningStatsStore";
import { usePinnedPlaylistsStore } from "@/features/library/store/pinnedPlaylistsStore";
import { useHiddenPlaylistsStore } from "@/features/library/store/hiddenPlaylistsStore";
import { useLocalProfile } from "@/features/profile/store/localProfileStore";
import { useQueueDrawerStore } from "@/features/player/store/queueDrawerStore";
import { useModalStore } from "@/features/library/store/modalStore";

function dayKeyOffset(offset: number): string {
  const date = new Date();
  date.setDate(date.getDate() - offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

const tracks = {
  t1: {
    id: "t1",
    title: "Recente",
    artist: "Artiste Un",
    coverUrl: "t1.jpg",
    listenedMs: 9000,
    plays: 5,
    durationMs: 180_000,
    lastPlayedAt: 500,
  },
  t2: {
    id: "t2",
    title: "Old",
    artist: "Artiste Deux",
    coverUrl: "t2.jpg",
    listenedMs: 20_000,
    plays: 12,
    durationMs: 170_000,
    lastPlayedAt: 100,
  },
  t3: {
    id: "t3",
    title: "Thirty",
    artist: "Artiste Trois",
    coverUrl: "t3.jpg",
    listenedMs: 7000,
    plays: 3,
    durationMs: 200_000,
    lastPlayedAt: 300,
  },
  t4: {
    id: "t4",
    title: "Seven",
    artist: "Artiste Quatre",
    coverUrl: "t4.jpg",
    listenedMs: 25_000,
    plays: 2,
    durationMs: 150_000,
    lastPlayedAt: 400,
  },
};

const trackDaily = {
  t1: { [dayKeyOffset(0)]: 2, [dayKeyOffset(20)]: 3 },
  t2: { [dayKeyOffset(0)]: 1, [dayKeyOffset(20)]: 7 },
  t3: { [dayKeyOffset(25)]: 4 },
  t4: { [dayKeyOffset(2)]: 1 },
};

let mounted: { container: HTMLDivElement; root: Root } | null = null;

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{location.pathname + location.search}</div>;
}

function renderHome() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      <MemoryRouter>
        <LocalHomePage />
        <LocationProbe />
      </MemoryRouter>,
    );
  });
  mounted = { container, root };
  return container;
}

async function clickArtist(element: Element) {
  await act(async () => {
    element.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

function topTrackIds(container: HTMLElement): string[] {
  return [...container.querySelectorAll("[data-top-track]")].map(
    (el) => el.getAttribute("data-top-track") ?? "",
  );
}

function clickButtonByText(container: HTMLElement, text: string) {
  const button = [...container.querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === text,
  );
  expect(button, `button "${text}"`).toBeTruthy();
  act(() => button!.click());
}

function openContextMenu(target: Element): MouseEvent {
  const event = new MouseEvent("contextmenu", {
    bubbles: true,
    cancelable: true,
    clientX: 40,
    clientY: 60,
  });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

function menuItem(text: string): HTMLButtonElement {
  const menu = document.querySelector("[data-dropdown-menu]");
  expect(menu, "dropdown menu").not.toBeNull();
  const button = [...menu!.querySelectorAll("button")].find((b) =>
    b.textContent?.includes(text),
  );
  expect(button, `menu item "${text}"`).toBeTruthy();
  return button as HTMLButtonElement;
}

describe("LocalHomePage dashboard", () => {
  beforeEach(() => {
    localStorage.clear();
    player.engine.playTrack.mockClear();
    player.engine.togglePlayPause.mockClear();
    player.engine.addToQueue.mockClear();
    player.engine.seek.mockClear();
    toggleLike.mockClear();
    songMenu.playNext.mockClear();
    songMenu.like.mockClear();
    Object.assign(player.state, {
      currentTrack: null,
      positionMs: 0,
      durationMs: 0,
      status: "idle",
      queue: [],
      currentIndex: -1,
    });
    useListeningStatsStore.setState({
      tracks,
      trackDaily,
      playlists: {},
      totalMs: 37 * 3_600_000,
      totalPlays: 1205,
    });
    usePinnedPlaylistsStore.setState({ items: [] });
    useHiddenPlaylistsStore.setState({ hidden: [] });
    useLocalProfile.setState({ nickname: "MOGGED" });
    useQueueDrawerStore.setState({ open: false });
  });

  afterEach(() => {
    if (mounted) {
      act(() => mounted?.root.unmount());
      mounted.container.remove();
      mounted = null;
    }
    vi.restoreAllMocks();
  });

  it("renders the greeting, listening chips and all dashboard sections", () => {
    const container = renderHome();
    const text = container.textContent ?? "";
    expect(text).toContain("MOGGED");
    expect(text).toContain("37 h d'écoute");
    expect(text).toContain("1205 écoutes");
    expect(text).toContain("Récemment écoutés");
    expect(text).toContain("Tes plus écoutés");
    expect(text).toContain("Tes playlists");
    expect(text).toContain("Reprendre l'écoute");
    expect(text).toContain("Recente");
    expect(container.querySelectorAll("[data-recent-track]").length).toBe(4);
    expect(
      container.querySelector('a[href="/library"]')?.textContent,
    ).toContain("Tout voir");
  });

  it("pairs top tracks and playlists side by side from the lg breakpoint", () => {
    const container = renderHome();
    const section = container
      .querySelector("[data-top-track]")
      ?.closest("section");
    expect(section?.className).toContain("lg:grid-cols-[1.52fr_1fr]");
    expect(section?.className).not.toContain("xl:grid-cols-[1.52fr_1fr]");
  });

  it("opens the artist page from dashboard artist names without starting playback", async () => {
    const current = {
      id: "cur",
      title: "Current Song",
      artists: "Artist X",
      artistId: "UC-ARTIST-X",
      artistList: [{ id: "UC-ARTIST-X", name: "Artist X" }],
      coverUrl: "cur.jpg",
      durationMs: 180_000,
      playCount: 0,
    };
    Object.assign(player.state, {
      currentTrack: current,
      positionMs: 60_000,
      durationMs: 180_000,
      status: "playing",
      queue: [current],
      currentIndex: 0,
    });
    const container = renderHome();
    const location = () =>
      container.querySelector('[data-testid="location"]')?.textContent;

    const heroArtist = container.querySelector(
      '[data-hero-player] [role="button"]',
    ) as HTMLElement | null;
    expect(heroArtist?.textContent).toBe("Artist X");
    await clickArtist(heroArtist!);
    expect(location()).toBe("/artist?id=UC-ARTIST-X");

    const topArtist = container.querySelector(
      '[data-top-track="t1"] [role="button"]',
    ) as HTMLElement | null;
    expect(topArtist?.textContent).toBe("Artiste Un");
    await clickArtist(topArtist!);
    expect(location()).toBe("/artist?id=resolved-artist");

    const recentArtist = container.querySelector(
      '[data-recent-track="t2"] [role="button"]',
    ) as HTMLElement | null;
    expect(recentArtist?.textContent).toBe("Artiste Deux");
    await clickArtist(recentArtist!);
    expect(location()).toBe("/artist?id=resolved-artist");
    expect(player.engine.playTrack).not.toHaveBeenCalled();
  });

  it("follows the live player in the hero and wires its actions", () => {
    const current = {
      id: "cur",
      title: "Current Song",
      artists: "Artist X",
      coverUrl: "cur.jpg",
      durationMs: 180_000,
      playCount: 0,
    };
    const next2 = {
      id: "q2",
      title: "Next Two",
      artists: "Artist Y",
      coverUrl: "q2.jpg",
      durationMs: 200_000,
      playCount: 0,
    };
    const next3 = {
      id: "q3",
      title: "Next Three",
      artists: "Artist Z",
      coverUrl: "q3.jpg",
      durationMs: 210_000,
      playCount: 0,
    };
    Object.assign(player.state, {
      currentTrack: current,
      positionMs: 60_000,
      durationMs: 180_000,
      status: "playing",
      queue: [current, next2, next3],
      currentIndex: 0,
    });

    const container = renderHome();
    const text = container.textContent ?? "";
    expect(text).toContain("Current Song");
    expect(text).toContain("Artist X");
    expect(text).toContain("En cours de lecture");
    expect(text).toContain("1:00");
    expect(text).toContain("3:00");
    expect(text).toContain("Next Two");
    expect(text).toContain("Next Three");

    const pause = container.querySelector(
      'button[aria-label="Pause"]',
    ) as HTMLButtonElement | null;
    expect(pause).not.toBeNull();
    act(() => pause!.click());
    expect(player.engine.togglePlayPause).toHaveBeenCalledTimes(1);

    const queueBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Ouvrir la file"),
    );
    expect(queueBtn).toBeTruthy();
    act(() => queueBtn!.click());
    expect(useQueueDrawerStore.getState().open).toBe(true);

    const addQueue = container.querySelector(
      'button[aria-label="Ajouter à la file d\'attente"]',
    ) as HTMLButtonElement | null;
    expect(addQueue).not.toBeNull();
    act(() => addQueue!.click());
    expect(player.engine.addToQueue).toHaveBeenCalledWith(current);

    const like = container.querySelector(
      'button[aria-label="J\'aime"]',
    ) as HTMLButtonElement | null;
    expect(like).not.toBeNull();
    act(() => like!.click());
    expect(toggleLike).toHaveBeenCalledWith(current);
  });

  it("starts the most recent track from the fallback hero", () => {
    const container = renderHome();
    const resume = container.querySelector(
      'button[aria-label="Reprendre"]',
    ) as HTMLButtonElement | null;
    expect(resume).not.toBeNull();
    act(() => resume!.click());
    expect(player.engine.playTrack).toHaveBeenCalledTimes(1);
    const [track] = player.engine.playTrack.mock.calls[0];
    expect(track.id).toBe("t1");
  });

  it("filters top tracks by 7 days, 30 days and all time, then plays a row", () => {
    const container = renderHome();
    expect(topTrackIds(container)).toEqual(["t1", "t4", "t2"]);
    const firstRow = container.querySelector('[data-top-track="t1"]')!;
    expect(firstRow.textContent).toContain("2 écoutes");
    expect(firstRow.textContent).toContain("3:00");

    clickButtonByText(container, "30 jours");
    expect(topTrackIds(container)).toEqual(["t2", "t1", "t3", "t4"]);

    clickButtonByText(container, "Tout");
    expect(topTrackIds(container)).toEqual(["t4", "t2", "t1", "t3"]);

    const playFirst = container.querySelector(
      '[data-top-track="t1"] button',
    ) as HTMLButtonElement | null;
    expect(playFirst).not.toBeNull();
    expect(playFirst!.getAttribute("aria-label")).toBe("Lire Recente");
    act(() => playFirst!.click());
    expect(player.engine.playTrack).toHaveBeenCalledTimes(1);
    const [track, queue] = player.engine.playTrack.mock.calls[0];
    expect(track.id).toBe("t1");
    expect(queue.map((item: any) => item.id)).toEqual(["t4", "t2", "t1", "t3"]);
  });

  it("shows an honest empty state when the window has no plays", () => {
    useListeningStatsStore.setState({
      trackDaily: { t1: { "2020-01-01": 5 } },
    });
    const container = renderHome();
    expect(topTrackIds(container)).toEqual([]);
    expect(container.textContent).toContain("Aucune écoute ces 7 derniers jours");

    clickButtonByText(container, "30 jours");
    expect(container.textContent).toContain(
      "Aucune écoute ces 30 derniers jours",
    );

    clickButtonByText(container, "Tout");
    expect(topTrackIds(container)).toEqual(["t4", "t2", "t1", "t3"]);
  });

  it("lists playlists with plays meta, links to the library and plays a recent card", () => {
    useListeningStatsStore.setState({
      playlists: {
        "playlist:p1": {
          id: "playlist:p1",
          title: "Ma playlist",
          coverUrl: "mp.jpg",
          listenedMs: 5000,
          plays: 12,
          lastPlayedAt: 10,
        },
        "playlist:LM": {
          id: "playlist:LM",
          title: "Liked Music",
          coverUrl: "lm.jpg",
          listenedMs: 9000,
          plays: 386,
          lastPlayedAt: 20,
        },
      },
    });
    const container = renderHome();

    const link = container.querySelector('a[href="/library/playlist?id=p1"]');
    expect(link).not.toBeNull();
    expect(link!.textContent).toContain("Ma playlist");
    expect(link!.textContent).toContain("Playlist");
    expect(link!.textContent).toContain("12 écoutes");
    const likedLink = container.querySelector(
      'a[href="/library/playlist?id=LM"]',
    );
    expect(likedLink!.textContent).toContain("Titres aimés");
    expect(likedLink!.textContent).toContain("386 écoutes");

    const manage = [...container.querySelectorAll("a")].find((a) =>
      a.textContent?.includes("Gérer"),
    );
    expect(manage?.getAttribute("href")).toBe("/library");

    const card = container.querySelector(
      '[data-recent-track="t2"]',
    ) as HTMLButtonElement | null;
    expect(card).not.toBeNull();
    act(() => card!.click());
    expect(player.engine.playTrack).toHaveBeenCalledTimes(1);
    const [track, queue] = player.engine.playTrack.mock.calls[0];
    expect(track.id).toBe("t2");
    expect(queue.map((item: any) => item.id)).toEqual([
      "t1",
      "t4",
      "t3",
      "t2",
    ]);
  });

  it("opens track context menus on right click from recent cards, top tracks and the hero", async () => {
    const current = {
      id: "cur",
      title: "Current Song",
      artists: "Artist X",
      coverUrl: "cur.jpg",
      durationMs: 180_000,
      playCount: 0,
    };
    Object.assign(player.state, {
      currentTrack: current,
      positionMs: 60_000,
      durationMs: 180_000,
      status: "playing",
      queue: [current],
      currentIndex: 0,
    });
    const container = renderHome();

    const recentEvent = openContextMenu(
      container.querySelector('[data-recent-track="t1"]')!,
    );
    expect(recentEvent.defaultPrevented).toBe(true);
    await act(async () => {
      menuItem("Lire ensuite").click();
      await Promise.resolve();
    });
    expect(songMenu.playNext).toHaveBeenCalledWith({
      id: "t1",
      title: "Recente",
      artists: "Artiste Un",
    });
    expect(player.engine.playTrack).not.toHaveBeenCalled();

    const topEvent = openContextMenu(
      container.querySelector('[data-top-track="t4"]')!,
    );
    expect(topEvent.defaultPrevented).toBe(true);
    await act(async () => {
      menuItem("J'aime").click();
      await Promise.resolve();
    });
    expect(songMenu.like).toHaveBeenCalledWith("t4");

    const heroEvent = openContextMenu(
      container.querySelector("[data-hero-player]")!,
    );
    expect(heroEvent.defaultPrevented).toBe(true);
    await act(async () => {
      menuItem("Lire ensuite").click();
      await Promise.resolve();
    });
    expect(songMenu.playNext).toHaveBeenLastCalledWith({
      id: "cur",
      title: "Current Song",
      artists: "Artist X",
    });
  });

  it("opens the playlist context menu to pin, unpin and remove, except for Liked Music", async () => {
    useListeningStatsStore.setState({
      playlists: {
        "playlist:p1": {
          id: "playlist:p1",
          title: "Ma playlist",
          coverUrl: "mp.jpg",
          listenedMs: 5000,
          plays: 12,
          lastPlayedAt: 10,
        },
        "playlist:LM": {
          id: "playlist:LM",
          title: "Liked Music",
          coverUrl: "lm.jpg",
          listenedMs: 9000,
          plays: 386,
          lastPlayedAt: 20,
        },
      },
    });
    const openRemove = vi.spyOn(
      useModalStore.getState(),
      "openRemoveFromLibrary",
    );
    const container = renderHome();
    const link = () =>
      container.querySelector('a[href="/library/playlist?id=p1"]')!;

    const event = openContextMenu(link());
    expect(event.defaultPrevented).toBe(true);
    expect(document.querySelector("[data-dropdown-menu]")!.textContent).toContain(
      "Épingler à la barre latérale",
    );
    expect(document.querySelector("[data-dropdown-menu]")!.textContent).toContain(
      "Retirer de la bibliothèque",
    );

    await act(async () => {
      menuItem("Épingler à la barre latérale").click();
      await Promise.resolve();
    });
    expect(usePinnedPlaylistsStore.getState().items.map((item) => item.id)).toEqual([
      "p1",
    ]);

    openContextMenu(link());
    expect(document.querySelector("[data-dropdown-menu]")!.textContent).toContain(
      "Désépingler de la barre latérale",
    );
    await act(async () => {
      menuItem("Retirer de la bibliothèque").click();
      await Promise.resolve();
    });
    expect(openRemove).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "p1",
        title: "Ma playlist",
        type: "playlist",
      }),
    );

    const likedEvent = openContextMenu(
      container.querySelector('a[href="/library/playlist?id=LM"]')!,
    );
    expect(likedEvent.defaultPrevented).toBe(true);
    expect(document.querySelector("[data-dropdown-menu]")!.textContent).toContain(
      "Épingler à la barre latérale",
    );
    expect(
      document.querySelector("[data-dropdown-menu]")!.textContent,
    ).not.toContain("Retirer de la bibliothèque");
  });

  it("seeks on click and supports dragging the hero progress slider", () => {
    const current = {
      id: "cur",
      title: "Current Song",
      artists: "Artist X",
      coverUrl: "cur.jpg",
      durationMs: 180_000,
      playCount: 0,
    };
    Object.assign(player.state, {
      currentTrack: current,
      positionMs: 60_000,
      durationMs: 180_000,
      status: "playing",
      queue: [current],
      currentIndex: 0,
    });
    const container = renderHome();
    const slider = container.querySelector('[role="slider"]') as HTMLDivElement;
    expect(slider).not.toBeNull();
    slider.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        width: 200,
        height: 20,
        right: 200,
        bottom: 20,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;

    const pointer = (type: string, clientX: number) => {
      act(() => {
        slider.dispatchEvent(
          new MouseEvent(type, {
            bubbles: true,
            cancelable: true,
            clientX,
            button: 0,
          }),
        );
      });
    };

    pointer("pointerdown", 50);
    expect(slider.textContent).toContain("0:45");
    expect(player.engine.seek).not.toHaveBeenCalled();
    pointer("pointermove", 150);
    expect(slider.textContent).toContain("2:15");
    expect(player.engine.seek).not.toHaveBeenCalled();
    pointer("pointerup", 150);
    expect(player.engine.seek).toHaveBeenCalledTimes(1);
    expect(player.engine.seek).toHaveBeenCalledWith(135_000);

    // The browser's trailing click after pointerup must not seek twice.
    act(() => {
      slider.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          clientX: 150,
          detail: 1,
        }),
      );
    });
    expect(player.engine.seek).toHaveBeenCalledTimes(1);

    player.engine.seek.mockClear();
    act(() => {
      slider.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          clientX: 100,
        }),
      );
    });
    expect(player.engine.seek).toHaveBeenCalledTimes(1);
    expect(player.engine.seek).toHaveBeenCalledWith(90_000);

    player.engine.seek.mockClear();
    pointer("pointerdown", 50);
    pointer("pointercancel", 50);
    expect(player.engine.seek).not.toHaveBeenCalled();
  });
});
