import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "../generated/prisma/client";
import { buildMixFilterGraph, MUSIC_DUCK_FILTER, VOICE_LOUDNORM_FILTER } from "../src/lib/media/ffmpeg";
import {
  clampSpeechSettings,
  DEFAULT_SCENE_PAUSE_MS,
  DEFAULT_SENTENCE_PAUSE_MS,
  DEFAULT_SPEECH_PITCH,
  DEFAULT_SPEECH_RATE,
  formatEdgePitch,
  formatEdgeRate,
  MAX_SPEECH_RATE,
  MIN_SPEECH_RATE,
} from "../src/lib/media/voice-settings";
import { chunkTextForGoogleTts, GOOGLE_TTS_MAX_CHARS } from "../src/lib/tts/google-translate";
import {
  applyPronunciationList,
  DEFAULT_PRONUNCIATIONS,
  normalizePronunciations,
  normalizeTextForTts,
  numberToIndonesianWords,
  splitSentences,
} from "../src/lib/tts/normalize";
import { getPronunciations, savePronunciations } from "../src/lib/tts/pronunciation-store";
import { GEMINI_CASUAL_STYLE, wrapPcmAsWav } from "../src/lib/tts/gemini-tts";
import {
  GEMINI_BALI_VOICE,
  GEMINI_BANDUNG_VOICE,
  GEMINI_CASUAL_VOICE,
  GEMINI_MAKASSAR_VOICE,
  GEMINI_MALANG_VOICE,
  GEMINI_MEDAN_VOICE,
  GEMINI_SEMARANG_VOICE,
  GEMINI_SURABAYA_VOICE,
  GOOGLE_TRANSLATE_VOICE,
  isGeminiTtsVoice,
  isKnownVoice,
  VOICE_OPTIONS,
} from "../src/lib/tts/voices";
import { createProjectFromStoryboard, duplicateProject, UpdateProjectSchema, VoiceSchema } from "../src/lib/storyboard/project";
import type { Storyboard } from "../src/lib/storyboard/schema";
import { buildStoryboardTransfer, parseStoryboardTransfer, importStoryboardTransfer } from "../src/lib/storyboard/transfer";
import { createTestDb, type TestDb } from "./helpers/test-db";

describe("Indonesian TTS text normalization", () => {
  it("spells numbers, currency, percentages, and leading-zero codes", () => {
    expect(numberToIndonesianWords(0)).toBe("nol");
    expect(numberToIndonesianWords(11)).toBe("sebelas");
    expect(numberToIndonesianWords(125)).toBe("seratus dua puluh lima");
    expect(numberToIndonesianWords(25000)).toBe("dua puluh lima ribu");
    expect(numberToIndonesianWords(1_250_000)).toBe("satu juta dua ratus lima puluh ribu");
    expect(normalizeTextForTts("Harganya Rp 25.000 saja.")).toBe("Harganya dua puluh lima ribu rupiah saja.");
    expect(normalizeTextForTts("Diskon 50% untuk 2,5 kg.")).toBe(
      "Diskon lima puluh persen untuk dua koma lima kilogram.",
    );
    expect(normalizeTextForTts("Kode pos 08 dan suhu 30°C.")).toBe(
      "Kode pos nol delapan dan suhu tiga puluh derajat Celsius.",
    );
    expect(normalizeTextForTts("Rp 1,5 juta vs Rp 2 juta.")).toBe(
      "satu koma lima juta rupiah versus dua juta rupiah.",
    );
  });

  it("applies editable pronunciation overrides before numbers", () => {
    expect(normalizeTextForTts("Update website dan AI sekarang.")).toBe(
      "apdet websait dan A I sekarang.",
    );
    expect(
      normalizeTextForTts("Pakai QRIS di warung.", [{ term: "QRIS", replacement: "kris" }]),
    ).toBe("Pakai kris di warung.");
    expect(applyPronunciationList("online dan offline", DEFAULT_PRONUNCIATIONS)).toBe(
      "onlain dan oflain",
    );
    expect(normalizePronunciations([
      { term: "  ", replacement: "x" },
      { term: " AI ", replacement: " A I " },
    ])).toEqual([{ term: "AI", replacement: "A I" }]);
  });

  it("splits narration into sentences for explicit pauses", () => {
    expect(splitSentences("Halo dunia. Apa kabar? Baik!")).toEqual([
      "Halo dunia.",
      "Apa kabar?",
      "Baik!",
    ]);
    expect(splitSentences("  ")).toEqual([]);
  });

  it("chunks long text within the Google Translate limit", () => {
    const long = "Kalimat pertama cukup panjang. " + "kata ".repeat(80).trim() + ".";
    const chunks = chunkTextForGoogleTts(long, GOOGLE_TTS_MAX_CHARS);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(GOOGLE_TTS_MAX_CHARS);
      expect(chunk.length).toBeGreaterThan(0);
    }
    expect(chunks.join(" ").replace(/\s+/g, " ")).toBe(long.replace(/\s+/g, " "));
    expect(chunkTextForGoogleTts("Pendek saja.")).toEqual(["Pendek saja."]);
  });
});

describe("speech settings and voice catalogue", () => {
  it("clamps speed, pitch, and pause controls to safe ranges", () => {
    expect(DEFAULT_SPEECH_RATE).toBe(0);
    expect(DEFAULT_SPEECH_PITCH).toBe(0);
    expect(DEFAULT_SENTENCE_PAUSE_MS).toBe(250);
    expect(DEFAULT_SCENE_PAUSE_MS).toBe(180);
    expect(clampSpeechSettings({ speechRate: 999, speechPitch: -999, sentencePauseMs: 5000, scenePauseMs: -5 })).toEqual({
      speechRate: MAX_SPEECH_RATE,
      speechPitch: -20,
      sentencePauseMs: 800,
      scenePauseMs: 0,
    });
    expect(clampSpeechSettings({ speechRate: MIN_SPEECH_RATE - 5, speechPitch: 4.6 })).toMatchObject({
      speechRate: MIN_SPEECH_RATE,
      speechPitch: 5,
      sentencePauseMs: DEFAULT_SENTENCE_PAUSE_MS,
      scenePauseMs: DEFAULT_SCENE_PAUSE_MS,
    });
    expect(formatEdgeRate(10)).toBe("+10%");
    expect(formatEdgeRate(-5)).toBe("-5%");
    expect(formatEdgePitch(0)).toBe("+0Hz");
    expect(formatEdgePitch(-3)).toBe("-3Hz");
  });

  it("lists only real Indonesian voices and accepts the Google and Gemini voices", () => {
    expect(VOICE_OPTIONS.map((voice) => voice.id)).toEqual([
      "id-ID-GadisNeural",
      "id-ID-ArdiNeural",
      GOOGLE_TRANSLATE_VOICE,
      GEMINI_CASUAL_VOICE,
      GEMINI_SURABAYA_VOICE,
      GEMINI_MALANG_VOICE,
      GEMINI_BANDUNG_VOICE,
      GEMINI_SEMARANG_VOICE,
      GEMINI_MEDAN_VOICE,
      GEMINI_MAKASSAR_VOICE,
      GEMINI_BALI_VOICE,
    ]);
    expect(isKnownVoice(GOOGLE_TRANSLATE_VOICE)).toBe(true);
    expect(VoiceSchema.parse(GOOGLE_TRANSLATE_VOICE)).toBe(GOOGLE_TRANSLATE_VOICE);
    expect(isKnownVoice(GEMINI_CASUAL_VOICE)).toBe(true);
    expect(isGeminiTtsVoice(GEMINI_CASUAL_VOICE)).toBe(true);
    expect(isGeminiTtsVoice(GEMINI_SURABAYA_VOICE)).toBe(true);
    expect(isGeminiTtsVoice(GEMINI_BALI_VOICE)).toBe(true);
    expect(isGeminiTtsVoice("id-ID-GadisNeural")).toBe(false);
    expect(VoiceSchema.parse(GEMINI_CASUAL_VOICE)).toBe(GEMINI_CASUAL_VOICE);
    expect(GEMINI_CASUAL_STYLE).toContain("Casual");
    expect(GEMINI_CASUAL_STYLE).toContain("Jakarta");
    const wav = wrapPcmAsWav(Buffer.alloc(8, 1));
    expect(wav.subarray(0, 4).toString("ascii")).toBe("RIFF");
    expect(wav.length).toBe(52);
    expect(() => VoiceSchema.parse("xx-Unknown")).toThrow();
    const validUpdate = {
      title: "Uji",
      scenes: [
        {
          id: "scene-1",
          templateId: "bullet-list",
          narration: "Narasi pertama yang cukup panjang.",
          onScreenText: { headline: "Judul", items: ["Satu", "Dua"] },
          visualParams: { theme: "clean" },
          sfxCue: "none",
        },
        {
          id: "scene-2",
          templateId: "bullet-list",
          narration: "Narasi kedua yang cukup panjang.",
          onScreenText: { headline: "Judul", items: ["Satu", "Dua"] },
          visualParams: { theme: "clean" },
          sfxCue: "none",
        },
      ],
      speechRate: 10,
      speechPitch: -4,
      sentencePauseMs: 300,
      scenePauseMs: 200,
    };
    expect(UpdateProjectSchema.parse(validUpdate)).toMatchObject({
      speechRate: 10,
      speechPitch: -4,
      sentencePauseMs: 300,
      scenePauseMs: 200,
    });
    expect(() => UpdateProjectSchema.parse({ ...validUpdate, speechRate: MAX_SPEECH_RATE + 1 })).toThrow();
    expect(() => UpdateProjectSchema.parse({ ...validUpdate, speechPitch: 21 })).toThrow();
    expect(() => UpdateProjectSchema.parse({ ...validUpdate, sentencePauseMs: 900 })).toThrow();
    expect(() => UpdateProjectSchema.parse({ ...validUpdate, scenePauseMs: 1600 })).toThrow();
  });
});

describe("voice mix graph", () => {
  it("loudness-normalizes voice, ducks music harder, and keeps existing labels", () => {
    const graph = buildMixFilterGraph({
      voices: [{ startMs: 0 }, { startMs: 2000 }],
      sfx: [{ startMs: 100, volume: 0.5 }],
      hasMusic: true,
      musicVolume: 0.18,
      totalDurationMs: 5000,
    });
    const joined = graph.filters.join(";");
    expect(joined).toContain(VOICE_LOUDNORM_FILTER);
    expect(joined).toContain(MUSIC_DUCK_FILTER);
    expect(joined).toContain("sidechaincompress=threshold=0.02:ratio=8");
    expect(joined).toContain("asplit=2[voicemix][voicesidechain]");
    expect(joined).toContain("alimiter=limit=0.95");
    expect(graph.outputLabel).toBe("[out]");
  });
});

describe("pronunciation settings store", () => {
  let testDb: TestDb;
  let db: PrismaClient;

  beforeEach(() => {
    testDb = createTestDb("gerakkata-pronunciation-");
    db = testDb.db;
  });
  afterEach(async () => {
    await testDb.cleanup();
  });

  it("seeds defaults until explicitly saved and respects an empty list", async () => {
    expect(await getPronunciations(db)).toEqual(DEFAULT_PRONUNCIATIONS);
    await savePronunciations(db, [{ term: "QRIS", replacement: "kris" }]);
    expect(await getPronunciations(db)).toEqual([{ term: "QRIS", replacement: "kris" }]);
    await savePronunciations(db, []);
    expect(await getPronunciations(db)).toEqual([]);
  });
});

describe("voice settings persistence", () => {
  let testDb: TestDb;
  let db: PrismaClient;

  function storyboardFixture(): Storyboard {
    return {
      version: "1",
      title: "Suara Alami",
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
          templateId: "bullet-list",
          narration: "Catat kemajuanmu setiap hari agar mudah dievaluasi.",
          onScreenText: { headline: "Tiga kebiasaan", items: ["Catat", "Ulangi"] },
          visualParams: { theme: "clean" },
          sfxCue: "none",
        },
      ],
    };
  }

  beforeEach(() => {
    testDb = createTestDb("gerakkata-voice-settings-");
    db = testDb.db;
  });
  afterEach(async () => {
    await testDb.cleanup();
  });

  it("creates with defaults, duplicates, and transfers new voice fields", async () => {
    const created = await createProjectFromStoryboard(
      {
        inputText: "Cara membangun kebiasaan kecil",
        durationSec: 60,
        aspectRatio: "9:16",
        style: "clean",
        language: "id",
        voice: GOOGLE_TRANSLATE_VOICE,
      },
      storyboardFixture(),
      undefined,
      db,
    );
    expect(created.speechRate).toBe(0);
    expect(created.speechPitch).toBe(0);
    expect(created.sentencePauseMs).toBe(250);
    expect(created.scenePauseMs).toBe(180);

    await db.project.update({
      where: { id: created.id },
      data: { speechRate: 12, speechPitch: -4, sentencePauseMs: 400, scenePauseMs: 300 },
    });
    const copy = await duplicateProject(created.id, db);
    expect(copy.speechRate).toBe(12);
    expect(copy.speechPitch).toBe(-4);
    expect(copy.sentencePauseMs).toBe(400);
    expect(copy.scenePauseMs).toBe(300);

    const source = await db.project.findUniqueOrThrow({
      where: { id: created.id },
      include: { scenes: { orderBy: { order: "asc" } } },
    });
    const exported = buildStoryboardTransfer(source);
    expect(exported).toMatchObject({
      speechRate: 12,
      speechPitch: -4,
      sentencePauseMs: 400,
      scenePauseMs: 300,
    });

    const legacy = { ...exported } as Record<string, unknown>;
    delete legacy.speechRate;
    delete legacy.speechPitch;
    delete legacy.sentencePauseMs;
    delete legacy.scenePauseMs;
    const parsed = parseStoryboardTransfer(legacy);
    expect(parsed).toMatchObject({
      speechRate: 0,
      speechPitch: 0,
      sentencePauseMs: 250,
      scenePauseMs: 180,
    });

    const imported = await importStoryboardTransfer({ ...exported, title: "Impor Suara" }, db);
    expect(imported.speechRate).toBe(12);
    expect(imported.speechPitch).toBe(-4);
    expect(imported.sentencePauseMs).toBe(400);
    expect(imported.scenePauseMs).toBe(300);
  });
});
