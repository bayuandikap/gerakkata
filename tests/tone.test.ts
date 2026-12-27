import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "../generated/prisma/client";
import type { LLMProvider } from "../src/lib/llm/provider";
import { formatLLMErrorForUser } from "../src/lib/llm/errors";
import {
  BANNED_PHRASES,
  buildSceneRegeneratePrompt,
  buildUserPrompt,
  findBannedPhrases,
  SCENE_SYSTEM_INSTRUCTION,
  SYSTEM_INSTRUCTION,
  type SceneRegenerateRequest,
  type StoryboardRequest,
} from "../src/lib/storyboard/prompt";
import {
  findStoryboardBannedPhrases,
  regenerateScene,
  type RegenerateSceneOptions,
} from "../src/lib/storyboard/service";
import { SceneSchema, StoryboardSchema, type Storyboard } from "../src/lib/storyboard/schema";
import { DEFAULT_TONE, TONE_META, TONE_OPTIONS } from "../src/lib/storyboard/tone";
import {
  createProjectFromStoryboard,
  duplicateProject,
  UpdateProjectSchema,
  updateProjectStoryboard,
} from "../src/lib/storyboard/project";
import {
  buildStoryboardTransfer,
  importStoryboardTransfer,
  parseStoryboardTransfer,
} from "../src/lib/storyboard/transfer";
import { createTestDb, type TestDb } from "./helpers/test-db";

const REQUEST: StoryboardRequest = {
  inputText: "Tips hemat listrik di rumah",
  language: "id",
  durationSec: 60,
  aspectRatio: "9:16",
  style: "clean",
};

function validSceneResponse(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    templateId: "bullet-list",
    narration: "Cabut charger yang tidak dipakai. Matikan lampu saat ruangan kosong.",
    onScreenText: { headline: "Kebiasaan hemat", items: ["Cabut charger", "Matikan lampu"] },
    visualParams: { theme: "clean" },
    sfxCue: "ding",
    ...overrides,
  });
}

function regenRequest(overrides: Partial<SceneRegenerateRequest> = {}): SceneRegenerateRequest {
  return {
    inputText: "Tips hemat listrik di rumah",
    title: "Hemat Listrik di Rumah",
    language: "id",
    durationSec: 60,
    style: "clean",
    tone: "formal",
    templateId: "bullet-list",
    sceneIndex: 2,
    sceneCount: 7,
    narration: "Narasi lama yang akan diganti.",
    onScreenText: { headline: "Lama", items: ["Satu", "Dua"] },
    visualParams: { theme: "clean" },
    sfxCue: "ding",
    ...overrides,
  };
}

describe("natural Indonesian prompt rules and tone", () => {
  it("bans cliché phrases and forbids inventing facts and copying narration on screen", () => {
    for (const phrase of BANNED_PHRASES) {
      expect(SYSTEM_INSTRUCTION.toLowerCase()).toContain(phrase.toLowerCase());
      expect(SCENE_SYSTEM_INSTRUCTION.toLowerCase()).toContain(phrase.toLowerCase());
    }
    expect(SYSTEM_INSTRUCTION).toContain("Do NOT invent facts, statistics, studies");
    expect(SYSTEM_INSTRUCTION).toContain("NOT a copy of the narration");
    expect(SCENE_SYSTEM_INSTRUCTION).toContain("keeping its exact template and tone");
    expect(SCENE_SYSTEM_INSTRUCTION).toContain("Do NOT invent facts, statistics, studies");
    expect(findBannedPhrases("Di Era Digital Ini kita semua siap.")).toEqual(["Di era digital ini"]);
    expect(findBannedPhrases("Ini game changer untuk rumah.")).toEqual(["Game changer"]);
    expect(findBannedPhrases("Matikan lampu saat ruangan kosong.")).toEqual([]);
  });

  it("uses every project tone in the generation prompt", () => {
    expect(DEFAULT_TONE).toBe("santai");
    expect(TONE_OPTIONS.map((option) => option.id)).toEqual(["santai", "edukatif", "promosi", "formal"]);
    for (const option of TONE_OPTIONS) {
      const prompt = buildUserPrompt({ ...REQUEST, tone: option.id });
      expect(prompt).toContain(`Tone: ${TONE_META[option.id].label}`);
      expect(prompt).toContain(TONE_META[option.id].instruction);
      expect(prompt).toContain("hindari frasa klise");
      expect(prompt).toContain("Jangan mengarang fakta, statistik, studi, kutipan, nama, sumber, atau angka");
      expect(prompt).toContain("Teks di layar adalah ringkasan singkat, bukan salinan narasi.");
    }
    expect(buildUserPrompt({ ...REQUEST, tone: "formal" })).toContain("Anda");
    expect(buildUserPrompt({ ...REQUEST, tone: "santai" })).toContain("kamu");
    expect(buildUserPrompt({ ...REQUEST, tone: "santai" })).toContain("gak");
    expect(buildUserPrompt({ ...REQUEST, tone: "santai" })).toContain("udah");
  });

  it("builds a single-scene regeneration prompt with same template and tone", () => {
    const prompt = buildSceneRegeneratePrompt(regenRequest());
    expect(prompt).toContain("HANYA scene 2 dari 7");
    expect(prompt).toContain("Template tetap: bullet-list");
    expect(prompt).toContain("Tone: Formal");
    expect(prompt).toContain("Anda");
    expect(prompt).toContain("Jangan mengarang fakta");
    expect(prompt).toContain("hindari frasa klise");
    for (const phrase of BANNED_PHRASES) expect(prompt).toContain(`"${phrase}"`);
    expect(prompt).not.toContain("scene-1");
    expect(buildSceneRegeneratePrompt(regenRequest(), "Validasi schema gagal: narration").length).toBeGreaterThan(
      prompt.length,
    );
  });
});

describe("single-scene regeneration service", () => {
  function stubProvider(responses: string[]): {
    provider: LLMProvider;
    calls: Array<{ request: SceneRegenerateRequest; feedback?: string }>;
  } {
    const calls: Array<{ request: SceneRegenerateRequest; feedback?: string }> = [];
    const provider: LLMProvider = {
      id: "stub",
      generateStoryboard: async () => "{}",
      generateScene: async (request, options) => {
        calls.push({ request, feedback: options?.feedback });
        const response = responses.shift();
        if (response === undefined) throw new Error("No more stub responses");
        return response;
      },
    };
    return { provider, calls };
  }

  it("retries invalid JSON and accepts a schema-valid scene with normalized theme", async () => {
    const { provider, calls } = stubProvider([
      "not json",
      validSceneResponse({ visualParams: { theme: "bold" } }),
    ]);
    const result = await regenerateScene(regenRequest(), { provider, maxAttempts: 3 });
    expect(result.attempts).toBe(2);
    expect(result.scene.id).toBe("scene-2");
    expect(result.scene.templateId).toBe("bullet-list");
    expect(result.scene.visualParams).toEqual({ theme: "clean" });
    expect(calls).toHaveLength(2);
    expect(calls[0].request.tone).toBe("formal");
    expect(calls[1].feedback).toContain("JSON tidak valid");
    expect(SceneSchema.parse({ ...result.scene, id: "scene-2" })).toEqual(result.scene);
  });

  it("rejects changed templates, invalid schema, and cliché phrases with feedback", async () => {
    const wrongTemplate = validSceneResponse({ templateId: "quote" });
    const badSchema = validSceneResponse({
      onScreenText: { headline: "Poin", items: ["Hanya satu"] },
    });
    const cliche = validSceneResponse({
      narration: "Di era digital ini hemat listrik jadi mudah. Cabut charger saat tidak dipakai.",
    });
    const { provider, calls } = stubProvider([wrongTemplate, badSchema, cliche, validSceneResponse()]);
    const result = await regenerateScene(regenRequest(), { provider, maxAttempts: 4 });
    expect(result.attempts).toBe(4);
    expect(calls[1].feedback).toContain("templateId");
    expect(calls[2].feedback).toContain("Validasi schema gagal");
    expect(calls[3].feedback).toContain("Frasa klise terlarang");
    expect(result.scene.templateId).toBe("bullet-list");
  });

  it("fails with an Indonesian error after exhausting retries and rejects missing support", async () => {
    const { provider } = stubProvider(["{}", "{}", "{}"]);
    await expect(regenerateScene(regenRequest(), { provider, maxAttempts: 3 })).rejects.toThrow(
      "Regenerasi scene gagal setelah 3 percobaan",
    );
    const noScene: LLMProvider = { id: "stub", generateStoryboard: async () => "{}" };
    const options: RegenerateSceneOptions = { provider: noScene };
    await expect(regenerateScene(regenRequest(), options)).rejects.toThrow("tidak mendukung");
  });

  it("keeps title-hook layout and validates per-template onScreenText keys", async () => {
    const titleScene = validSceneResponse({
      templateId: "title-hook",
      onScreenText: { headline: "Mulai hari ini", subheadline: "Satu langkah kecil" },
      visualParams: { layout: "left" },
      sfxCue: "pop",
    });
    const { provider } = stubProvider([titleScene]);
    const result = await regenerateScene(regenRequest({ templateId: "title-hook", sceneIndex: 1 }), {
      provider,
    });
    expect(result.scene.templateId).toBe("title-hook");
    expect(result.scene.visualParams).toEqual({ theme: "clean", layout: "left" });

    const extraKey = validSceneResponse({
      onScreenText: { headline: "Judul", items: ["A", "B"], extra: "tidak boleh" },
    });
    const failing = stubProvider([extraKey, extraKey, extraKey]);
    await expect(
      regenerateScene(regenRequest({ templateId: "bullet-list" }), {
        provider: failing.provider,
        maxAttempts: 2,
      }),
    ).rejects.toThrow("Validasi schema gagal");
  });

  it("maps missing GEMINI_API_KEY to a clear Indonesian error", () => {
    const message = formatLLMErrorForUser(
      new Error(
        "GEMINI_API_KEY is not set. Create a free key at https://aistudio.google.com/apikey and add it to .env (never commit it).",
      ),
    );
    expect(message).toContain("GEMINI_API_KEY belum diatur");
    expect(message).toContain("aistudio.google.com/apikey");
  });

  it("detects banned phrases across storyboard narration and on-screen text", () => {
    const board: Storyboard = {
      version: "1",
      title: "Hemat Listrik",
      language: "id",
      aspectRatio: "9:16",
      style: "clean",
      scenes: [
        {
          id: "scene-1",
          templateId: "title-hook",
          narration: "Dengan demikian, hemat listrik jadi lebih gampang dilakukan di rumah.",
          onScreenText: { headline: "Hemat listrik" },
          visualParams: { theme: "clean", layout: "center" },
          sfxCue: "pop",
        },
        {
          id: "scene-2",
          templateId: "outro",
          narration: "Coba satu langkah kecil mulai malam ini juga.",
          onScreenText: { headline: "Kesimpulannya", cta: "Mulai sekarang" },
          visualParams: { theme: "clean" },
          sfxCue: "impact",
        },
      ],
    };
    expect(StoryboardSchema.safeParse(board).success).toBe(true);
    expect(findStoryboardBannedPhrases(board).sort()).toEqual(["Dengan demikian", "Kesimpulannya"].sort());
  });
});

describe("project tone persistence, duplication, and transfer", () => {
  let testDb: TestDb;
  let db: PrismaClient;

  function storyboardFixture(): Storyboard {
    return {
      version: "1",
      title: "Nada Bicara",
      language: "id",
      aspectRatio: "9:16",
      style: "clean",
      scenes: [
        {
          id: "scene-1",
          templateId: "title-hook",
          narration: "Mulai hari dengan langkah kecil yang konsisten.",
          onScreenText: { headline: "Mulai kecil" },
          visualParams: { theme: "clean", layout: "center" },
          sfxCue: "pop",
        },
        {
          id: "scene-2",
          templateId: "outro",
          narration: "Coba satu kebiasaan baru mulai malam ini juga.",
          onScreenText: { headline: "Mulai sekarang", cta: "Coba hari ini" },
          visualParams: { theme: "clean" },
          sfxCue: "impact",
        },
      ],
    };
  }

  beforeEach(() => {
    testDb = createTestDb("gerakkata-tone-");
    db = testDb.db;
  });
  afterEach(async () => {
    await testDb.cleanup();
  });

  it("defaults tone to santai, persists an explicit tone, and duplicates it", async () => {
    const defaultProject = await createProjectFromStoryboard(
      {
        inputText: "Cara membangun kebiasaan kecil",
        durationSec: 60,
        aspectRatio: "9:16",
        style: "clean",
        language: "id",
        voice: "id-ID-GadisNeural",
      },
      storyboardFixture(),
      undefined,
      db,
    );
    expect(defaultProject.tone).toBe("santai");

    const created = await createProjectFromStoryboard(
      {
        inputText: "Cara membangun kebiasaan kecil",
        durationSec: 60,
        aspectRatio: "9:16",
        style: "clean",
        language: "id",
        voice: "id-ID-GadisNeural",
        tone: "promosi",
      },
      storyboardFixture(),
      undefined,
      db,
    );
    expect(created.tone).toBe("promosi");
    const copy = await duplicateProject(created.id, db);
    expect(copy.tone).toBe("promosi");
  });

  it("validates and updates tone, then transfers it with a santai default for old JSON", async () => {
    const created = await createProjectFromStoryboard(
      {
        inputText: "Cara membangun kebiasaan kecil",
        durationSec: 60,
        aspectRatio: "9:16",
        style: "clean",
        language: "id",
        voice: "id-ID-GadisNeural",
        tone: "santai",
      },
      storyboardFixture(),
      undefined,
      db,
    );
    const update = UpdateProjectSchema.parse({
      title: "Nada Bicara Baru",
      scenes: storyboardFixture().scenes,
      tone: "edukatif",
    });
    await updateProjectStoryboard(created.id, update, db);
    expect((await db.project.findUniqueOrThrow({ where: { id: created.id } })).tone).toBe("edukatif");
    expect(() => UpdateProjectSchema.parse({ title: "X", scenes: [], tone: "lebay" })).toThrow();

    const source = await db.project.findUniqueOrThrow({
      where: { id: created.id },
      include: { scenes: { orderBy: { order: "asc" } } },
    });
    const exported = buildStoryboardTransfer(source);
    expect(exported.tone).toBe("edukatif");
    const { tone: _tone, ...legacy } = exported;
    const parsed = parseStoryboardTransfer(legacy);
    expect(parsed.tone).toBe("santai");
    const imported = await importStoryboardTransfer({ ...exported, title: "Impor Nada" }, db);
    expect(imported.tone).toBe("edukatif");
  });
});
