import { describe, expect, it } from "vitest";
import {
  HOST_TIMEOUT_MS,
  LISTENER_TTL_MS,
  activeListeners,
  hostTimedOut,
  upsertListener,
} from "./presence";

describe("Listen Together listener presence", () => {
  it("drops listeners that stopped sending heartbeats", () => {
    const now = 100_000;
    const listeners = [
      { id: "recent", name: "Recent" },
      { id: "stale", name: "Stale" },
      { id: "unknown", name: "Unknown" },
    ];
    const lastSeen = new Map([
      ["recent", now - 1_000],
      ["stale", now - LISTENER_TTL_MS - 1],
    ]);

    expect(activeListeners(listeners, lastSeen, now)).toEqual([
      { id: "recent", name: "Recent" },
    ]);
  });

  it("detects a host that stopped publishing room state", () => {
    expect(hostTimedOut(null, 100_000)).toBe(false);
    expect(hostTimedOut(100_000 - HOST_TIMEOUT_MS, 100_000)).toBe(false);
    expect(hostTimedOut(100_000 - HOST_TIMEOUT_MS - 1, 100_000)).toBe(true);
  });

  it("adds a new listener and refreshes the name of a known one", () => {
    const initial = [{ id: "a", name: "Old" }];

    expect(upsertListener(initial, { id: "b", name: "New" })).toEqual([
      { id: "a", name: "Old" },
      { id: "b", name: "New" },
    ]);
    expect(upsertListener(initial, { id: "a", name: "Renamed" })).toEqual([
      { id: "a", name: "Renamed" },
    ]);
    expect(upsertListener(initial, { id: "a", name: "Old" })).toBe(initial);
  });
});
