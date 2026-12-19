import { Fragment, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { PlaylistFill, PlusLine } from "@mingcute/react";
import { LuPinOff } from "react-icons/lu";
import { CoverCollage } from "@/features/library/ui/PlaylistCard";
import {
  usePinnedPlaylistsStore,
  type PinnedPlaylist,
} from "@/features/library/store/pinnedPlaylistsStore";
import { isProtectedPlaylist } from "@/features/library/lib/playlistProtection";
import { resolvePlaylistHref } from "@/features/library/lib/playlistLinks";
import { useModalStore } from "@/features/library/store/modalStore";
import CoverImage from "@/features/covers/ui/CoverImage";
import { useTranslation } from "@/languages";
import { DropdownMenu, Tooltip, type DropdownMenuItem } from "@/shared/ui";

const SIDEBAR_PLAYLIST_LIMIT = 8;

function PlaylistCover({ urls, title }: { urls: string[]; title: string }) {
  if (urls.length >= 2)
    return <CoverCollage urls={urls} title={title} className="gap-0" />;
  if (urls.length === 1)
    return (
      <CoverImage
        src={urls[0]}
        alt={title}
        fill
        sizes="34px"
        className="object-cover"
        draggable={false}
        unoptimized
      />
    );
  return <PlaylistFill size={16} className="text-border-alpha-33" />;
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
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(update);
    observer?.observe(el);
    if (el.firstElementChild) observer?.observe(el.firstElementChild);
    return () => {
      el.removeEventListener("scroll", update);
      observer?.disconnect();
    };
  }, []);

  const mask = `linear-gradient(to bottom, ${
    fade.top ? "transparent, black 16px" : "black"
  }, ${fade.bottom ? "black calc(100% - 16px), transparent" : "black"})`;

  return { ref, style: { maskImage: mask, WebkitMaskImage: mask } };
}

function playlistMeta(playlist: PinnedPlaylist, t: (key: string) => string): string {
  return isProtectedPlaylist(playlist.id)
    ? t("library.liked_songs")
    : t("common.playlist_kind");
}

export function SidebarLibrary({
  onMenuOpenChange,
}: {
  onMenuOpenChange?: (open: boolean) => void;
} = {}) {
  const { t } = useTranslation();
  const pinned = usePinnedPlaylistsStore((state) => state.items);
  const unpin = usePinnedPlaylistsStore((state) => state.unpin);
  const fade = useScrollFade();
  const { pathname, search } = useLocation();
  const current = pathname + search;
  const [menu, setMenu] = useState<{
    id: string;
    x: number;
    y: number;
  } | null>(null);

  const playlists = pinned.slice(0, SIDEBAR_PLAYLIST_LIMIT);

  const menuItems = (playlist: PinnedPlaylist): DropdownMenuItem[] => [
    {
      id: "unpin",
      label: t("common.unpin_from_sidebar"),
      icon: <LuPinOff size={15} />,
      onClick: () => unpin(playlist.id),
    },
  ];

  const menuPlaylist = menu
    ? playlists.find((playlist) => playlist.id === menu.id)
    : undefined;
  const activeMenuItems = menuPlaylist ? menuItems(menuPlaylist) : undefined;
  const menuOpen = Boolean(activeMenuItems?.length);

  useEffect(() => {
    onMenuOpenChange?.(menuOpen);
  }, [menuOpen, onMenuOpenChange]);
  useEffect(
    () => () => {
      onMenuOpenChange?.(false);
    },
    [onMenuOpenChange],
  );

  return (
    <>
      <div className="gm-divider mx-[8px] my-[16px] h-px shrink-0 bg-border-alpha-14" />

      <div className="gm-side-label flex shrink-0 items-center justify-between pb-[8px] pl-[10px] pr-[8px]">
        <span className="gm-hide-rail text-[10.5px] font-semibold uppercase tracking-[0.09em] text-text-tertiary">
          {t("common.sidebar.playlists")}
        </span>
        <button
          type="button"
          aria-label={t("common.sidebar.new_playlist")}
          title={t("common.sidebar.new_playlist")}
          onClick={() => useModalStore.getState().openCreatePlaylist()}
          className="grid h-[20px] w-[20px] shrink-0 cursor-pointer place-items-center rounded-[6px] border-0 bg-transparent p-0 text-text-tertiary transition-[background-color,color] duration-150 hover:bg-fill hover:text-text-primary"
        >
          <PlusLine size={14} />
        </button>
      </div>

      <div
        ref={fade.ref}
        style={fade.style}
        className="min-h-0 flex-1 overflow-y-auto pb-[6px]"
      >
        <div className="gm-playlist-list flex flex-col gap-[2px]">
          {playlists.map((playlist) => {
            const cover = (
              <div className="relative flex h-[34px] w-[34px] shrink-0 items-center justify-center overflow-hidden rounded-[7px] bg-border-alpha-14 shadow-[0_2px_8px_rgba(0,0,0,0.35)]">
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
              </div>
            );

            return (
              <Fragment key={playlist.id}>
                <Tooltip
                  content={playlist.title}
                  side="right"
                  sideOffset={12}
                  wrapperClassName="w-full"
                >
                  <Link
                    to={resolvePlaylistHref(playlist.id, playlist.href)}
                    aria-label={playlist.title}
                    aria-current={
                      resolvePlaylistHref(playlist.id, playlist.href) === current
                        ? "page"
                        : undefined
                    }
                    onContextMenu={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      setMenu({
                        id: playlist.id,
                        x: event.clientX,
                        y: event.clientY,
                      });
                    }}
                    className="gm-playlist-row flex w-full min-w-0 items-center gap-[10px] rounded-[9px] px-[8px] py-[4px] no-underline transition-colors duration-150 hover:bg-fill"
                  >
                    {cover}
                    <span className="gm-hide-rail flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-[13px] font-medium leading-[1.25] text-text-primary">
                        {playlist.title}
                      </span>
                      <span className="truncate text-[11px] leading-[1.25] text-text-tertiary">
                        {playlistMeta(playlist, t)}
                      </span>
                    </span>
                  </Link>
                </Tooltip>
              </Fragment>
            );
          })}
        </div>
      </div>

      {activeMenuItems?.length ? (
        <DropdownMenu
          trigger={<span />}
          items={activeMenuItems}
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
