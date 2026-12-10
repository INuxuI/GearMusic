import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import styles from "./AmbientBackground.module.css";

const palette = vi.hoisted(() => ({
  calls: [] as Array<{
    url?: string;
    options?: { enabled?: boolean; sourcePx?: number };
  }>,
}));

vi.mock("../lib/coverPalette", () => ({
  useCoverPalette: (
    url: string | undefined,
    options?: { enabled?: boolean; sourcePx?: number },
  ) => {
    palette.calls.push({ url, options });
    return {
      base: [10, 20, 30],
      accent: [40, 50, 60],
      highlight: [70, 80, 90],
    };
  },
  rgbString: (rgb: number[], alpha?: number) =>
    alpha === undefined
      ? `rgb(${rgb.join(", ")})`
      : `rgba(${rgb.join(", ")}, ${alpha})`,
}));

import { AmbientBackground } from "./AmbientBackground";

async function render(root: Root, coverUrl?: string) {
  await act(async () => {
    root.render(<AmbientBackground variant="aurora" coverUrl={coverUrl} />);
  });
}

function coverLayer(container: HTMLElement): HTMLElement | undefined {
  return Array.from(container.querySelectorAll<HTMLElement>("div")).find(
    (element) => element.classList.contains(styles.cover),
  );
}

describe("AmbientBackground", () => {
  let container: HTMLDivElement;
  let root: Root;
  let focused: boolean;

  beforeEach(() => {
    focused = true;
    vi.spyOn(document, "hasFocus").mockImplementation(() => focused);
    palette.calls.length = 0;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  it("freezes artwork and palette while another window owns focus", async () => {
    await render(root, "https://cdn.example/a.jpg");

    expect(coverLayer(container)?.style.backgroundImage).toContain("a.jpg");
    expect(palette.calls.at(-1)).toMatchObject({
      url: "https://cdn.example/a.jpg",
      options: { enabled: true, sourcePx: 256 },
    });

    focused = false;
    await act(async () => {
      window.dispatchEvent(new Event("blur"));
    });
    await render(root, "https://cdn.example/b.jpg");

    // The heavy layer stays on the old artwork while unfocused ...
    expect(coverLayer(container)?.style.backgroundImage).toContain("a.jpg");
    expect(palette.calls.at(-1)?.options?.enabled).toBe(false);
    expect(container.firstElementChild?.className).toContain(styles.sleeping);

    // ... and adopts the latest cover as soon as focus returns.
    focused = true;
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });

    expect(coverLayer(container)?.style.backgroundImage).toContain("b.jpg");
    expect(palette.calls.at(-1)).toMatchObject({
      url: "https://cdn.example/b.jpg",
      options: { enabled: true, sourcePx: 256 },
    });
    expect(container.firstElementChild?.className).not.toContain(
      styles.sleeping,
    );
  });
});
