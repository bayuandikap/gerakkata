import { describe, expect, it } from "vitest";
import { generateWordHighlightAss } from "../src/lib/media/subtitles";
import type { AbsoluteWordTiming } from "../src/lib/media/timing";

const words: AbsoluteWordTiming[] = [
  { word: "PERTAMA", startMs: 100, endMs: 500, sceneIndex: 0 },
  { word: "KEDUA", startMs: 500, endMs: 1000, sceneIndex: 0 },
  { word: "KETIGA", startMs: 1200, endMs: 1800, sceneIndex: 1 },
];

describe("generateWordHighlightAss", () => {
  it("uses the target resolution and a bottom safe-area margin", () => {
    const ass = generateWordHighlightAss({ width: 1080, height: 1920, words });
    expect(ass).toContain("PlayResX: 1080");
    expect(ass).toContain("PlayResY: 1920");
    expect(ass).toContain(",420,");
  });

  it("highlights one word per cue and never mixes words from different scenes", () => {
    const ass = generateWordHighlightAss({ width: 540, height: 960, words });
    const dialogues = ass.split("\n").filter((line) => line.startsWith("Dialogue:"));
    expect(dialogues).toHaveLength(3);
    expect(dialogues[0]).toContain("\\b1}PERTAMA");
    expect(dialogues[0]).not.toContain("KETIGA");
    expect(dialogues[2]).toContain("\\b1}KETIGA");
    expect(dialogues[2]).not.toContain("PERTAMA");
  });

  it("formats centisecond timestamps correctly", () => {
    const ass = generateWordHighlightAss({ width: 540, height: 960, words });
    expect(ass).toContain("0:00:00.10,0:00:00.50");
    expect(ass).toContain("0:00:01.20,0:00:01.80");
  });
});
