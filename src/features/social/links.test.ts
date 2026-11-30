import { describe, expect, it } from "vitest";
import { isSafeHttpUrl, sanitizeLinks } from "./links";

describe("profile links", () => {
  it("accepts http and https URLs", () => {
    expect(isSafeHttpUrl("https://example.com/profile")).toBe(true);
    expect(isSafeHttpUrl("http://example.com")).toBe(true);
  });

  it("rejects script, data and file URLs", () => {
    expect(isSafeHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeHttpUrl("data:text/html,<script>alert(1)</script>")).toBe(
      false,
    );
    expect(isSafeHttpUrl("file:///C:/Windows/System32/calc.exe")).toBe(false);
  });

  it("drops malformed entries and keeps a readable label", () => {
    expect(
      sanitizeLinks([
        { label: "Site", url: "https://example.com" },
        { label: "Bad", url: "javascript:alert(1)" },
        { label: "", url: "https://fallback.example" },
        null,
        "nope",
      ]),
    ).toEqual([
      { label: "Site", url: "https://example.com" },
      { label: "https://fallback.example", url: "https://fallback.example" },
    ]);
  });
});
