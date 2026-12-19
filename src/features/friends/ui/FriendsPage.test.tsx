// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const overview = vi.hoisted(() => ({ friends: [] as any[], loading: false }));
const live = vi.hoisted(() => ({ statuses: [] as any[] }));
const auth = vi.hoisted(() => ({ user: { id: "me" } as any }));
const openSettings = vi.hoisted(() => vi.fn());
const playerEngine = vi.hoisted(() => ({
  primeUserGesture: vi.fn(),
  playTrack: vi.fn(),
}));
const searchCatalog = vi.hoisted(() => vi.fn());
const toastError = vi.hoisted(() => vi.fn());
const pageBackdrop = vi.hoisted(() => vi.fn());

vi.mock("@/features/friends/useFriendsOverview", () => ({
  useFriendsOverview: () => overview,
}));
vi.mock("@/features/social/useSocial", () => ({
  useLiveStatus: () => live.statuses,
}));
vi.mock("@/features/social/useAuth", () => ({
  useAuth: () => auth,
}));
vi.mock("@/features/library/store/modalStore", () => ({
  useModalStore: (selector: (state: any) => any) =>
    selector({ openSettings }),
}));
vi.mock("@/features/player/engine/playerEngine", () => ({ playerEngine }));
vi.mock("@/shared/youtube", () => ({ searchCatalog }));
vi.mock("@/shared/api/track", () => ({
  toClientTrack: (item: any) => ({
    id: `client-${item.id}`,
    title: item.title,
    artists: "Live Artist",
    coverUrl: "",
    durationMs: 0,
    playCount: 0,
  }),
}));
vi.mock("@/shared/lib", () => ({ usePageBackdrop: pageBackdrop }));
vi.mock("@/shared/ui", () => ({
  useToast: () => ({ toast: { error: toastError } }),
}));

const dict: Record<string, string> = {
  "friends.title": "Amis",
  "friends.subtitle": "Sons épinglés, top titres et artistes de tes amis",
  "friends.countOne": "{n} ami",
  "friends.countMany": "{n} amis",
  "friends.manage": "Gérer les amis",
  "friends.empty": "Aucun ami pour l'instant",
  "friends.emptyHint": "Ajoute des amis avec leur pseudo depuis les paramètres Social.",
  "friends.openSocial": "Ouvrir Social",
  "friends.localTitle": "Compte GearMusic requis",
  "friends.localHint": "Connecte-toi avec un compte GearMusic pour voir tes amis.",
  "friends.listTitle": "Tous les amis",
  "friends.online": "En ligne",
  "friends.offline": "Hors ligne",
  "friends.listening": "En écoute",
  "friends.playFailed": "Impossible de lancer ce titre",
  "social.addFriend": "Ajouter un ami",
  "social.pinned": "Épinglé",
  "social.topTracks": "Top titres",
  "social.topArtists": "Top artistes",
  "social.paused": "En pause",
  "social.pinEmpty": "Aucun son épinglé",
  "social.noData": "Écoute de la musique pour voir tes stats ici.",
  "common.plays": "{count} écoutes",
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
}));

import FriendsPage from "./FriendsPage";

function profile(id: string, name: string) {
  return {
    id,
    username: name.toLowerCase(),
    display_name: name,
    bio: "",
    banner_url: "",
    avatar_url: `${name.toLowerCase()}.jpg`,
    links: [],
    top_artists: [],
    updated_at: "",
  };
}

const alice = {
  profile: profile("u1", "Alice"),
  stats: {
    tracks: {
      t1: {
        title: "Song A",
        artist: "Artist A",
        coverUrl: "a.jpg",
        plays: 7,
        listenedMs: 1000,
      },
      t2: {
        title: "Song B",
        artist: "Artist B",
        coverUrl: "b.jpg",
        plays: 3,
        listenedMs: 1000,
      },
    },
    playlists: {},
    totalMs: 0,
    totalPlays: 0,
    pinned: [
      {
        kind: "track" as const,
        title: "Pinned Song",
        subtitle: "Artist P",
        coverUrl: "p.jpg",
      },
    ],
  },
};

const bob = {
  profile: profile("u2", "Bob"),
  stats: {
    tracks: {
      t3: {
        title: "Bob Track",
        artist: "Bob Artist",
        coverUrl: "c.jpg",
        plays: 2,
        listenedMs: 1000,
      },
    },
    playlists: {},
    totalMs: 0,
    totalPlays: 0,
    pinned: [],
  },
};

const aliceStatus = {
  user_id: "u1",
  track_title: "Live Song",
  track_artist: "Live Artist",
  track_cover: "live.jpg",
  is_playing: true,
  position_ms: 0,
  duration_ms: 180_000,
  updated_at: "",
};

let mounted: { container: HTMLDivElement; root: Root } | null = null;

function renderPage() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      <MemoryRouter>
        <FriendsPage />
      </MemoryRouter>,
    );
  });
  mounted = { container, root };
  return container;
}

async function flush() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe("FriendsPage", () => {
  beforeEach(() => {
    overview.friends = [alice, bob];
    overview.loading = false;
    live.statuses = [aliceStatus];
    auth.user = { id: "me" };
    playerEngine.primeUserGesture.mockClear();
    playerEngine.playTrack.mockClear();
    searchCatalog.mockReset();
    searchCatalog.mockResolvedValue([
      { type: "track", id: "yt1", title: "Live Song" },
    ]);
    toastError.mockClear();
    openSettings.mockClear();
    pageBackdrop.mockClear();
  });

  afterEach(() => {
    if (mounted) {
      act(() => mounted?.root.unmount());
      mounted.container.remove();
      mounted = null;
    }
    vi.restoreAllMocks();
  });

  it("uses the dashboard styling and keeps selection and playback working", async () => {
    const container = renderPage();
    const page = container.querySelector("[data-friends-page]")!;
    expect(page.className).toContain("pt-[50px]");
    const content = container.querySelector("[data-friends-page] > div")!;
    expect(content.className).toContain("px-[12px]");
    expect(content.className).toContain("sm:px-[26px]");

    const h1 = container.querySelector("h1")!;
    expect(h1.textContent).toBe("Amis");
    expect(h1.className).toContain("text-[29px]");
    expect(h1.className).toContain("font-[650]");
    expect(page.textContent).toContain("2 amis");
    expect(page.textContent).toContain("1 En écoute");

    const hero = container.querySelector("[data-friend-hero]")!;
    expect(hero.className).toContain("rounded-panel");
    expect(hero.className).toContain("bg-bg-glass");
    expect(hero.textContent).toContain("Alice");
    expect(hero.textContent).toContain("@alice");
    expect(hero.textContent).toContain("Live Song");

    expect(page.textContent).toContain("Pinned Song");
    expect(page.textContent).toContain("Top titres");
    expect(page.textContent).toContain("Top artistes");
    expect(page.textContent).toContain("Song A");
    expect(page.textContent).toContain("7 écoutes");
    expect(page.textContent).toContain("Artist A");

    const liveButton = [...hero.querySelectorAll("button")].find((button) =>
      button.textContent?.includes("Live Song"),
    );
    expect(liveButton).toBeTruthy();
    await act(async () => {
      liveButton!.click();
      await flush();
    });
    expect(playerEngine.primeUserGesture).toHaveBeenCalledTimes(1);
    expect(searchCatalog).toHaveBeenCalledWith("Live Artist Live Song", "track");
    expect(playerEngine.playTrack).toHaveBeenCalledWith(
      expect.objectContaining({ id: "client-yt1", title: "Live Song" }),
      [expect.objectContaining({ id: "client-yt1" })],
      "Live Song Radio",
      "live.jpg",
    );

    const rail = container.querySelector("aside")!;
    const bobButton = [...rail.querySelectorAll("button")].find((button) =>
      button.textContent?.includes("Bob"),
    );
    expect(bobButton).toBeTruthy();
    act(() => bobButton!.click());
    expect(container.querySelector("[data-friend-hero]")!.textContent).toContain(
      "Bob",
    );
    expect(page.textContent).toContain("Bob Track");
    expect(page.textContent).toContain("Aucun son épinglé");
  });

  it("shows an add-friend button in the friends list header", () => {
    const container = renderPage();
    const rail = container.querySelector("aside")!;
    const addButton = rail.querySelector<HTMLButtonElement>(
      'button[aria-label="Ajouter un ami"]',
    );
    expect(addButton).toBeTruthy();
    expect(addButton!.title).toBe("Ajouter un ami");
    expect(rail.querySelector('button[aria-label="Gérer les amis"]')).toBeNull();
    act(() => addButton!.click());
    expect(openSettings).toHaveBeenCalledWith("Social");
  });

  it("keeps the account-required state in the dashboard panel style", () => {
    auth.user = null;
    const container = renderPage();
    const page = container.querySelector("[data-friends-page]")!;
    expect(page.className).toContain("pt-[50px]");
    expect(page.textContent).toContain("Compte GearMusic requis");
    const panel = [...page.querySelectorAll("div")].find(
      (div) =>
        div.className.includes("rounded-panel") &&
        div.className.includes("bg-bg-glass") &&
        div.textContent?.includes("Compte GearMusic requis"),
    );
    expect(panel).toBeTruthy();
  });
});
