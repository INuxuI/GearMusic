import { useState, useMemo, useEffect } from "react";
import { motion } from "framer-motion";
import {
  CloseLine,
  KeyboardFill,
  LinkLine,
  ChartBarLine,
} from "@mingcute/react";
import {
  Play,
  Palette,
  InfoCircle,
  Database,
  Widget5,
} from "@solar-icons/react";
import Dialog from "@/shared/ui/Dialog";
import { useScrollFade } from "@/shared/hooks";
import {
  useTranslation,
  getTranslationsForAllLocales,
  loadAllLocales,
} from "@/languages";
import { useModalStore } from "@/features/library/store/modalStore";
import {
  PlaybackTab,
  ShortcutsTab,
  AppearanceTab,
  StorageTab,
  AboutTab,
  OverlayTab,
  ConnectionsTab,
  type ConnectionService,
  ListeningTab,
} from "./tabs";
import { SettingsSidebar, type SettingsNavIconProps } from "./SettingsSidebar";
import { SocialPanel } from "@/features/social";
import { pushMobileOverlay } from "@/mobile/backNavigation";

type TabId =
  | "Social"
  | "Playback"
  | "Shortcuts"
  | "Overlay"
  | "Connections"
  | "Appearance"
  | "Storage"
  | "Listening"
  | "About";

const TAB_ICONS: Record<TabId, React.ComponentType<SettingsNavIconProps>> = {
  Social: Widget5,
  Playback: Play,
  Shortcuts: KeyboardFill,
  Overlay: Widget5,
  Connections: LinkLine,
  Appearance: Palette,
  Storage: Database,
  Listening: ChartBarLine,
  About: InfoCircle,
};

// Older deep links target the per-service tabs that now live inside Connections.
const LEGACY_INTEGRATION_TABS: Record<string, ConnectionService> = {
  Discord: "Discord",
  Youtube: "Youtube",
  Spotify: "Spotify",
  AppleMusic: "AppleMusic",
};

const CONNECTION_SERVICES: ConnectionService[] = [
  "Youtube",
  "Spotify",
  "AppleMusic",
  "Discord",
];

const CONNECTION_SEARCH_KEYS: Record<ConnectionService, string[]> = {
  Youtube: ["settings.tabs.youtube", "settings.youtube.description"],
  Spotify: ["settings.tabs.spotify", "settings.spotify.description"],
  AppleMusic: ["settings.tabs.apple_music", "settings.apple_music.description"],
  Discord: ["settings.tabs.discord", "settings.discord.description"],
};

type TabGroupKey = "player" | "interface" | "integrations" | "application";

const TAB_GROUPS: { labelKey: TabGroupKey; ids: TabId[] }[] = [
  { labelKey: "player", ids: ["Playback", "Shortcuts"] },
  { labelKey: "interface", ids: ["Appearance", "Overlay"] },
  { labelKey: "integrations", ids: ["Connections"] },
  {
    labelKey: "application",
    ids: ["Social", "Storage", "Listening", "About"],
  },
];

const SETTING_ITEMS: {
  tabId: TabId;
  titleKey: string;
  descKey?: string;
  service?: ConnectionService;
}[] = [
  // Playback
  {
    tabId: "Playback",
    titleKey: "settings.launch_at_login.title",
    descKey: "settings.launch_at_login.description",
  },
  {
    tabId: "Playback",
    titleKey: "settings.autoplay_similar.title",
    descKey: "settings.autoplay_similar.description",
  },
  {
    tabId: "Playback",
    titleKey: "settings.track_double_click.title",
    descKey: "settings.track_double_click.description",
  },
  {
    tabId: "Playback",
    titleKey: "settings.default_playback_context.title",
    descKey: "settings.default_playback_context.description",
  },
  {
    tabId: "Playback",
    titleKey: "settings.audio.pause_on_device_change.title",
    descKey: "settings.audio.pause_on_device_change.description",
  },

  // Shortcuts
  {
    tabId: "Shortcuts",
    titleKey: "settings.shortcuts.global_section",
    descKey: "settings.shortcuts.global_desc",
  },
  {
    tabId: "Shortcuts",
    titleKey: "settings.shortcuts.main_app_section",
    descKey: "settings.shortcuts.main_app_desc",
  },
  {
    tabId: "Shortcuts",
    titleKey: "settings.shortcuts.miniplayer_section",
    descKey: "settings.shortcuts.miniplayer_desc",
  },
  {
    tabId: "Shortcuts",
    titleKey: "settings.shortcuts.toggle_overlay",
    descKey: "settings.shortcuts.toggle_overlay_desc",
  },
  {
    tabId: "Shortcuts",
    titleKey: "settings.shortcuts.quick_like_song",
    descKey: "settings.shortcuts.quick_like_song_desc",
  },
  {
    tabId: "Shortcuts",
    titleKey: "settings.shortcuts.play_pause",
    descKey: "settings.shortcuts.play_pause_desc",
  },
  {
    tabId: "Shortcuts",
    titleKey: "settings.shortcuts.next_track",
    descKey: "settings.shortcuts.next_track_desc",
  },
  {
    tabId: "Shortcuts",
    titleKey: "settings.shortcuts.prev_track",
    descKey: "settings.shortcuts.prev_track_desc",
  },
  {
    tabId: "Shortcuts",
    titleKey: "settings.shortcuts.like_track",
    descKey: "settings.shortcuts.like_track_desc",
  },

  // Overlay
  {
    tabId: "Overlay",
    titleKey: "settings.overlay.position.title",
    descKey: "settings.overlay.position.description",
  },
  {
    tabId: "Overlay",
    titleKey: "settings.overlay.show_lyrics.title",
    descKey: "settings.overlay.show_lyrics.description",
  },
  {
    tabId: "Overlay",
    titleKey: "settings.overlay.auto_show_on_minimize.title",
    descKey: "settings.overlay.auto_show_on_minimize.description",
  },
  {
    tabId: "Overlay",
    titleKey: "settings.overlay.always_on_top.title",
    descKey: "settings.overlay.always_on_top.description",
  },

  // Discord
  {
    tabId: "Connections",
    service: "Discord",
    titleKey: "settings.discord.enable.title",
    descKey: "settings.discord.enable.description",
  },
  {
    tabId: "Connections",
    service: "Discord",
    titleKey: "settings.discord.show_timeline.title",
    descKey: "settings.discord.show_timeline.description",
  },
  {
    tabId: "Connections",
    service: "Discord",
    titleKey: "settings.discord.show_artwork.title",
    descKey: "settings.discord.show_artwork.description",
  },
  {
    tabId: "Connections",
    service: "Discord",
    titleKey: "settings.discord.show_artist_image.title",
    descKey: "settings.discord.show_artist_image.description",
  },
  {
    tabId: "Connections",
    service: "Discord",
    titleKey: "settings.discord.show_paused.title",
    descKey: "settings.discord.show_paused.description",
  },
  {
    tabId: "Connections",
    service: "Discord",
    titleKey: "settings.discord.show_button.title",
    descKey: "settings.discord.show_button.description",
  },
  {
    tabId: "Connections",
    service: "Discord",
    titleKey: "settings.discord.show_download_button.title",
    descKey: "settings.discord.show_download_button.description",
  },
  {
    tabId: "Connections",
    service: "Youtube",
    titleKey: "settings.youtube.account_playback.title",
    descKey: "settings.youtube.account_playback.description",
  },
  {
    tabId: "Connections",
    service: "Youtube",
    titleKey: "settings.youtube.prompt_sign_in.title",
    descKey: "settings.youtube.prompt_sign_in.description",
  },
  {
    tabId: "Connections",
    service: "Youtube",
    titleKey: "settings.youtube.sync_library.title",
    descKey: "settings.youtube.sync_library.description",
  },
  {
    tabId: "Connections",
    service: "Youtube",
    titleKey: "settings.youtube.sign_out_with_gearmusic.title",
    descKey: "settings.youtube.sign_out_with_gearmusic.description",
  },

  // Spotify
  {
    tabId: "Connections",
    service: "Spotify",
    titleKey: "settings.spotify.account_title",
    descKey: "settings.spotify.status_disconnected",
  },
  {
    tabId: "Connections",
    service: "Spotify",
    titleKey: "settings.spotify.client_id_title",
    descKey: "settings.spotify.client_id_desc",
  },
  {
    tabId: "Connections",
    service: "Spotify",
    titleKey: "settings.spotify.redirect_title",
    descKey: "settings.spotify.redirect_desc",
  },

  // Apple Music
  {
    tabId: "Connections",
    service: "AppleMusic",
    titleKey: "settings.apple_music.account_title",
    descKey: "settings.apple_music.status_disconnected",
  },
  {
    tabId: "Connections",
    service: "AppleMusic",
    titleKey: "settings.apple_music.import_title",
    descKey: "settings.apple_music.import_desc",
  },

  // Appearance
  {
    tabId: "Appearance",
    titleKey: "settings.language.label",
    descKey: "settings.language.description",
  },
  {
    tabId: "Appearance",
    titleKey: "settings.theme.title",
    descKey: "settings.theme.description",
  },

  // Storage
  {
    tabId: "Storage",
    titleKey: "settings.storage.title",
    descKey: "settings.storage.description",
  },
  { tabId: "Storage", titleKey: "settings.storage.usage_title" },
  {
    tabId: "Storage",
    titleKey: "settings.storage.open_folder",
    descKey: "settings.storage.open_folder_description",
  },
  {
    tabId: "Storage",
    titleKey: "settings.storage.sign_out_choice",
    descKey: "settings.storage.sign_out_choice_ask",
  },
  { tabId: "Storage", titleKey: "settings.storage.downloads_title" },
  { tabId: "Storage", titleKey: "settings.storage.categories.liked" },
  { tabId: "Storage", titleKey: "settings.storage.categories.local" },
  { tabId: "Storage", titleKey: "settings.storage.categories.shared" },
  { tabId: "Storage", titleKey: "settings.storage.downloads_limit" },
  {
    tabId: "Storage",
    titleKey: "settings.storage.cache_row_title",
    descKey: "settings.storage.cache_row_desc",
  },
  { tabId: "Storage", titleKey: "settings.storage.cache_limit" },
  {
    tabId: "Storage",
    titleKey: "settings.storage.cached_in_library",
    descKey: "settings.storage.cached_in_library_desc",
  },

  // About
  {
    tabId: "About",
    titleKey: "settings.about.gearmusic",
    descKey: "common.app.version",
  },
  { tabId: "About", titleKey: "settings.notifications.test_button" },

  // Listening stats
  {
    tabId: "Listening",
    titleKey: "settings.listening.enable_title",
    descKey: "settings.listening.enable_desc",
  },
  {
    tabId: "Listening",
    titleKey: "settings.listening.top_playlists",
  },
];

export default function SettingsModal() {
  const { t } = useTranslation();
  const open = useModalStore((state) => state.settingsOpen);
  const requestedTab = useModalStore((state) => state.settingsTab);
  const close = useModalStore((state) => state.closeSettings);

  const [activeTab, setActiveTab] = useState<TabId>("Playback");
  const [connectionService, setConnectionService] =
    useState<ConnectionService>("Youtube");
  const [searchQuery, setSearchQuery] = useState("");
  const [localesReady, setLocalesReady] = useState(false);

  // Settings search matches labels in every language. The dictionaries are
  // usually preloaded after startup; if the modal beats that timer, refresh
  // the results as soon as they arrive.
  useEffect(() => {
    if (localesReady) return;
    let alive = true;
    void loadAllLocales()
      .then(() => {
        if (alive) setLocalesReady(true);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [localesReady]);

  useEffect(() => {
    if (!open || !requestedTab) return;
    const legacyService = LEGACY_INTEGRATION_TABS[requestedTab];
    if (legacyService) {
      setConnectionService(legacyService);
      setActiveTab("Connections");
      return;
    }
    if (requestedTab in TAB_ICONS) {
      setActiveTab(requestedTab as TabId);
    }
  }, [open, requestedTab]);

  const handleClose = () => {
    setSearchQuery("");
    close();
  };

  // On a phone, the hardware/OS back button closes the settings panel.
  useEffect(() => {
    if (!open) return;
    return pushMobileOverlay(() => {
      setSearchQuery("");
      close();
    });
  }, [open, close]);

  const tabLabels: Record<TabId, string> = {
    Social: t("social.title") || "Social",
    Playback: t("settings.tabs.playback"),
    Shortcuts: t("settings.tabs.shortcuts") || "Shortcuts",
    Overlay: t("settings.tabs.overlay") || "Overlay",
    Connections: t("settings.tabs.connections") || "Connections",
    Appearance: t("settings.tabs.appearance"),
    Storage: t("settings.tabs.storage"),
    Listening: t("settings.tabs.listening"),
    About: t("settings.tabs.about"),
  };

  const tabDescriptions: Record<TabId, string> = {
    Social: t("social.description") || "Profile, live status and compatibility",
    Playback: t("settings.playback.description"),
    Shortcuts:
      t("settings.shortcuts.description") ||
      "System-wide and player keyboard shortcuts.",
    Overlay:
      t("settings.overlay.description") ||
      "Desktop overlay behavior, position and lyrics display.",
    Connections:
      t("settings.connections.description") ||
      "YouTube, Spotify, Apple Music and Discord accounts.",
    Appearance: t("settings.theme.description"),
    Storage: t("settings.storage.description"),
    Listening: t("settings.listening.description"),
    About: t("settings.about.tagline"),
  };

  const matchingTabIds = useMemo(() => {
    if (!searchQuery.trim()) return null;
    const query = searchQuery.toLowerCase().trim();
    const set = new Set<TabId>();

    const TAB_LABEL_KEYS: Record<TabId, string> = {
      Social: "social",
      Playback: "settings.tabs.playback",
      Shortcuts: "settings.tabs.shortcuts",
      Overlay: "settings.tabs.overlay",
      Connections: "settings.tabs.connections",
      Appearance: "settings.theme.title",
      Storage: "settings.tabs.storage",
      Listening: "settings.tabs.listening",
      About: "settings.tabs.about",
    };

    const TAB_DESC_KEYS: Record<TabId, string> = {
      Social: "statut en direct compatibilité amis profil",
      Playback: "settings.playback.description",
      Shortcuts: "settings.shortcuts.description",
      Overlay: "settings.overlay.description",
      Connections: "settings.connections.description",
      Appearance: "settings.theme.description",
      Storage: "settings.storage.description",
      Listening: "settings.listening.description",
      About: "settings.about.tagline",
    };

    (Object.keys(TAB_LABEL_KEYS) as TabId[]).forEach((tabId) => {
      const texts = [
        ...getTranslationsForAllLocales(TAB_LABEL_KEYS[tabId]),
        ...getTranslationsForAllLocales(TAB_DESC_KEYS[tabId]),
      ];
      if (texts.some((txt) => txt.toLowerCase().includes(query))) {
        set.add(tabId);
      }
    });

    CONNECTION_SERVICES.forEach((service) => {
      const texts = CONNECTION_SEARCH_KEYS[service].flatMap((key) =>
        getTranslationsForAllLocales(key),
      );
      if (texts.some((txt) => txt.toLowerCase().includes(query))) {
        set.add("Connections");
      }
    });

    SETTING_ITEMS.forEach((item) => {
      const texts = [
        ...getTranslationsForAllLocales(item.titleKey),
        ...(item.descKey ? getTranslationsForAllLocales(item.descKey) : []),
      ];
      if (texts.some((txt) => txt.toLowerCase().includes(query))) {
        set.add(item.tabId);
      }
    });

    return set;
    // `localesReady` invalidates the cached search results once every
    // dictionary has finished loading.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery, localesReady]);

  const filteredGroups = useMemo(() => {
    if (!matchingTabIds) return TAB_GROUPS;

    return TAB_GROUPS.map((group) => {
      const ids = group.ids.filter((id) => matchingTabIds.has(id));
      return { ...group, ids };
    }).filter((group) => group.ids.length > 0);
  }, [matchingTabIds]);

  // Typing a service name (or one of its settings) in the search opens
  // Connections directly on that service.
  const matchedConnectionService = useMemo<ConnectionService | null>(() => {
    const query = searchQuery.toLowerCase().trim();
    if (!query) return null;
    const matches = (key: string) =>
      getTranslationsForAllLocales(key).some((txt) =>
        txt.toLowerCase().includes(query),
      );
    for (const service of CONNECTION_SERVICES) {
      const tabHit = CONNECTION_SEARCH_KEYS[service].some(matches);
      const itemHit = SETTING_ITEMS.some(
        (item) =>
          item.service === service &&
          [item.titleKey, ...(item.descKey ? [item.descKey] : [])].some(matches),
      );
      if (tabHit || itemHit) return service;
    }
    return null;
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery, localesReady]);

  useEffect(() => {
    if (matchedConnectionService) {
      setConnectionService(matchedConnectionService);
    }
  }, [matchedConnectionService]);

  useEffect(() => {
    if (!searchQuery.trim()) return;
    if (
      matchingTabIds &&
      matchingTabIds.size > 0 &&
      !matchingTabIds.has(activeTab)
    ) {
      const firstMatch = TAB_GROUPS.flatMap((g) => g.ids).find((id) =>
        matchingTabIds.has(id),
      );
      if (firstMatch) {
        setActiveTab(firstMatch);
      }
    }
  }, [searchQuery, matchingTabIds, activeTab]);

  const {
    attach: attachContentFade,
    onScroll: onContentScroll,
    style: contentFadeStyle,
  } = useScrollFade<HTMLDivElement>();

  const isMobile =
    typeof document !== "undefined" &&
    document.documentElement.classList.contains("mobile-mode");

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (!next ? handleClose() : undefined)}
      maxWidth={isMobile ? "none" : 940}
      className={
        isMobile
          ? "p-0 !mx-0 !w-screen !max-w-none !h-[100dvh] !max-h-[100dvh] !rounded-none !flex-col overflow-hidden"
          : "p-0 h-[720px] !max-h-[90vh] !flex-row overflow-hidden"
      }
    >
      {isMobile ? (
        <div className="flex shrink-0 gap-[6px] overflow-x-auto border-b border-border-alpha-14 px-[12px] py-[10px]">
          {TAB_GROUPS.flatMap((group) => group.ids).map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`h-[30px] shrink-0 cursor-pointer whitespace-nowrap rounded-full border px-[11px] text-[11.5px] font-medium backdrop-blur-[18px] ${
                activeTab === id
                  ? "border-border-alpha-14 bg-fill-strong text-text-primary"
                  : "border-transparent bg-fill text-text-secondary"
              }`}
            >
              {tabLabels[id]}
            </button>
          ))}
        </div>
      ) : (
        <SettingsSidebar
          groups={filteredGroups}
          activeTab={activeTab}
          onSelect={setActiveTab}
          labels={tabLabels}
          icons={TAB_ICONS}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          onClose={handleClose}
        />
      )}

      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <div
          data-settings-header
          className="flex shrink-0 items-start justify-between gap-[16px] px-[22px] pt-[20px] pb-[14px]"
        >
          <div className="flex min-w-0 flex-col gap-[3px]">
            <p className="m-0 text-[10.5px] font-semibold uppercase leading-[14px] tracking-[0.09em] text-text-tertiary">
              {t("settings.title") || "Settings"}
            </p>
            <h1 className="m-0 text-[29px] font-[650] leading-[34px] tracking-[-0.028em] text-text-primary">
              {tabLabels[activeTab]}
            </h1>
            <p className="m-0 text-[13px] leading-[18px] text-text-tertiary">
              {tabDescriptions[activeTab]}
            </p>
          </div>
          <button
            type="button"
            aria-label={t("common.close") || "Close"}
            onClick={handleClose}
            className="mt-[2px] flex h-[36px] w-[36px] shrink-0 cursor-pointer items-center justify-center rounded-full border border-border-alpha-14 bg-fill p-0 text-text-secondary backdrop-blur-[18px] transition-colors hover:bg-fill-hover hover:text-text-primary"
          >
            <CloseLine size={16} />
          </button>
        </div>

        <div
          ref={attachContentFade}
          onScroll={onContentScroll}
          style={contentFadeStyle}
          className="min-h-0 flex-1 overflow-y-auto"
        >
          <div className="flex min-h-full w-full flex-col px-[22px] pt-[4px] pb-[22px] font-sans">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
              className="flex-1 flex flex-col"
            >
              {activeTab === "Playback" && (
                <PlaybackTab searchQuery={searchQuery} />
              )}
              {activeTab === "Shortcuts" && (
                <ShortcutsTab searchQuery={searchQuery} />
              )}
              {activeTab === "Overlay" && (
                <OverlayTab searchQuery={searchQuery} />
              )}
              {activeTab === "Connections" && (
                <ConnectionsTab
                  searchQuery={searchQuery}
                  service={connectionService}
                  onServiceChange={setConnectionService}
                />
              )}
              {activeTab === "Appearance" && (
                <AppearanceTab searchQuery={searchQuery} />
              )}
              {activeTab === "Storage" && (
                <StorageTab searchQuery={searchQuery} />
              )}
              {activeTab === "Listening" && (
                <ListeningTab searchQuery={searchQuery} />
              )}
              {activeTab === "About" && <AboutTab searchQuery={searchQuery} />}
              {activeTab === "Social" && <SocialPanel />}
            </motion.div>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
