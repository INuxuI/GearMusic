import { afterEach, describe, expect, it, vi } from "vitest";

const openMock = vi.hoisted(() => {
  const open = vi.fn();
  (globalThis as unknown as { indexedDB: unknown }).indexedDB = { open };
  return open;
});

import { gearmusicDb } from "./gearmusicDb";
import type { Track } from "@/shared/types";

const track: Track = {
  id: "blocked-track",
  title: "Blocked",
  artists: "Artist",
  durationMs: 1000,
  coverUrl: "",
  playCount: 0,
};

function createFakeDb() {
  let markRequestSuccess: () => void = () => {};
  const requestSucceeded = new Promise<void>((resolve) => {
    markRequestSuccess = resolve;
  });

  const tx = {
    oncomplete: null as (() => void) | null,
    onerror: null as (() => void) | null,
    onabort: null as (() => void) | null,
    objectStore: () => ({
      put: () => {
        const request: { onsuccess?: () => void } = {};
        queueMicrotask(() => {
          request.onsuccess?.();
          markRequestSuccess();
        });
        return request;
      },
    }),
  };
  const db = {
    transaction: () => tx,
    close: () => {},
  };

  return {
    db,
    requestSucceeded,
    complete: () => tx.oncomplete?.(),
  };
}

describe("gearmusicDb open lifecycle", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    openMock.mockReset();
    (gearmusicDb as unknown as { dbPromise: unknown }).dbPromise = null;
  });

  it("rejects instead of hanging when the database upgrade is blocked", async () => {
    openMock.mockImplementation(() => {
      const request: {
        error: Error;
        onblocked?: () => void;
      } = { error: new Error("blocked") };
      queueMicrotask(() => request.onblocked?.());
      return request;
    });

    const result = await Promise.race([
      gearmusicDb.putTrack(track),
      new Promise((resolve) => setTimeout(() => resolve("timeout"), 250)),
    ]);

    expect(result).not.toBe("timeout");
  });

  it("waits for the transaction to commit before resolving a write", async () => {
    const fake = createFakeDb();
    openMock.mockImplementation(() => {
      const request: {
        result?: unknown;
        onsuccess?: () => void;
      } = {};
      queueMicrotask(() => {
        request.result = fake.db;
        request.onsuccess?.();
      });
      return request;
    });

    let settled = false;
    const write = gearmusicDb.putTrack(track).then(() => {
      settled = true;
    });

    await fake.requestSucceeded;
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(settled).toBe(false);

    fake.complete();
    await write;
    expect(settled).toBe(true);
  });
});
