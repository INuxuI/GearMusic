import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { PlaylistFill } from "@mingcute/react";
import { LuPinOff } from "react-icons/lu";
import { CoverCollage } from "@/features/library/ui/PlaylistCard";
import { usePinnedPlaylistsStore } from "@/features/library/store/pinnedPlaylistsStore";
import { resolvePlaylistHref } from "@/features/library/lib/playlistLinks";
import type { PinnedPlaylist } from "@/features/library/store/pinnedPlaylistsStore";
import CoverImage from "@/features/covers/ui/CoverImage";
import { useTranslation } from "@/languages";
import { DropdownMenu, Tooltip, type DropdownMenuItem } from "@/shared/ui";

interface SidebarLibraryItem {
  key: string;
  title: string;
  href: string;
  cover: ReactNode;
  menuItems?: DropdownMenuItem[];
}

function PlaylistCover({ urls, title }: { urls: string[]; title: string }) {
  if (urls.length >= 2)
    return <CoverCollage urls={urls} title={title} className="gap-0" />;
  if (urls.length === 1)
    return (
      <CoverImage
        src={urls[0]}
        alt={title}
        fill
        sizes="40px"
        className="object-cover transition-all duration-300 group-hover:brightness-[1.15]"
        draggable={false}
        unoptimized
      />
    );
  return <PlaylistFill size={20} className="text-border-alpha-33" />;
}

function pinnedSidebarItems(
  pinned: PinnedPlaylist[],
  t: (key: string) => string,
  unpin: (id: string) => void,
): SidebarLibraryItem[] {
  return pinned.map((playlist) => ({
    key: `pinned:${playlist.id}`,
    title: playlist.title,
    href: resolvePlaylistHref(playlist.id, playlist.href),
    cover: (
      <PlaylistCover
        urls={
          playlist.coverUrls.length > 0
            ? playlist.coverUrls
            : playlist.coverUrl
              ? [playlist.coverUrl]
              : []
        }
        title={playlist.title}
      />
    ),
    menuItems: [
      {
        id: "unpin",
        label: t("common.unpin_from_sidebar"),
        icon: <LuPinOff size={15} />,
        onClick: () => unpin(playlist.id),
      },
    ],
  }));
}

// fades the list edge only on the side that has more to scroll
function useScrollFade() {
  const ref = useRef<HTMLDivElement>(null);
  const [fade, setFade] = useState({ top: false, bottom: false });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const top = el.scrollTop > 0;
      const bottom = el.scrollTop + el.clientHeight < el.scrollHeight - 1;
      setFade((prev) =>
        prev.top === top && prev.bottom === bottom ? prev : { top, bottom },
      );
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => {
      el.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, []);

  const mask = `linear-gradient(to bottom, ${
    fade.top ? "transparent, black 16px" : "black"
  }, ${fade.bottom ? "black calc(100% - 16px), transparent" : "black"})`;

  return { ref, style: { maskImage: mask, WebkitMaskImage: mask } };
}

// 40px covers in the 52px nav panel: 6px from the sides and between covers,
// radius one step under the panel's so the corners nest
function SidebarLibraryList({ items }: { items: SidebarLibraryItem[] }) {
  const { pathname, search } = useLocation();
  const fade = useScrollFade();
  const current = pathname + search;
  const [menu, setMenu] = useState<{
    key: string;
    x: number;
    y: number;
  } | null>(null);
  const activeItem = menu
    ? items.find((item) => item.key === menu.key)
    : undefined;

  return (
    <>
      <div className="mx-auto h-px w-[26px] shrink-0 bg-border-alpha-14" />
      <div
        ref={fade.ref}
        style={fade.style}
        className="flex-1 min-h-0 overflow-y-auto px-[6px] pt-[12px] pb-[6px]"
      >
        <div className="flex flex-col items-center gap-[6px]">
          {items.map((item) => (
            <Fragment key={item.key}>
              <Tooltip content={item.title} side="right" sideOffset={12}>
                <Link
                  to={item.href}
                  aria-label={item.title}
                  aria-current={item.href === current ? "page" : undefined}
                  onContextMenu={
                    item.menuItems?.length
                      ? (event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          setMenu({
                            key: item.key,
                            x: event.clientX,
                            y: event.clientY,
                          });
                        }
                      : undefined
                  }
                  className="group relative h-[40px] w-[40px] shrink-0 overflow-hidden rounded-control bg-border-alpha-14 flex items-center justify-center active:scale-[0.96] transition-transform duration-100"
                >
                  {item.cover}
                </Link>
              </Tooltip>
            </Fragment>
          ))}
        </div>
      </div>
      {activeItem?.menuItems?.length ? (
        <DropdownMenu
          trigger={<span />}
          items={activeItem.menuItems}
          open={Boolean(menu)}
          onOpenChange={(open) => {
            if (!open) setMenu(null);
          }}
          position={menu ? { x: menu.x, y: menu.y } : null}
        />
      ) : null}
    </>
  );
}

/** Only pinned playlists appear here, between the nav icons and the settings button. */
export function SidebarLibrary() {
  const { t } = useTranslation();
  const pinned = usePinnedPlaylistsStore((state) => state.items);
  const unpin = usePinnedPlaylistsStore((state) => state.unpin);

  return <SidebarLibraryList items={pinnedSidebarItems(pinned, t, unpin)} />;
}
