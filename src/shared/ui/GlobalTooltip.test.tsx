import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

import GlobalTooltip from "./GlobalTooltip";

async function waitFor(predicate: () => boolean) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (predicate()) return;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
  }
  throw new Error("Timed out waiting for the DOM to update");
}

describe("GlobalTooltip title neutralization", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const renderButton = (title: string, ariaLabel?: string) => {
    act(() => {
      root.render(
        <>
          <GlobalTooltip />
          <button type="button" title={title} aria-label={ariaLabel}>
            Library
          </button>
        </>,
      );
    });
  };

  it("refreshes an accessible label it created when the title changes", async () => {
    renderButton("Save to library");
    const button = document.querySelector("button");
    expect(button?.getAttribute("data-tooltip")).toBe("Save to library");
    expect(button?.getAttribute("aria-label")).toBe("Save to library");

    renderButton("Remove from library");

    await waitFor(
      () => button?.getAttribute("data-tooltip") === "Remove from library",
    );
    expect(button?.getAttribute("aria-label")).toBe("Remove from library");
    expect(button?.hasAttribute("title")).toBe(false);
  });

  it("keeps an explicit aria-label when the title changes", async () => {
    renderButton("Open menu", "More options");
    const button = document.querySelector("button");
    expect(button?.getAttribute("aria-label")).toBe("More options");

    renderButton("Close menu", "More options");

    await waitFor(() => button?.getAttribute("data-tooltip") === "Close menu");
    expect(button?.getAttribute("aria-label")).toBe("More options");
  });
});
