import { describe, expect, it } from "vitest";
import { normalized, parseRgb, rgbString } from "./coverPalette";

describe("cover palette helpers", () => {
  it("parses rgb() strings into triplets", () => {
    expect(parseRgb("rgb(120, 140, 175)")).toEqual([120, 140, 175]);
    expect(parseRgb("rgb(0, 255, 12)")).toEqual([0, 255, 12]);
  });

  it("falls back to a neutral color for invalid input", () => {
    expect(parseRgb("not a color")).toEqual([120, 140, 175]);
  });

  it("builds css colors and normalized shader colors", () => {
    expect(rgbString([10, 20, 30], 0.5)).toBe("rgba(10, 20, 30, 0.5)");
    expect(normalized([255, 128, 0])).toEqual([1, 128 / 255, 0]);
  });
});
