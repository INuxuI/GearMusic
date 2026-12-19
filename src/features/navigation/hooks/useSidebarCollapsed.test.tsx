// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  SIDEBAR_COLLAPSED_STORAGE_KEY,
  SIDEBAR_WIDTH_COLLAPSED,
  SIDEBAR_WIDTH_EXPANDED,
  useSidebarCollapsed,
} from "./useSidebarCollapsed";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let Probe: React.FC;

function mount() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(<Probe />);
  });
  return { container, root };
}

describe("useSidebarCollapsed", () => {
  let mounted: { container: HTMLDivElement; root: Root } | null = null;

  beforeEach(() => {
    localStorage.clear();
    Probe = function Probe() {
      const { collapsed, toggle, width } = useSidebarCollapsed();
      return (
        <button type="button" onClick={toggle} data-width={width}>
          {collapsed ? "collapsed" : "expanded"}
        </button>
      );
    };
  });

  afterEach(() => {
    if (mounted) {
      act(() => mounted?.root.unmount());
      mounted.container.remove();
      mounted = null;
    }
  });

  it("defaults to expanded and toggles to collapsed", () => {
    mounted = mount();
    const button = mounted.container.querySelector("button")!;
    expect(button.textContent).toBe("expanded");
    expect(button.dataset.width).toBe(String(SIDEBAR_WIDTH_EXPANDED));

    act(() => {
      button.click();
    });
    expect(button.textContent).toBe("collapsed");
    expect(button.dataset.width).toBe(String(SIDEBAR_WIDTH_COLLAPSED));
    expect(localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY)).toBe("1");

    act(() => {
      button.click();
    });
    expect(button.textContent).toBe("expanded");
    expect(localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY)).toBe("0");
  });

  it("restores the persisted collapsed state", () => {
    localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, "1");
    mounted = mount();
    const button = mounted.container.querySelector("button")!;
    expect(button.textContent).toBe("collapsed");
    expect(button.dataset.width).toBe(String(SIDEBAR_WIDTH_COLLAPSED));
  });
});
