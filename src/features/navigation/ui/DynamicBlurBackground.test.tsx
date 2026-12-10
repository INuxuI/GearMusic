import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

const activeCover = vi.hoisted(() => ({
  cover: { kind: "ready", src: "https://cdn.example/a.jpg" } as {
    kind: string;
    src?: string;
    crossOrigin?: "anonymous";
  },
}));

vi.mock("../hooks/useActiveBackgroundCover", () => ({
  useActiveBackgroundCover: () => ({
    cover: activeCover.cover,
    pageBackdropOptions: undefined,
  }),
}));

vi.mock("./PageCoverBackdrop", () => ({
  default: ({ coverSrc }: { coverSrc: string | null }) => (
    <div data-testid="backdrop" data-src={coverSrc ?? ""} />
  ),
}));

import { DynamicBlurBackground } from "./DynamicBlurBackground";

async function render(root: Root) {
  await act(async () => {
    root.render(<DynamicBlurBackground />);
  });
}

function backdropSrc(container: HTMLElement): string | null {
  return (
    container
      .querySelector<HTMLElement>('[data-testid="backdrop"]')
      ?.getAttribute("data-src") ?? null
  );
}

describe("DynamicBlurBackground", () => {
  let container: HTMLDivElement;
  let root: Root;
  let focused: boolean;

  beforeEach(() => {
    focused = false;
    vi.spyOn(document, "hasFocus").mockImplementation(() => focused);
    activeCover.cover = { kind: "ready", src: "https://cdn.example/a.jpg" };
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  it("keeps the mounted cover while unfocused and catches up on focus", async () => {
    await render(root);
    // A first cover still mounts even if the window started in the background.
    expect(backdropSrc(container)).toBe("https://cdn.example/a.jpg");

    activeCover.cover = { kind: "ready", src: "https://cdn.example/b.jpg" };
    await render(root);
    expect(backdropSrc(container)).toBe("https://cdn.example/a.jpg");

    focused = true;
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(backdropSrc(container)).toBe("https://cdn.example/b.jpg");
  });
});
