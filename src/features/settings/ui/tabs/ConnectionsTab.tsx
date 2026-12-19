import { useTranslation } from "@/languages";
import { SegmentedControl } from "../SegmentedControl";
import { YoutubeTab } from "./YoutubeTab";
import { SpotifyTab } from "./SpotifyTab";
import { AppleMusicTab } from "./AppleMusicTab";
import { DiscordTab } from "./DiscordTab";

export type ConnectionService = "Youtube" | "Spotify" | "AppleMusic" | "Discord";

export function ConnectionsTab({
  searchQuery,
  service = "Youtube",
  onServiceChange,
}: {
  searchQuery?: string;
  service?: ConnectionService;
  onServiceChange?: (next: ConnectionService) => void;
}) {
  const { t } = useTranslation();
  const options = [
    { value: "Youtube" as const, label: t("settings.tabs.youtube") || "YouTube" },
    { value: "Spotify" as const, label: t("settings.tabs.spotify") || "Spotify" },
    {
      value: "AppleMusic" as const,
      label: t("settings.tabs.apple_music") || "Apple Music",
    },
    {
      value: "Discord" as const,
      label: t("settings.tabs.discord") || "Discord RPC",
    },
  ];

  return (
    <div className="flex flex-col gap-[20px]">
      <div className="flex w-full overflow-x-auto">
        <SegmentedControl
          options={options}
          value={service}
          onChange={(next) => onServiceChange?.(next)}
          ariaLabel={t("settings.connections.service_label") || "Service"}
        />
      </div>
      {service === "Youtube" && <YoutubeTab searchQuery={searchQuery} />}
      {service === "Spotify" && <SpotifyTab searchQuery={searchQuery} />}
      {service === "AppleMusic" && <AppleMusicTab searchQuery={searchQuery} />}
      {service === "Discord" && <DiscordTab searchQuery={searchQuery} />}
    </div>
  );
}
