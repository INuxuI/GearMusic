import { describe, expect, it } from "vitest";
import { parseRawLyrics } from "./lyricsParser";

const plainTtml = `<?xml version="1.0" encoding="UTF-8"?>
<tt xmlns="http://www.w3.org/ns/ttml" xml:lang="en">
  <head><metadata><translations><p>Translated line</p></translations></metadata></head>
  <body>
    <div>
      <p>Parallelograms</p>
      <p>Parallelograms</p>
      <p></p>
      <p>Rhomboids, <span>cylinders</span> &amp; spheres</p>
      <p>Line one<br/>Line two</p>
    </div>
  </body>
</tt>`;

const syncedTtml = `<?xml version="1.0" encoding="UTF-8"?>
<tt xmlns="http://www.w3.org/ns/ttml" xml:lang="en">
  <body>
    <div>
      <p begin="00:01.000" end="00:03.500">First line</p>
      <p begin="00:04.000" end="00:06.000">Second line</p>
    </div>
  </body>
</tt>`;

describe("parseRawLyrics ttml", () => {
  it("returns untimed lines for plain ttml without timing", () => {
    const parsed = parseRawLyrics(plainTtml, "ttml");

    expect(parsed.braccatoLyrics.map((line) => line.words)).toEqual([
      "Parallelograms",
      "Parallelograms",
      "Rhomboids, cylinders & spheres",
      "Line one",
      "Line two",
    ]);
    expect(
      parsed.braccatoLyrics.every(
        (line) => line.startTimeMs === 0 && line.durationMs === 0,
      ),
    ).toBe(true);
    expect(parsed.syncedLines).toHaveLength(5);
    expect(parsed.plainLyrics).toBe(
      "Parallelograms\nParallelograms\nRhomboids, cylinders & spheres\nLine one\nLine two",
    );
  });

  it("never emits NaN timings when a richsync line has no end time", () => {
    const raw = JSON.stringify([
      { ts: 1, te: 2, l: [{ c: "Hello", o: 1 }, { c: " world", o: 1.5 }] },
      { ts: 3, l: [{ c: "No end", o: 3 }] },
    ]);

    const parsed = parseRawLyrics(raw, "richsync");

    expect(parsed.syncedLines).toHaveLength(2);
    for (const line of parsed.syncedLines) {
      expect(Number.isNaN(line.timeMs)).toBe(false);
      expect(Number.isNaN(line.durationMs)).toBe(false);
      for (const word of line.words ?? []) {
        expect(Number.isNaN(word.timeMs)).toBe(false);
        expect(Number.isNaN(word.endMs)).toBe(false);
      }
    }
    expect(parsed.syncedLines[1].durationMs).toBe(0);
  });

  it("skips richsync lines without a numeric start time", () => {
    const raw = JSON.stringify([
      { ts: 1, te: 2, l: [{ c: "Kept", o: 1 }] },
      { te: 4, l: [{ c: "No start", o: 3 }] },
    ]);

    const parsed = parseRawLyrics(raw, "richsync");

    expect(parsed.syncedLines.map((line) => line.text)).toEqual(["Kept"]);
  });

  it("keeps timing for synced ttml", () => {
    const parsed = parseRawLyrics(syncedTtml, "ttml");

    expect(
      parsed.braccatoLyrics.map((line) => ({
        words: line.words,
        startTimeMs: line.startTimeMs,
        durationMs: line.durationMs,
      })),
    ).toEqual([
      { words: "First line", startTimeMs: 1000, durationMs: 2500 },
      { words: "Second line", startTimeMs: 4000, durationMs: 2000 },
    ]);
  });
});
