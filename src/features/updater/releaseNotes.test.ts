import { describe, expect, it } from "vitest";
import { selectReleaseNotes } from "./releaseNotes";

function bodyWithSections(): string {
  return [
    "Maintenance update for GearMusic 0.1.6",
    "",
    "- English body",
    "",
    "<!-- notes:fr",
    "Mise à jour de maintenance",
    "",
    "- Note française",
    "-->",
    "",
    "<!-- notes:en",
    "Maintenance update",
    "",
    "- English section",
    "-->",
    "",
    "<!-- build:2 -->",
  ].join("\n");
}

describe("selectReleaseNotes", () => {
  it("returns the section matching the selected locale", () => {
    expect(selectReleaseNotes(bodyWithSections(), "fr")).toBe(
      "Mise à jour de maintenance\n\n- Note française",
    );
  });

  it("falls back to English when the locale has no section", () => {
    expect(selectReleaseNotes(bodyWithSections(), "de")).toBe(
      "Maintenance update\n\n- English section",
    );
  });

  it("returns the raw body when it has no notes sections", () => {
    const body = "Maintenance update\n\n- One fix\n\n<!-- build:3 -->";
    expect(selectReleaseNotes(body, "fr")).toBe(body);
  });

  it("ignores empty sections and keeps the first non-empty one", () => {
    const body = [
      "<!-- notes:fr",
      "   ",
      "-->",
      "",
      "<!-- notes:fr",
      "Version française",
      "-->",
      "<!-- notes:en",
      "English",
      "-->",
    ].join("\n");

    expect(selectReleaseNotes(body, "fr")).toBe("Version française");
  });

  it("returns undefined for an empty body", () => {
    expect(selectReleaseNotes(undefined, "fr")).toBeUndefined();
    expect(selectReleaseNotes("   ", "fr")).toBeUndefined();
  });
});
