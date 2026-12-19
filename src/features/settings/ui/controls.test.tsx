// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@/languages", () => ({
  getTranslationsForAllLocales: () => [],
}));

vi.mock("@/shared/ui", () => ({
  PANEL_FILL_CLASS: "rounded-item bg-fill",
}));

import {
  SegmentedControl,
  SettingBlock,
  SettingRow,
  SettingSection,
} from "./controls";

let mounted: { container: HTMLDivElement; root: Root } | null = null;

function render(node: React.ReactNode) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(node);
  });
  mounted = { container, root };
  return container;
}

describe("settings controls", () => {
  afterEach(() => {
    if (mounted) {
      act(() => mounted?.root.unmount());
      mounted.container.remove();
      mounted = null;
    }
    vi.restoreAllMocks();
  });

  it("renders sections as dashboard glass panels with compact rows", () => {
    const container = render(
      <SettingSection label="Lecture" action={<button>Action</button>}>
        <SettingRow
          title="Titre visible"
          description="Description visible"
          control={<button>Toggle</button>}
        />
        <SettingBlock
          title="Bloc visible"
          description="Description du bloc"
          searchQuery="introuvable"
        >
          <span>Contenu caché</span>
        </SettingBlock>
      </SettingSection>,
    );

    const section = container.querySelector("[data-settings-section]")!;
    expect(section).toBeTruthy();
    const heading = section.querySelector("h2")!;
    expect(heading.textContent).toBe("Lecture");
    expect(heading.className).toContain("text-[17px]");
    expect(heading.className).toContain("font-semibold");
    expect(section.textContent).toContain("Action");

    const panel = section.querySelector("[data-settings-card]")!;
    expect(panel.className).toContain("rounded-[18px]");
    expect(panel.className).toContain("border-border-alpha-14");
    expect(panel.className).toContain("bg-bg-glass");
    expect(panel.className).toContain("p-[7px]");
    expect(panel.className).toContain("backdrop-blur-[26px]");
    expect(panel.className).toContain("backdrop-saturate-[1.35]");

    const row = panel.querySelector("[data-mobile-setting-row]")!;
    expect(row.className).toContain("rounded-[12px]");
    expect(row.className).toContain("px-[12px]");
    expect(row.className).toContain("hover:bg-fill");
    expect(row.textContent).toContain("Titre visible");
    expect(row.textContent).toContain("Description visible");
    expect(row.textContent).toContain("Toggle");

    expect(panel.textContent).not.toContain("Bloc visible");
    expect(panel.textContent).not.toContain("Contenu caché");
  });

  it("styles segmented controls like dashboard segments and reports changes", () => {
    const onChange = vi.fn();
    const container = render(
      <SegmentedControl
        ariaLabel="Période"
        value="week"
        onChange={onChange}
        options={[
          { value: "week", label: "7 jours" },
          { value: "month", label: "30 jours" },
        ]}
      />,
    );

    const group = container.querySelector('[role="group"]')!;
    expect(group.className).toContain("rounded-[9px]");
    expect(group.className).toContain("border-border-alpha-14");
    expect(group.className).toContain("bg-fill");
    expect(group.className).toContain("p-[2px]");

    const [week, month] = [
      ...group.querySelectorAll<HTMLButtonElement>("button"),
    ];
    expect(week.getAttribute("aria-pressed")).toBe("true");
    expect(month.getAttribute("aria-pressed")).toBe("false");
    expect(
      [...week.querySelectorAll("span")].some((span) =>
        span.className.includes("bg-fill-strong"),
      ),
    ).toBe(true);
    expect(
      [...week.querySelectorAll("span")].some((span) =>
        span.className.includes(
          "shadow-[0_1px_0_rgba(255,255,255,0.08)_inset]",
        ),
      ),
    ).toBe(true);

    act(() => month.click());
    expect(onChange).toHaveBeenCalledWith("month");
  });
});
