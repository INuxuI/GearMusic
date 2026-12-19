// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const motionCache: Record<string, any> = {};
vi.mock("framer-motion", () => ({
  AnimatePresence: ({ children }: any) => <>{children}</>,
  motion: new Proxy(
    {},
    {
      get: (_target, prop: string) => {
        if (!motionCache[prop]) {
          motionCache[prop] = React.forwardRef(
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
        return motionCache[prop];
      },
    },
  ),
}));

vi.mock("@/features/navigation/ui/WindowControls", () => ({
  default: () => <div data-testid="window-controls" />,
  WINDOW_CONTROLS_LAYOUT_ID: "window-controls",
  WINDOW_CONTROLS_MORPH: {},
}));

vi.mock("@/languages", () => ({
  useTranslation: () => ({
    t: (key: string) =>
      ({
        "common.search": "Rechercher",
        "common.search_placeholder": "Rechercher un titre…",
      })[key] ?? key,
  }),
}));

import { Header } from "./Header";

let mounted: { container: HTMLDivElement; root: Root } | null = null;

function renderHeader(props: {
  searchOpen?: boolean;
  onSearchToggle?: () => void;
  showSearch?: boolean;
}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(<Header {...props} />);
  });
  mounted = { container, root };
  return container;
}

describe("Header", () => {
  afterEach(() => {
    if (mounted) {
      act(() => mounted?.root.unmount());
      mounted.container.remove();
      mounted = null;
    }
    document.documentElement.classList.remove("mobile-mode");
  });

  it("renders a search trigger and the window controls without history arrows", () => {
    const onSearchToggle = vi.fn();
    const container = renderHeader({ searchOpen: false, onSearchToggle });

    expect(container.querySelector('[data-testid="history-nav"]')).toBeNull();
    expect(
      container.querySelector('[data-testid="window-controls"]'),
    ).not.toBeNull();

    const trigger = container.querySelector(
      'button[aria-label="Rechercher"]',
    ) as HTMLButtonElement | null;
    expect(trigger).not.toBeNull();
    expect(trigger!.getAttribute("aria-expanded")).toBe("false");
    expect(container.textContent).toContain("Rechercher un titre…");
    expect(container.textContent).toMatch(/⌘K|Ctrl K/);

    act(() => trigger!.click());
    expect(onSearchToggle).toHaveBeenCalledTimes(1);
  });

  it("centers the search pill between two equal side columns", () => {
    const container = renderHeader({ searchOpen: false, onSearchToggle: vi.fn() });
    const header = container.querySelector("header")!;
    expect(header.className).toContain("grid-cols-[1fr_auto_1fr]");

    const leftSpacer = header.querySelector('[aria-hidden="true"]');
    expect(leftSpacer).not.toBeNull();
    expect(leftSpacer!.className).toContain("col-start-1");

    const trigger = container.querySelector(
      'button[aria-label="Rechercher"]',
    ) as HTMLButtonElement | null;
    expect(trigger).not.toBeNull();
    expect(trigger!.className).toContain("col-start-2");

    const controlsCell = container
      .querySelector('[data-testid="window-controls"]')!
      .closest(".col-start-3");
    expect(controlsCell).not.toBeNull();
  });

  it("hands the search pill over to the popup while search is open", () => {
    const container = renderHeader({ searchOpen: true, onSearchToggle: vi.fn() });
    expect(
      container.querySelector('button[aria-label="Rechercher"]'),
    ).toBeNull();
    expect(
      container.querySelector('[data-testid="window-controls"]'),
    ).not.toBeNull();
  });

  it("hides the desktop search trigger in mobile mode", () => {
    document.documentElement.classList.add("mobile-mode");
    const container = renderHeader({ searchOpen: false, onSearchToggle: vi.fn() });
    expect(
      container.querySelector('button[aria-label="Rechercher"]'),
    ).toBeNull();
    expect(
      container.querySelector('[data-testid="window-controls"]'),
    ).not.toBeNull();
  });

  it("does not render history arrows outside the dashboard either", () => {
    const container = renderHeader({
      showSearch: false,
      onSearchToggle: vi.fn(),
    });
    expect(container.querySelector('[data-testid="history-nav"]')).toBeNull();
    expect(
      container.querySelector('[data-testid="window-controls"]'),
    ).not.toBeNull();
  });
});
