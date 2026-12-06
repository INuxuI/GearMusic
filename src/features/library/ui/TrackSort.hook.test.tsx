// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import {
  useTrackSort,
  type TrackSortOption,
  type TrackSortState,
} from "./TrackSort";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

interface TestTrack {
  title: string;
  durationMs: number;
  playCount: number;
}

const tracks: TestTrack[] = [
  { title: "b", durationMs: 2_000, playCount: 1 },
  { title: "a", durationMs: 1_000, playCount: 2 },
];

const NO_EXTRA_OPTIONS: TrackSortOption[] = [];

function renderSort(extraOptions: TrackSortOption[] = NO_EXTRA_OPTIONS) {
  let state: TrackSortState<TestTrack> | null = null;
  const root = createRoot(document.createElement("div"));

  function Test({ sortKey }: { sortKey: string }) {
    state = useTrackSort(tracks, sortKey, extraOptions);
    return null;
  }

  act(() => root.render(<Test sortKey="playlist-1" />));

  return {
    get current(): TrackSortState<TestTrack> {
      if (!state) throw new Error("hook not rendered");
      return state;
    },
    setKey: (sortKey: string) =>
      act(() => root.render(<Test sortKey={sortKey} />)),
    unmount: () => act(() => root.unmount()),
  };
}

describe("useTrackSort direction", () => {
  it("flips the order when the same option is picked twice", () => {
    const sort = renderSort();
    expect(sort.current.sorted.map((track) => track.title)).toEqual(["b", "a"]);

    act(() => sort.current.setOption("title"));
    expect(sort.current.reversed).toBe(false);
    expect(sort.current.sorted.map((track) => track.title)).toEqual(["a", "b"]);

    act(() => sort.current.setOption("title"));
    expect(sort.current.reversed).toBe(true);
    expect(sort.current.sorted.map((track) => track.title)).toEqual(["b", "a"]);

    act(() => sort.current.setOption("title"));
    expect(sort.current.reversed).toBe(false);
    expect(sort.current.sorted.map((track) => track.title)).toEqual(["a", "b"]);

    sort.unmount();
  });

  it("starts a new option from its natural order", () => {
    const sort = renderSort();
    act(() => sort.current.setOption("title"));
    act(() => sort.current.setOption("title"));
    expect(sort.current.reversed).toBe(true);

    act(() => sort.current.setOption("duration"));
    expect(sort.current.reversed).toBe(false);
    expect(sort.current.sorted.map((track) => track.title)).toEqual(["a", "b"]);

    sort.unmount();
  });

  it("resets the direction when the list key changes", () => {
    const sort = renderSort();
    act(() => sort.current.setOption("title"));
    act(() => sort.current.setOption("title"));
    expect(sort.current.reversed).toBe(true);

    sort.setKey("playlist-2");
    expect(sort.current.option).toBe("default");
    expect(sort.current.reversed).toBe(false);
    expect(sort.current.sorted.map((track) => track.title)).toEqual(["b", "a"]);

    sort.unmount();
  });

  it("hides YouTube order unless the caller asks for it", () => {
    const sort = renderSort();
    expect(sort.current.options).toEqual([
      "default",
      "manual",
      "title",
      "duration",
    ]);

    sort.unmount();
  });

  it("lists every option only once when callers repeat base options", () => {
    const sort = renderSort(["youtube", "manual"]);
    expect(sort.current.options).toEqual([
      "default",
      "youtube",
      "manual",
      "title",
      "duration",
    ]);

    sort.unmount();
  });
});
