import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { sidebarNavItems } from "@/features/navigation/data/navigation";
import { useTranslation } from "@/languages";
import { Tooltip } from "@/shared/ui";
import { cn } from "@/shared/lib";
import { useOfflineModeStore } from "@/features/connectivity";

export interface SidebarNavItemsProps {
  searchOpen: boolean;
  onSearchToggle: () => void;
}

const ITEM_CLASS =
  "gm-nav-item group flex h-[38px] w-full items-center gap-[11px] rounded-[10px] px-[10px] text-[14px] font-medium no-underline transition-[background-color,color] duration-150 active:scale-[0.98]";
const ACTIVE_CLASS =
  "bg-fill-strong text-text-primary shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06),0_4px_14px_rgba(0,0,0,0.18)]";
const INACTIVE_CLASS =
  "bg-transparent text-text-secondary hover:bg-fill hover:text-text-primary";

export function SidebarNavItems({
  searchOpen,
  onSearchToggle,
}: SidebarNavItemsProps) {
  const { pathname } = useLocation();
  const { t } = useTranslation();
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const offline = useOfflineModeStore((state) => state.offline);

  useEffect(() => {
    setPendingHref(null);
  }, [pathname]);

  const isRouteActive = (href: string) => {
    if (pendingHref) return href === pendingHref;
    if (href === "/") {
      return pathname === "/" || pathname === "/home";
    }
    return pathname === href || pathname?.startsWith(`${href}/`);
  };

  const isItemActive = (id: string, href?: string) => {
    if (id === "search") {
      return searchOpen;
    }
    return href ? isRouteActive(href) : false;
  };

  return (
    <>
      {sidebarNavItems
        .filter((item) => item.id !== "settings")
        .filter((item) => !offline || item.id === "library")
        .map((item) => {
          const active = isItemActive(item.id, item.href);
          const Icon = item.Icon;
          const label = t(`common.sidebar.${item.id}`) || item.label;

          if (item.id === "search") {
            return (
              <Tooltip
                key={item.id}
                content={label}
                side="right"
                sideOffset={12}
                wrapperClassName="w-full"
              >
                <button
                  type="button"
                  aria-label={label}
                  aria-pressed={searchOpen}
                  onClick={onSearchToggle}
                  className={cn(ITEM_CLASS, active ? ACTIVE_CLASS : INACTIVE_CLASS)}
                >
                  <Icon size={18} className="shrink-0" />
                  <span className="gm-hide-rail truncate whitespace-nowrap">
                    {label}
                  </span>
                </button>
              </Tooltip>
            );
          }

          return (
            <Tooltip
              key={item.id}
              content={label}
              side="right"
              sideOffset={12}
              wrapperClassName="w-full"
            >
              <Link
                to={item.href!}
                aria-label={label}
                aria-current={active ? "page" : undefined}
                onPointerDown={(event) => {
                  if (event.button === 0) setPendingHref(item.href!);
                }}
                onPointerLeave={(event) => {
                  if (event.buttons & 1) setPendingHref(null);
                }}
                onPointerCancel={() => setPendingHref(null)}
                className={cn(ITEM_CLASS, active ? ACTIVE_CLASS : INACTIVE_CLASS)}
              >
                <Icon size={18} className="shrink-0" />
                <span className="gm-hide-rail truncate whitespace-nowrap">
                  {label}
                </span>
              </Link>
            </Tooltip>
          );
        })}
    </>
  );
}
