import { memo, useCallback, useState, type ReactNode } from "react";
import { More1Fill } from "@mingcute/react";
import { LuTrash2 } from "react-icons/lu";
import CoverImage from "@/features/covers/ui/CoverImage";
import SongCardWithMenu from "@/features/player/ui/SongCardWithMenu";
import DropdownMenu, { type DropdownMenuItem } from "@/shared/ui/DropdownMenu";
import type { Track } from "@/shared/types";
import SectionHeading from "./SectionHeading";

export interface CompactGridItem {
  id: string;
  title: string;
  subtitle?: string;
  coverUrl: string;
  duration?: string;
  track?: Track;
}

interface CompactGridSectionProps {
  title: string;
  icon?: ReactNode;
  items: CompactGridItem[];
  headingMarginTop?: string;
  onItemClick: (item: CompactGridItem) => void;
  onDelete?: (item: CompactGridItem) => void;
  /** Playlist rows get a right-click menu, matching the Library cards. */
  getMenuItems?: (item: CompactGridItem) => DropdownMenuItem[];
}

interface CompactPlaylistRowProps {
  item: CompactGridItem;
  onItemClick: (item: CompactGridItem) => void;
  onDelete?: (item: CompactGridItem) => void;
  menuItems?: DropdownMenuItem[];
}

function CompactPlaylistRow({
  item,
  onItemClick,
  onDelete,
  menuItems,
}: CompactPlaylistRowProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPosition, setMenuPosition] = useState<{
    x: number;
    y: number;
  } | null>(null);

  const handleContextMenu = useCallback(
    (event: React.MouseEvent) => {
      if (!menuItems || menuItems.length === 0) return;
      event.preventDefault();
      event.stopPropagation();
      setMenuPosition({ x: event.clientX, y: event.clientY });
      setMenuOpen(true);
    },
    [menuItems],
  );

  const handleMenuOpenChange = useCallback((isOpen: boolean) => {
    setMenuOpen(isOpen);
    if (!isOpen) setMenuPosition(null);
  }, []);

  return (
    <div className="min-w-0" onContextMenu={handleContextMenu}>
      <button
        type="button"
        onClick={() => onItemClick(item)}
        className="group flex w-full min-w-0 cursor-pointer items-center gap-[10px] rounded-control border-0 bg-transparent p-[8px] text-left outline-none transition-colors hover:bg-border-alpha-14"
      >
        <span className="relative h-[48px] w-[48px] shrink-0 overflow-hidden rounded-item bg-[#16161a]">
          {item.coverUrl ? (
            <CoverImage
              src={item.coverUrl}
              alt={item.title}
              fill
              sizes="48px"
              className="rounded-item object-cover"
              draggable={false}
              unoptimized
            />
          ) : null}
        </span>
        <span className="flex min-w-0 flex-1 flex-col justify-center overflow-hidden">
          <span className="truncate text-[15px] font-[500] leading-[20px] text-text-primary">
            {item.title}
          </span>
          {item.subtitle ? (
            <span className="mt-[2px] truncate text-[12px] leading-[16px] text-text-tertiary">
              {item.subtitle}
            </span>
          ) : null}
        </span>
        {item.duration ? (
          <span className="shrink-0 text-[12px] leading-[16px] text-text-tertiary">
            {item.duration}
          </span>
        ) : null}
        {onDelete ? (
          <span
            role="button"
            tabIndex={-1}
            aria-label="Supprimer"
            onClick={(event) => {
              event.stopPropagation();
              onDelete(item);
            }}
            className="flex h-[24px] w-[24px] shrink-0 cursor-pointer items-center justify-center rounded-control text-text-tertiary opacity-0 transition-opacity hover:bg-red-500/10 hover:text-red-400 group-hover:opacity-100"
          >
            <LuTrash2 size={15} />
          </span>
        ) : (
          <More1Fill
            size={18}
            className="shrink-0 text-text-tertiary opacity-0 transition-opacity group-hover:opacity-100"
          />
        )}
      </button>
      {menuItems && menuItems.length > 0 ? (
        <DropdownMenu
          trigger={<span />}
          items={menuItems}
          open={menuOpen}
          onOpenChange={handleMenuOpenChange}
          position={menuPosition}
        />
      ) : null}
    </div>
  );
}

function CompactGridSection({
  title,
  icon,
  items,
  headingMarginTop,
  onItemClick,
  onDelete,
  getMenuItems,
}: CompactGridSectionProps) {
  const isMobile =
    typeof document !== "undefined" &&
    document.documentElement.classList.contains("mobile-mode");

  if (isMobile) {
    return (
      <section className="flex w-full flex-col">
        <SectionHeading
          title={title}
          icon={icon}
          marginTop={headingMarginTop}
        />
        <div className="mx-3 mt-[12px] flex gap-[12px] overflow-x-auto pb-[8px]">
          {items.map((item) => (
            <div
              key={item.id}
              role="button"
              tabIndex={0}
              onClick={() => onItemClick(item)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onItemClick(item);
                }
              }}
              className="relative w-[156px] shrink-0 cursor-pointer rounded-[18px] bg-fill-subtle p-[10px] text-left"
            >
              <span className="relative block aspect-square w-full overflow-hidden rounded-[14px] bg-[#16161a]">
                {item.coverUrl ? (
                  <CoverImage
                    src={item.coverUrl}
                    alt={item.title}
                    fill
                    sizes="156px"
                    className="rounded-[14px] object-cover"
                    draggable={false}
                    unoptimized
                  />
                ) : null}
                <span className="absolute bottom-[8px] right-[8px] flex h-[38px] w-[38px] items-center justify-center rounded-full bg-[#f26b4e] text-white shadow-[0_4px_14px_rgba(0,0,0,0.45)]">
                  <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden>
                    <path d="M8 5.5v13l11-6.5z" fill="currentColor" />
                  </svg>
                </span>
              </span>
              <span className="mt-[10px] block truncate text-[14px] font-[600] leading-[19px] text-text-primary">
                {item.title}
              </span>
              {item.subtitle ? (
                <span className="mt-[2px] block truncate text-[12px] leading-[16px] text-text-tertiary">
                  {item.subtitle}
                </span>
              ) : null}
              {onDelete ? (
                <button
                  type="button"
                  aria-label="Supprimer"
                  onClick={(event) => {
                    event.stopPropagation();
                    onDelete(item);
                  }}
                  className="absolute right-[14px] top-[14px] flex h-[26px] w-[26px] cursor-pointer items-center justify-center rounded-full bg-black/55 text-white"
                >
                  <LuTrash2 size={14} />
                </button>
              ) : null}
            </div>
          ))}
        </div>
      </section>
    );
  }

  return (
    <section className="flex w-full flex-col">
      <SectionHeading title={title} icon={icon} marginTop={headingMarginTop} />

      <div className="mx-3 mt-[12px] grid grid-flow-col grid-cols-2 grid-rows-3 gap-x-[12px] rounded-item bg-fill-subtle p-[10px]">
        {items.map((item) =>
          item.track ? (
            <SongCardWithMenu
              key={item.id}
              id={item.track.id}
              title={item.track.title}
              artists={item.track.artists}
              artistId={item.track.artistId}
              artistList={item.track.artistList}
              coverUrl={item.track.coverUrl}
              duration={item.duration}
              durationMs={item.track.durationMs}
              explicit={item.track.explicit}
              onPlay={() => onItemClick(item)}
            />
          ) : (
            <CompactPlaylistRow
              key={item.id}
              item={item}
              onItemClick={onItemClick}
              onDelete={onDelete}
              menuItems={getMenuItems?.(item)}
            />
          ),
        )}
      </div>
    </section>
  );
}

export default memo(CompactGridSection);
