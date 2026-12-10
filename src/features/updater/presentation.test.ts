import { describe, expect, it } from "vitest";
import { getUpdatePresentation } from "./presentation";

describe("getUpdatePresentation", () => {
  it("marks an equal version as a maintenance update", () => {
    expect(getUpdatePresentation("0.1.6", "0.1.6")).toEqual({
      isMaintenance: true,
      version: "0.1.6",
      showChangelog: false,
    });
  });

  it("ignores a leading v on either version", () => {
    expect(getUpdatePresentation("v0.1.6", "0.1.6").isMaintenance).toBe(true);
    expect(getUpdatePresentation("0.1.6", "v0.1.6").isMaintenance).toBe(true);
  });

  it("keeps the regular presentation for a new version", () => {
    expect(getUpdatePresentation("0.1.7", "0.1.6")).toEqual({
      isMaintenance: false,
      version: "0.1.7",
      showChangelog: true,
    });
  });
});
