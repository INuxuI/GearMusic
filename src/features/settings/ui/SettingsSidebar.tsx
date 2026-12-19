import type { ComponentType } from "react";
import { Search2Line, CloseCircleFill } from "@mingcute/react";
import { useScrollFade } from "@/shared/hooks";
import TextInput from "@/shared/ui/TextInput";
import { useTranslation } from "@/languages";
import { SettingsUserFooter } from "./SettingsUserFooter";
import {
  NavItem,
  GroupLabel,
  type SettingsNavIconProps,
} from "./SettingsNavItem";

export type { SettingsNavIconProps };

interface SettingsSidebarProps<T extends string> {
  groups: { labelKey: string; ids: T[] }[];
  activeTab: T;
  onSelect: (id: T) => void;
  labels: Record<T, string>;
  icons: Record<T, ComponentType<SettingsNavIconProps>>;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  onClose: () => void;
}

export function SettingsSidebar<T extends string>({
  groups,
  activeTab,
  onSelect,
  labels,
  icons,
  searchQuery,
  onSearchChange,
  onClose,
}: SettingsSidebarProps<T>) {
  const { t } = useTranslation();
  const { attach, onScroll, style } = useScrollFade<HTMLElement>();

  return (
    <aside className="flex min-h-0 w-[236px] shrink-0 flex-col border-r border-border-alpha-14 bg-fill-subtle font-sans">
      <div className="shrink-0 px-[12px] pt-[22px] pb-[10px]">
        <TextInput
          size="sm"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder={t("settings.search_placeholder")}
          aria-label={t("settings.search_placeholder")}
          className="!h-[36px] !gap-[8px] !rounded-full !border-border-alpha-14 !bg-fill !px-[12px] !text-[12px] backdrop-blur-[18px]"
          icon={<Search2Line size={14} className="text-text-tertiary" />}
          rightSlot={
            searchQuery ? (
              <button
                type="button"
                onClick={() => onSearchChange("")}
                className="flex cursor-pointer items-center justify-center border-0 bg-transparent p-0 text-text-tertiary hover:text-text-primary"
              >
                <CloseCircleFill size={14} />
              </button>
            ) : null
          }
        />
      </div>

      <nav
        ref={attach}
        onScroll={onScroll}
        style={style}
        role="tablist"
        aria-label={t("settings.title")}
        className="flex min-h-0 flex-1 flex-col gap-[16px] overflow-y-auto px-[10px] pt-[6px] pb-[12px]"
      >
        {groups.length === 0 ? (
          <p className="m-0 px-[10px] py-[6px] text-[12px] text-text-tertiary">
            {t("search.no_results")}
          </p>
        ) : (
          groups.map((group) => (
            <div
              key={group.labelKey}
              data-settings-group={group.labelKey}
              className="flex flex-col gap-[2px]"
            >
              <GroupLabel>{t(`settings.groups.${group.labelKey}`)}</GroupLabel>
              {group.ids.map((id) => (
                <NavItem
                  key={id}
                  itemId={id}
                  role="tab"
                  icon={icons[id]}
                  label={labels[id]}
                  active={id === activeTab}
                  onClick={() => onSelect(id)}
                />
              ))}
            </div>
          ))
        )}
      </nav>

      <SettingsUserFooter onClose={onClose} />
    </aside>
  );
}
