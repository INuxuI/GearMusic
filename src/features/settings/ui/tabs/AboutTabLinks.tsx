import type { ReactNode } from "react";
import { DiscordFill, GithubFill } from "@mingcute/react";
import { useTranslation } from "@/languages";
import { openExternalUrl } from "@/shared/lib/openExternal";

interface AboutLink {
  id: string;
  url: string;
  label: string;
  icon: ReactNode;
}

export function AboutTabLinks() {
  const { t } = useTranslation();

  const links: AboutLink[] = [
    {
      id: "discord",
      url: "https://discord.gg/gearud",
      label: t("settings.about.discord"),
      icon: <DiscordFill size={17} />,
    },
    {
      id: "github",
      url: "https://github.com/INuxuI/GearMusic",
      label: t("settings.about.github"),
      icon: <GithubFill size={17} />,
    },
  ];

  return (
    <div className="flex flex-wrap items-center gap-[8px]">
      {links.map((link) => (
        <button
          key={link.id}
          type="button"
          onClick={() => openExternalUrl(link.url)}
          className="flex h-[32px] items-center gap-[7px] rounded-full border border-border-alpha-14 bg-fill px-[12px] text-[11.5px] font-medium text-text-secondary backdrop-blur-[18px] transition-colors hover:bg-fill-hover hover:text-text-primary"
        >
          {link.icon}
          {link.label}
        </button>
      ))}
    </div>
  );
}
