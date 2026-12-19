import { Settings4Line } from "@mingcute/react";
import { useTranslation } from "@/languages";
import { useModalStore } from "@/features/library/store/modalStore";
import { Tooltip } from "@/shared/ui";
import { cn } from "@/shared/lib";

export function SidebarSettingsButton() {
  const { t } = useTranslation();
  const settingsOpen = useModalStore((state) => state.settingsOpen);
  const toggleSettings = useModalStore((state) => state.toggleSettings);
  const label = t("common.sidebar.settings");

  return (
    <Tooltip content={label} side="right" sideOffset={12}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={settingsOpen}
        onClick={toggleSettings}
        className={cn(
          "gm-hide-rail grid h-[32px] w-[32px] shrink-0 cursor-pointer place-items-center rounded-[9px] border-0 bg-transparent p-0 transition-[background-color,color,transform] duration-150 active:scale-95 hover:bg-fill hover:text-text-primary",
          settingsOpen ? "text-text-primary" : "text-text-tertiary",
        )}
      >
        <Settings4Line size={17} />
      </button>
    </Tooltip>
  );
}
