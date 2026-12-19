import { memo, useState, type MouseEvent as ReactMouseEvent } from "react";
import { Link } from "react-router-dom";
import {
  Group2Line,
  LayoutLeftbarCloseLine,
  LayoutLeftbarOpenLine,
} from "@mingcute/react";
import appIcon from "@/assets/app-icon.png";
import { useTranslation } from "@/languages";
import { useLocalProfile } from "@/features/profile/store/localProfileStore";
import { useModalStore } from "@/features/library/store/modalStore";
import { cn } from "@/shared/lib";
import { SidebarLibrary } from "./SidebarLibrary";
import { SidebarNavItems } from "./SidebarNavItems";
import { SidebarSettingsButton } from "./SidebarSettingsButton";

export interface SidebarProps {
  searchOpen: boolean;
  onSearchToggle: () => void;
  collapsed: boolean;
  onToggleCollapsed: () => void;
}

function Sidebar({
  searchOpen,
  onSearchToggle,
  collapsed,
  onToggleCollapsed,
}: SidebarProps) {
  const { t } = useTranslation();
  const [playlistMenuOpen, setPlaylistMenuOpen] = useState(false);
  const nickname = useLocalProfile((state) => state.nickname);
  const displayName = nickname?.trim() || "GearMusic";
  const initial = displayName.charAt(0).toUpperCase();
  const toggleLabel = collapsed
    ? t("common.sidebar.expand")
    : t("common.sidebar.collapse");

  // A focused link keeps the collapsed rail's :focus-within expanded forever
  // after a pointer click; keyboard activation (detail 0) keeps focus.
  const releasePointerFocus = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (event.detail === 0) return;
    const active = document.activeElement;
    if (
      active instanceof HTMLElement &&
      active.closest("a") &&
      event.currentTarget.contains(active)
    ) {
      active.blur();
    }
  };

  return (
    <div
      onClick={releasePointerFocus}
      data-rail-open={collapsed && playlistMenuOpen ? "true" : undefined}
      className={cn(
        "gm-sidebar absolute left-0 top-0 h-full rounded-panel border border-border-alpha-14 bg-bg-glass shadow-[0_1px_0_rgba(255,255,255,0.06)_inset,0_18px_50px_rgba(0,0,0,0.28)] backdrop-blur-[32px] backdrop-saturate-[1.4] transition-[width,padding,box-shadow] duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)]",
        collapsed
          ? "gm-sidebar-rail"
          : "w-[236px] px-[12px] pb-[12px] pt-[16px]",
      )}
    >
      {collapsed ? (
        <div
          aria-hidden="true"
          data-sidebar-hit-zone="true"
          className="absolute inset-y-0 left-full w-4"
        />
      ) : null}
      <div className="flex h-full min-h-0 flex-col overflow-hidden">
        <div className="gm-brand flex shrink-0 items-center gap-[10px] pb-[18px] pl-[8px] pr-[2px] pt-[2px]">
          <Link
            to="/"
            title="GearMusic"
            className="flex shrink-0 items-center justify-center transition-transform active:scale-95"
          >
            <img
              src={appIcon}
              alt="GearMusic"
              width={26}
              height={26}
              className="h-[26px] w-[26px] select-none object-contain drop-shadow-[0_2px_8px_rgba(0,0,0,0.4)]"
              draggable={false}
            />
          </Link>
          <span className="gm-hide-rail flex-1 truncate text-[17px] font-semibold tracking-[-0.02em] text-text-primary">
            GearMusic
          </span>
          <button
            type="button"
            onClick={onToggleCollapsed}
            aria-label={toggleLabel}
            title={toggleLabel}
            className="gm-hide-rail grid h-[28px] w-[28px] shrink-0 cursor-pointer place-items-center rounded-[8px] border-0 bg-transparent p-0 text-text-tertiary transition-[background-color,color,transform] duration-150 hover:bg-fill hover:text-text-primary active:scale-90"
          >
            {collapsed ? (
              <LayoutLeftbarOpenLine size={17} />
            ) : (
              <LayoutLeftbarCloseLine size={17} />
            )}
          </button>
        </div>

        <nav aria-label={t("common.sidebar.navigation")} className="gm-nav flex shrink-0 flex-col gap-[3px]">
          <SidebarNavItems
            searchOpen={searchOpen}
            onSearchToggle={onSearchToggle}
          />
        </nav>

        <SidebarLibrary onMenuOpenChange={setPlaylistMenuOpen} />

        <div className="gm-side-bottom mt-auto flex shrink-0 flex-col gap-[10px] pt-[10px]">
          <button
            type="button"
            onClick={() => useModalStore.getState().openListenTogether()}
            className="gm-listen-card flex w-full shrink-0 cursor-pointer items-center gap-[10px] rounded-[12px] border border-border-alpha-14 bg-fill px-[10px] py-[9px] text-left transition-colors duration-150 hover:bg-fill-hover"
          >
            <span className="relative grid h-[30px] w-[30px] shrink-0 place-items-center rounded-[9px] bg-fill-hover text-text-primary">
              <Group2Line size={16} />
              <span className="absolute -right-[2px] -top-[2px] h-[8px] w-[8px] rounded-full bg-[#41e08b] ring-2 ring-bg-panel" />
            </span>
            <span className="gm-hide-rail flex min-w-0 flex-col">
              <span className="truncate text-[12.5px] font-semibold leading-[1.25] text-text-primary">
                {t("listenTogether.title")}
              </span>
              <span className="truncate text-[11px] leading-[1.25] text-text-tertiary">
                {t("listenTogether.sidebarSubtitle")}
              </span>
            </span>
          </button>

          <div className="gm-profile flex items-center gap-[10px] px-[8px] pb-[2px] pt-[6px]">
            <div className="grid h-[32px] w-[32px] shrink-0 place-items-center rounded-full bg-[linear-gradient(135deg,#5d7dff,#c85cff_60%,#ff7a8a)] text-[12.5px] font-semibold text-white shadow-[0_4px_12px_rgba(0,0,0,0.35)]">
              {initial}
            </div>
            <div className="gm-hide-rail flex min-w-0 flex-1 flex-col">
              <span className="truncate text-[13px] font-semibold leading-[1.25] text-text-primary">
                {displayName}
              </span>
              <span className="truncate text-[11px] leading-[1.25] text-text-tertiary">
                {t("common.sidebar.local_session")}
              </span>
            </div>
            <SidebarSettingsButton />
          </div>
        </div>
      </div>
    </div>
  );
}

export default memo(Sidebar);
