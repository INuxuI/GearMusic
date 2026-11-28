import { memo } from "react";
import { Link } from "react-router-dom";
import appIcon from "@/assets/app-icon.png";
import { SidebarLibrary } from "./SidebarLibrary";
import { SidebarNavItems } from "./SidebarNavItems";
import { SidebarSettingsButton } from "./SidebarSettingsButton";

export interface SidebarProps {
  searchOpen: boolean;
  onSearchToggle: () => void;
}

function Sidebar({ searchOpen, onSearchToggle }: SidebarProps) {
  return (
    <div className="h-full w-[52px] flex flex-col items-center gap-[6px]">
      {/* one panel for nav and library; hugs its content and scrolls the
          library once it reaches the window bottom */}
      <div className="flex-1 w-full min-h-0 flex flex-col rounded-item bg-bg-glass backdrop-blur-[20px]">
        <nav className="shrink-0 flex flex-col items-center gap-[20px] py-[16px]">
          <Link
            to="/"
            title="GearMusic"
            className="flex items-center justify-center cursor-pointer active:scale-95 transition-transform"
          >
            <img
              src={appIcon}
              alt="GearMusic"
              width={23}
              height={23}
              className="h-[23px] w-[23px] object-contain select-none"
              draggable={false}
            />
          </Link>
          <SidebarNavItems
            searchOpen={searchOpen}
            onSearchToggle={onSearchToggle}
          />
        </nav>

        <SidebarLibrary />

        <div className="mt-auto shrink-0 flex justify-center pb-[16px]">
          <SidebarSettingsButton />
        </div>
      </div>
    </div>
  );
}

export default memo(Sidebar);
