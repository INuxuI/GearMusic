import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

const mocks = vi.hoisted(() => ({
  loadCoverElement: vi.fn(),
  loadCoverElementSized: vi.fn(),
  extractColorsFromImage: vi.fn(),
}));

vi.mock("@/features/covers/lib/coverArt", () => ({
  loadCoverElement: mocks.loadCoverElement,
  loadCoverElementSized: mocks.loadCoverElementSized,
}));

vi.mock("@/features/home/lib/extractFluidColors", () => ({
  DEFAULT_FLUID_COLORS: {
    color1: "rgb(20, 22, 28)",
    color2: "rgb(120, 140, 175)",
    logoColor: "rgb(235, 242, 250)",
  },
  extractColorsFromImage: mocks.extractColorsFromImage,
}));

import {
  clearFluidColorCache,
  useCoverFluidColors,
  type CoverFluidColorsOptions,
} from "./useCoverFluidColors";

interface Colors {
  color1: string;
  color2: string;
  logoColor: string;
}

let lastColors: Colors | null = null;

function Harness({
  url,
  options,
}: {
  url: string | undefined;
  options?: CoverFluidColorsOptions;
}) {
  lastColors = useCoverFluidColors(url, options);
  return null;
}

async function render(
  root: Root,
  url: string | undefined,
  options?: CoverFluidColorsOptions,
) {
  await act(async () => {
    root.render(<Harness url={url} options={options} />);
  });
  await act(async () => {
    await Promise.resolve();
  });
}

describe("useCoverFluidColors", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    clearFluidColorCache();
    mocks.loadCoverElement.mockReset();
    mocks.loadCoverElementSized.mockReset();
    mocks.extractColorsFromImage.mockReset();
    mocks.loadCoverElement.mockResolvedValue(null);
    mocks.loadCoverElementSized.mockResolvedValue(null);
    mocks.extractColorsFromImage.mockImplementation(
      (img: { src?: string }): Colors => {
        const value = img.src ?? "";
        return { color1: value, color2: value, logoColor: value };
      },
    );
    lastColors = null;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it("defers extraction while disabled and runs it when enabled", async () => {
    const url = "https://i1.sndcdn.com/artworks-abc-t500x500.jpg";
    await render(root, url, { enabled: false, sourcePx: 96 });
    expect(mocks.loadCoverElementSized).not.toHaveBeenCalled();
    expect(mocks.loadCoverElement).not.toHaveBeenCalled();

    mocks.loadCoverElementSized.mockResolvedValue({ src: "sized" });
    await render(root, url, { enabled: true, sourcePx: 96 });

    expect(mocks.loadCoverElementSized).toHaveBeenCalledTimes(1);
    expect(mocks.loadCoverElementSized).toHaveBeenCalledWith(url, 96);
    expect(mocks.loadCoverElement).not.toHaveBeenCalled();
    expect(lastColors).toEqual({
      color1: "sized",
      color2: "sized",
      logoColor: "sized",
    });
  });

  it("uses the full cover loader when no source size is requested", async () => {
    const url = "https://example.com/cover.jpg";
    mocks.loadCoverElement.mockResolvedValue({ src: "full" });
    await render(root, url);

    expect(mocks.loadCoverElement).toHaveBeenCalledWith(url);
    expect(mocks.loadCoverElementSized).not.toHaveBeenCalled();
  });

  it("bounds the palette cache instead of accumulating covers", async () => {
    mocks.loadCoverElementSized.mockImplementation((url: string) =>
      Promise.resolve({ src: url }),
    );

    for (let index = 0; index < 70; index += 1) {
      await render(root, `https://example.com/${index}.jpg`, {
        sourcePx: 96,
      });
    }
    const afterFill = mocks.loadCoverElementSized.mock.calls.length;
    expect(afterFill).toBe(70);

    await render(root, "https://example.com/0.jpg", { sourcePx: 96 });
    expect(mocks.loadCoverElementSized).toHaveBeenCalledTimes(afterFill + 1);

    await render(root, "https://example.com/69.jpg", { sourcePx: 96 });
    expect(mocks.loadCoverElementSized).toHaveBeenCalledTimes(afterFill + 1);
  });
});
