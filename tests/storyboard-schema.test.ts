import { describe, expect, it } from "vitest";
import type { LLMProvider } from "../src/lib/llm/provider";
import type { StoryboardRequest } from "../src/lib/storyboard/prompt";
import { SYSTEM_INSTRUCTION, buildUserPrompt, narrationGuidance } from "../src/lib/storyboard/prompt";
import { estimateStoryboardDurationSec, extractJson, generateStoryboard, validateStoryboardJson } from "../src/lib/storyboard/service";
import { CreateProjectSchema } from "../src/lib/storyboard/project";
import {
  SceneSchema,
  StoryboardSchema,
  normalizeLanguage,
  type Storyboard,
} from "../src/lib/storyboard/schema";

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
        narration: "Listrik di rumah sering boros tanpa disadari. Mulai dari kebiasaan kecil berikut agar tagihan bulanan lebih hemat.",
        onScreenText: { headline: "Hemat listrik mulai dari sini", subheadline: "5 langkah praktis" },
        visualParams: { theme: "clean", layout: "center" },
        sfxCue: "pop",
      },
      {
        id: "scene-2",
        templateId: "bullet-list",
        narration: "Matikan lampu yang tidak dipakai, cabut charger yang menggantung, dan gunakan timer untuk alat elektronik boros di rumah.",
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
        narration: "Atur suhu AC di angka dua puluh enam derajat. Setiap satu derajat lebih hangat bisa menghemat energi cukup banyak.",
        onScreenText: { headline: "Suhu ideal AC", number: "26°C", caption: "Lebih hemat" },
        visualParams: { theme: "clean" },
        sfxCue: "ding",
      },
      {
        id: "scene-4",
        templateId: "comparison",
        narration: "Bandingkan pemakaian listrik sebelum dan sesudah mengubah kebiasaan. Selisih tagihan biasanya langsung terlihat pada bulan berikutnya.",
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
        narration: "Ikuti urutan langkah ini secara berurutan setiap hari: cek alat yang menyala, matikan yang tidak perlu, lalu catat hasilnya.",
        onScreenText: { headline: "Langkah harian", steps: ["Cek", "Matikan", "Catat"] },
        visualParams: { theme: "clean" },
        sfxCue: "whoosh",
      },
      {
        id: "scene-6",
        templateId: "quote",
        narration: "Hemat energi bukan berarti kurang nyaman. Justru dengan kebiasaan bijak, rumah tetap sejuk dan biaya listrik lebih terkendali.",
        onScreenText: { quote: "Hemat energi, tetap nyaman.", author: "GerakKata" },
        visualParams: { theme: "clean" },
        sfxCue: "none",
      },
      {
        id: "scene-7",
        templateId: "outro",
        narration: "Coba satu langkah hemat energi hari ini, lalu lihat perubahan tagihan listrik bulan depan dan bagikan hasilnya.",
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

  it("accepts optional topic image metadata and rejects unsafe image fields", () => {
    const scene = validStoryboard().scenes[0];
    const valid = {
      ...scene,
      image: {
        query: "coffee beans brewing",
        alt: "Coffee cup",
        fileName: `${"a".repeat(24)}.jpg`,
        source: "openverse",
        sourceUrl: "https://www.flickr.com/photos/example/123",
        author: "Etenil",
        license: "CC BY-SA 2.0",
      },
    };
    expect(SceneSchema.safeParse(valid).success).toBe(true);
    expect(SceneSchema.safeParse({ ...scene, image: { query: "   " } }).success).toBe(false);
    expect(
      SceneSchema.safeParse({ ...scene, image: { query: "coffee", fileName: "../secret.jpg" } }).success,
    ).toBe(false);
    expect(
      SceneSchema.safeParse({
        ...scene,
        image: { query: "coffee", sourceUrl: "javascript:alert(1)" },
      }).success,
    ).toBe(false);
    expect(
      SceneSchema.safeParse({ ...scene, image: { query: "coffee", source: "paid-api" } }).success,
    ).toBe(false);
    expect(
      SceneSchema.safeParse({ ...scene, image: { query: "coffee", html: "<img>" } }).success,
    ).toBe(false);
  });
});

describe("normalizeLanguage", () => {
  it("maps common Gemini language labels to id/en and falls back safely", () => {
    expect(normalizeLanguage("id")).toBe("id");
    expect(normalizeLanguage("ID")).toBe("id");
    expect(normalizeLanguage("id-ID")).toBe("id");
    expect(normalizeLanguage("Bahasa Indonesia")).toBe("id");
    expect(normalizeLanguage("Indonesian")).toBe("id");
    expect(normalizeLanguage("en")).toBe("en");
    expect(normalizeLanguage("English")).toBe("en");
    expect(normalizeLanguage("en_US")).toBe("en");
    expect(normalizeLanguage("fr", "id")).toBe("id");
    expect(normalizeLanguage("fr", "en")).toBe("en");
    expect(normalizeLanguage(undefined, "en")).toBe("en");
  });
});

describe("CreateProjectSchema", () => {
  it("defaults an omitted language to id for the Indonesian UI", () => {
    const parsed = CreateProjectSchema.parse({
      inputText: "Tips hemat listrik di rumah",
      durationSec: 60,
      aspectRatio: "9:16",
      style: "clean",
      voice: "id-ID-GadisNeural",
    });
    expect(parsed.language).toBe("id");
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

  it("estimates about 60 seconds for the 7-scene fixture", () => {
    const seconds = estimateStoryboardDurationSec(validStoryboard());
    expect(seconds).toBeGreaterThan(54);
    expect(seconds).toBeLessThan(66);
  });

  it("retries with duration feedback when narration runtime is far from the target", async () => {
    const short = validStoryboard();
    for (const scene of short.scenes) {
      scene.narration = scene.narration.split(" ").slice(0, 6).join(" ");
    }
    const { provider, calls } = stubProvider([JSON.stringify(short), JSON.stringify(validStoryboard())]);
    const result = await generateStoryboard(REQUEST, { provider, maxAttempts: 3 });
    expect(result.attempts).toBe(2);
    expect(calls[1]).toContain("Estimated narration duration");
    expect(calls[1]).toContain("15-19 words");
  });

  it("returns the closest valid storyboard with a duration warning after retries", async () => {
    const short = validStoryboard();
    for (const scene of short.scenes) {
      scene.narration = scene.narration.split(" ").slice(0, 6).join(" ");
    }
    const { provider, calls } = stubProvider([
      JSON.stringify(short),
      JSON.stringify(short),
      JSON.stringify(short),
    ]);
    const result = await generateStoryboard(REQUEST, { provider, maxAttempts: 3 });
    expect(calls).toHaveLength(3);
    expect(result.attempts).toBe(3);
    expect(result.storyboard.scenes).toHaveLength(7);
    expect(result.durationWarning?.targetSec).toBe(60);
    expect(result.durationWarning?.estimatedSec).toBeGreaterThan(0);
  });

  it("aligns top-level metadata with request settings", async () => {
    const board = validStoryboard();
    board.style = "bold";
    const { provider } = stubProvider([JSON.stringify(board)]);
    const result = await generateStoryboard(REQUEST, { provider });
    expect(result.storyboard.style).toBe("clean");
  });

  it("maps sceneId to id when the provider returns sceneId keys", async () => {
    const board = validStoryboard();
    const withSceneId = {
      ...board,
      scenes: board.scenes.map(({ id, ...scene }) => ({ sceneId: id, ...scene })),
    };
    const { provider, calls } = stubProvider([JSON.stringify(withSceneId)]);
    const result = await generateStoryboard(REQUEST, { provider, maxAttempts: 3 });
    expect(result.attempts).toBe(1);
    expect(calls).toHaveLength(1);
    expect(result.storyboard.scenes.map((scene) => scene.id)).toEqual([
      "scene-1",
      "scene-2",
      "scene-3",
      "scene-4",
      "scene-5",
      "scene-6",
      "scene-7",
    ]);
    expect(result.storyboard.scenes[0]).not.toHaveProperty("sceneId");
  });

  it("normalizes a non-enum language label from the provider without failing", async () => {
    const board = validStoryboard();
    (board as { language: string }).language = "Bahasa Indonesia";
    const { provider, calls } = stubProvider([JSON.stringify(board)]);
    const result = await generateStoryboard(REQUEST, { provider, maxAttempts: 3 });
    expect(result.attempts).toBe(1);
    expect(calls).toHaveLength(1);
    expect(result.storyboard.language).toBe("id");
  });

  it("falls back to the requested language for unknown codes and normalizes echoed metadata", async () => {
    const board = validStoryboard();
    (board as { language: string }).language = "French";
    (board as { aspectRatio: string }).aspectRatio = "vertical";
    (board as { style: string }).style = "neon";
    const { provider, calls } = stubProvider([JSON.stringify(board)]);
    const result = await generateStoryboard(
      { ...REQUEST, language: "en", aspectRatio: "16:9" },
      { provider },
    );
    expect(result.attempts).toBe(1);
    expect(calls).toHaveLength(1);
    expect(result.storyboard.language).toBe("en");
    expect(result.storyboard.aspectRatio).toBe("16:9");
    expect(result.storyboard.style).toBe("clean");
  });

  it("retries with explicit language/style feedback when other generated fields are invalid", async () => {
    const broken = validStoryboard();
    (broken as { language: string }).language = "Bahasa Indonesia";
    (broken.scenes[0] as { sfxCue?: string }).sfxCue = "explosion";
    const { provider, calls } = stubProvider([JSON.stringify(broken), JSON.stringify(validStoryboard())]);
    const result = await generateStoryboard(REQUEST, { provider, maxAttempts: 3 });
    expect(result.attempts).toBe(2);
    expect(result.storyboard.language).toBe("id");
    expect(calls[1]).toContain("sfxCue");
    expect(calls[1]).toContain('"id" or "en"');
    expect(calls[1]).toContain('"9:16"');
    expect(calls[1]).toContain('"clean"');
  });
});

describe("buildUserPrompt duration guidance", () => {
  it("scales narration length with the requested duration", () => {
    const short = narrationGuidance(30);
    const medium = narrationGuidance(60);
    const long = narrationGuidance(90);
    expect(short.target).toBeLessThan(medium.target);
    expect(medium.target).toBeLessThan(long.target);
    expect(medium.wordsMax).toBeGreaterThanOrEqual(medium.wordsMin + 3);
    // 60 s across 7 scenes at ~2 words/sec: around 15-19 words per scene.
    expect(medium.wordsMin).toBe(15);
    expect(medium.wordsMax).toBe(19);
  });

  it("includes scene count and word budget in the user prompt", () => {
    const prompt = buildUserPrompt({ ...REQUEST, durationSec: 60 });
    expect(prompt).toContain("60 detik");
    expect(prompt).toContain("6 sampai 9");
    expect(prompt).toContain("15-19 kata");
  });

  it("states the exact id/en language codes in system and user prompts", () => {
    expect(SYSTEM_INSTRUCTION).toContain('exactly "id" for Bahasa Indonesia or "en" for English');
    const idPrompt = buildUserPrompt(REQUEST);
    expect(idPrompt).toContain('kode JSON: "id"');
    expect(idPrompt).toContain('Field "language" wajib berisi "id"');
    const enPrompt = buildUserPrompt({ ...REQUEST, language: "en" });
    expect(enPrompt).toContain('kode JSON: "en"');
    expect(enPrompt).toContain('Field "language" wajib berisi "en"');
  });
});

describe("validateStoryboardJson", () => {
  it("parses and validates a serialized storyboard", () => {
    expect(validateStoryboardJson(JSON.stringify(validStoryboard())).title).toBe("Hemat Listrik di Rumah");
  });
});
