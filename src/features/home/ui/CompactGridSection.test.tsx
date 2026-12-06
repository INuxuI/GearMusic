// @vitest-environment jsdom
import React, { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("framer-motion", () => {
  const cache: Record<string, any> = {};
  return {
    AnimatePresence: ({ children }: any) => <>{children}</>,
    motion: new Proxy(
      {},
      {
        get: (_target, prop: string) => {
          if (!cache[prop]) {
            cache[prop] = React.forwardRef(
              ({ children, ...props }: any, ref: any) => {
                const clean = { ...props };
                for (const key of [
                  "initial",
                  "animate",
                  "exit",
                  "transition",
                  "layoutId",
                ])
                  delete clean[key];
                return React.createElement(prop, { ref, ...clean }, children);
              },
            );
          }
          return cache[prop];
        },
      },
    ),
  };
});

vi.mock("@/features/player/ui/SongCardWithMenu", () => ({
  default: () => null,
}));

vi.mock("@/languages", () => ({
  useTranslation: () => ({
    t: (key: string) => {
      const dictionary: Record<string, string> = {
        "common.pin_to_sidebar": "Pin playlist",
        "common.unpin_from_sidebar": "Unpin playlist",
        "common.remove_from_library": "Remove from library",
      };
      return dictionary[key] ?? key;
    },
  }),
}));

import CompactGridSection from "./CompactGridSection";

const PLAYLIST = {
  id: "playlist-1",
  title: "Road trip",
  coverUrl: "",
};

function openMenu(target: Element): MouseEvent {
  const event = new MouseEvent("contextmenu", {
    bubbles: true,
    cancelable: true,
    clientX: 24,
    clientY: 48,
  });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

describe("CompactGridSection playlist context menu", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it("opens the playlist menu on right click instead of the browser menu", async () => {
    const onItemClick = vi.fn();
    const onPin = vi.fn();
    const onRemove = vi.fn();

    act(() => {
      root.render(
        <CompactGridSection
          title="Playlists"
          items={[PLAYLIST]}
          onItemClick={onItemClick}
          getMenuItems={() => [
            {
              id: "toggle-pin-sidebar",
              label: "Pin playlist",
              onClick: onPin,
            },
            {
              id: "remove-from-library",
              label: "Remove from library",
              danger: true,
              onClick: onRemove,
            },
          ]}
        />,
      );
    });

    const row = document.querySelector("button");
    expect(row).not.toBeNull();
    expect(row!.textContent).toContain("Road trip");

    const contextEvent = openMenu(row!);
    expect(contextEvent.defaultPrevented).toBe(true);

    const menu = document.querySelector("[data-dropdown-menu]");
    expect(menu).not.toBeNull();
    expect(menu!.textContent).toContain("Pin playlist");
    expect(menu!.textContent).toContain("Remove from library");

    const removeButton = [...menu!.querySelectorAll("button")].find((button) =>
      button.textContent?.includes("Remove from library"),
    );
    const dividers = menu!.querySelectorAll("[data-menu-divider]");
    expect(dividers).toHaveLength(1);
    expect(removeButton!.previousElementSibling).toBe(dividers[0]);

    const pinButton = [...menu!.querySelectorAll("button")].find((button) =>
      button.textContent?.includes("Pin playlist"),
    );
    expect(pinButton).toBeDefined();
    await act(async () => {
      pinButton!.click();
      await Promise.resolve();
    });

    expect(onPin).toHaveBeenCalledTimes(1);
    expect(onItemClick).not.toHaveBeenCalled();
  });

  it("keeps left click navigation untouched", () => {
    const onItemClick = vi.fn();

    act(() => {
      root.render(
        <CompactGridSection
          title="Playlists"
          items={[PLAYLIST]}
          onItemClick={onItemClick}
          getMenuItems={() => [
            { id: "pin", label: "Pin playlist", onClick: vi.fn() },
          ]}
        />,
      );
    });

    act(() => {
      document.querySelector("button")!.click();
    });

    expect(onItemClick).toHaveBeenCalledWith(PLAYLIST);
  });

  it("does not open a menu when the section has no menu items", () => {
    act(() => {
      root.render(
        <CompactGridSection
          title="Playlists"
          items={[PLAYLIST]}
          onItemClick={vi.fn()}
        />,
      );
    });

    const contextEvent = openMenu(document.querySelector("button")!);

    expect(contextEvent.defaultPrevented).toBe(false);
    expect(document.querySelector("[data-dropdown-menu]")).toBeNull();
  });
});
