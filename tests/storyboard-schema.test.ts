import { describe, expect, it } from "vitest";
import type { LLMProvider } from "../src/lib/llm/provider";
import type { StoryboardRequest } from "../src/lib/storyboard/prompt";
import { extractJson, generateStoryboard, validateStoryboardJson } from "../src/lib/storyboard/service";
import { SceneSchema, StoryboardSchema, type Storyboard } from "../src/lib/storyboard/schema";

const REQUEST: StoryboardRequest = {
  inputText: "Tips hemat listrik di rumah",
  language: "id",
  durationSec: 60,
  aspectRatio: "9:16",
  style: "clean",
};

function validStoryboard(): Storyboard {
  return {
    version: "1",
    title: "Hemat Listrik di Rumah",
    language: "id",
    aspectRatio: "9:16",
    style: "clean",
    scenes: [
      {
        id: "scene-1",
        templateId: "title-hook",
        narration: "Listrik boros? Mulai dari kebiasaan kecil di rumah.",
        onScreenText: { headline: "Hemat listrik mulai dari sini", subheadline: "5 langkah praktis" },
        visualParams: { theme: "clean", layout: "center" },
        sfxCue: "pop",
      },
      {
        id: "scene-2",
        templateId: "bullet-list",
        narration: "Matikan lampu yang tidak dipakai dan cabut charger yang menggantung.",
        onScreenText: {
          headline: "Kebiasaan sederhana",
          items: ["Matikan lampu", "Cabut charger", "Gunakan timer"],
        },
        visualParams: { theme: "clean" },
        sfxCue: "none",
      },
      {
        id: "scene-3",
        templateId: "big-number",
        narration: "AC dengan suhu dua puluh enam derajat bisa menghemat banyak energi.",
        onScreenText: { headline: "Suhu ideal AC", number: "26°C", caption: "Lebih hemat" },
        visualParams: { theme: "clean" },
        sfxCue: "ding",
      },
      {
        id: "scene-4",
        templateId: "comparison",
        narration: "Bandingkan pemakaian sebelum dan sesudah mengubah kebiasaan.",
        onScreenText: {
          headline: "Sebelum vs Sesudah",
          leftLabel: "Sebelum",
          rightLabel: "Sesudah",
          leftPoints: ["Lampu menyala"],
          rightPoints: ["Lampu mati"],
        },
        visualParams: { theme: "clean" },
        sfxCue: "transition",
      },
      {
        id: "scene-5",
        templateId: "timeline",
        narration: "Ikuti langkah ini secara berurutan setiap hari.",
        onScreenText: { headline: "Langkah harian", steps: ["Cek", "Matikan", "Catat"] },
        visualParams: { theme: "clean" },
        sfxCue: "whoosh",
      },
      {
        id: "scene-6",
        templateId: "quote",
        narration: "Hemat energi bukan berarti kurang nyaman, cuma lebih bijak.",
        onScreenText: { quote: "Hemat energi, tetap nyaman.", author: "GerakKata" },
        visualParams: { theme: "clean" },
        sfxCue: "none",
      },
      {
        id: "scene-7",
        templateId: "outro",
        narration: "Coba satu langkah hari ini, lalu lihat tagihan bulan depan.",
        onScreenText: { headline: "Mulai hari ini", cta: "Coba satu kebiasaan baru" },
        visualParams: { theme: "clean" },
        sfxCue: "impact",
      },
    ],
  };
}

describe("StoryboardSchema", () => {
  it("accepts a complete storyboard using all 7 templates", () => {
    expect(StoryboardSchema.safeParse(validStoryboard()).success).toBe(true);
  });

  it("rejects an unknown template id", () => {
    const invalid = { ...validStoryboard().scenes[1], templateId: "magic-grid" };
    expect(SceneSchema.safeParse(invalid).success).toBe(false);
  });

  it("rejects unknown visualParams or onScreenText keys", () => {
    const scene = validStoryboard().scenes[1];
    expect(
      SceneSchema.safeParse({ ...scene, visualParams: { theme: "clean", animation: "spin" } }).success,
    ).toBe(false);
    expect(
      SceneSchema.safeParse({ ...scene, onScreenText: { ...scene.onScreenText, html: "<b>x</b>" } }).success,
    ).toBe(false);
  });

  it("rejects an SFX cue that is not in the local asset catalog", () => {
    const scene = validStoryboard().scenes[0];
    expect(SceneSchema.safeParse({ ...scene, sfxCue: "explosion" }).success).toBe(false);
  });

  it("rejects too-short narration and fewer than 2 scenes", () => {
    const board = validStoryboard();
    expect(StoryboardSchema.safeParse({ ...board, scenes: [board.scenes[0]] }).success).toBe(false);
    expect(
      SceneSchema.safeParse({ ...board.scenes[0], narration: "hai" }).success,
    ).toBe(false);
  });
});

describe("extractJson", () => {
  it("strips markdown code fences", () => {
    expect(extractJson('```json\n{"version":"1"}\n```')).toBe('{"version":"1"}');
  });
});

describe("generateStoryboard retry", () => {
  function stubProvider(responses: string[]): { provider: LLMProvider; calls: Array<string | undefined> } {
    const calls: Array<string | undefined> = [];
    const provider: LLMProvider = {
      id: "stub",
      generateStoryboard: async (_request, options) => {
        calls.push(options?.feedback);
        const response = responses.shift();
        if (response === undefined) throw new Error("No more stub responses");
        return response;
      },
    };
    return { provider, calls };
  }

  it("retries after invalid JSON and succeeds on the next attempt", async () => {
    const { provider, calls } = stubProvider(["not json", JSON.stringify(validStoryboard())]);
    const result = await generateStoryboard(REQUEST, { provider, maxAttempts: 3 });
    expect(result.attempts).toBe(2);
    expect(result.storyboard.scenes).toHaveLength(7);
    expect(calls[0]).toBeUndefined();
    expect(calls[1]).toContain("JSON parse error");
  });

  it("feeds Zod validation issues back to the provider", async () => {
    const broken = validStoryboard();
    (broken.scenes[0] as { sfxCue?: string }).sfxCue = "explosion";
    const { provider, calls } = stubProvider([JSON.stringify(broken), JSON.stringify(validStoryboard())]);
    const result = await generateStoryboard(REQUEST, { provider, maxAttempts: 3 });
    expect(result.attempts).toBe(2);
    expect(calls[1]).toContain("sfxCue");
  });

  it("throws after exhausting retries", async () => {
    const { provider, calls } = stubProvider(["{bad", "{bad", "{bad"]);
    await expect(generateStoryboard(REQUEST, { provider, maxAttempts: 3 })).rejects.toThrow(
      "failed after 3 attempts",
    );
    expect(calls).toHaveLength(3);
  });

  it("aligns top-level metadata with request settings", async () => {
    const board = validStoryboard();
    board.style = "bold";
    const { provider } = stubProvider([JSON.stringify(board)]);
    const result = await generateStoryboard(REQUEST, { provider });
    expect(result.storyboard.style).toBe("clean");
  });
});

describe("validateStoryboardJson", () => {
  it("parses and validates a serialized storyboard", () => {
    expect(validateStoryboardJson(JSON.stringify(validStoryboard())).title).toBe("Hemat Listrik di Rumah");
  });
});
