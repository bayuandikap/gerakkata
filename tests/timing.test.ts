import { describe, expect, it } from "vitest";
import {
  buildSceneTimeline,
  buildWordTimeline,
  estimateWordTimings,
  normalizeWordTimings,
  splitTextIntoWords,
} from "../src/lib/media/timing";

describe("splitTextIntoWords", () => {
  it("splits whitespace and ignores empty tokens", () => {
    expect(splitTextIntoWords("  Satu   ide,  jadi  video. ")).toEqual([
      "Satu",
      "ide,",
      "jadi",
      "video.",
    ]);
  });

  it("returns an empty array for blank text", () => {
    expect(splitTextIntoWords("   ")).toEqual([]);
  });
});

describe("estimateWordTimings", () => {
  it("covers the full duration and keeps words ordered", () => {
    const words = estimateWordTimings("satu ide jadi video", 4000);
    expect(words).toHaveLength(4);
    expect(words[0].startMs).toBe(0);
    expect(words[3].endMs).toBe(4000);
    for (let i = 1; i < words.length; i++) {
      expect(words[i].startMs).toBe(words[i - 1].endMs);
      expect(words[i].endMs).toBeGreaterThan(words[i].startMs);
    }
  });

  it("weights longer words with more time", () => {
    const words = estimateWordTimings("a plankton", 1100);
    expect(words[1].endMs - words[1].startMs).toBeGreaterThan(words[0].endMs - words[0].startMs);
  });
});

describe("normalizeWordTimings", () => {
  it("clamps out-of-range values, sorts, and removes overlaps", () => {
    const normalized = normalizeWordTimings(
      [
        { word: "kedua", startMs: 900, endMs: 1400 },
        { word: "pertama", startMs: -50, endMs: 1100 },
        { word: "ketiga", startMs: 1300, endMs: 9999 },
      ],
      2000,
    );
    expect(normalized).toEqual([
      { word: "pertama", startMs: 0, endMs: 1100 },
      { word: "kedua", startMs: 1100, endMs: 1400 },
      { word: "ketiga", startMs: 1400, endMs: 2000 },
    ]);
  });

  it("falls back to estimated timings when provider gives none", () => {
    const words = normalizeWordTimings([], 1200, "halo dunia");
    expect(words.map((w) => w.word)).toEqual(["halo", "dunia"]);
    expect(words[1].endMs).toBe(1200);
  });
});

describe("buildSceneTimeline", () => {
  it("uses real audio durations with a gap between scenes", () => {
    const timeline = buildSceneTimeline([{ durationMs: 3200 }, { durationMs: 4800 }], 200);
    expect(timeline.scenes).toEqual([
      { index: 0, startMs: 0, endMs: 3200, durationMs: 3200 },
      { index: 1, startMs: 3400, endMs: 8200, durationMs: 4800 },
    ]);
    expect(timeline.totalDurationMs).toBe(8200);
  });

  it("adds no trailing gap after the last scene", () => {
    const timeline = buildSceneTimeline([{ durationMs: 1000 }, { durationMs: 2000 }], 500);
    expect(timeline.totalDurationMs).toBe(3500);
  });
});

describe("buildWordTimeline", () => {
  it("shifts scene-local word timings onto the global clock", () => {
    const timeline = buildSceneTimeline([{ durationMs: 2000 }, { durationMs: 2000 }], 100);
    const words = buildWordTimeline(
      [
        [{ word: "halo", startMs: 100, endMs: 600 }],
        [{ word: "dunia", startMs: 200, endMs: 900 }],
      ],
      timeline.scenes,
    );
    expect(words).toEqual([
      { word: "halo", startMs: 100, endMs: 600, sceneIndex: 0 },
      { word: "dunia", startMs: 2300, endMs: 3000, sceneIndex: 1 },
    ]);
  });
});
