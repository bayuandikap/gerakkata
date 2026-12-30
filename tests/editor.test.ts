import { describe, expect, it } from "vitest";
import type { ProjectDto } from "../src/lib/api/types";
import {
  TEMPLATE_DEFAULT_TEXT,
  TEMPLATE_FIELDS,
  buildScenePayload,
  duplicateEditableScene,
  cloneRecord,
  isDraftDirty,
  newScene,
  stableStringify,
  switchSceneTemplate,
  toEditableScenes,
  validateEditable,
  type EditableScene,
} from "../src/lib/storyboard/editor";
import { SceneSchema, TEMPLATE_IDS } from "../src/lib/storyboard/schema";

function scene(templateId: string, narration = "Narasi contoh yang cukup panjang."): EditableScene {
  return {
    key: `k-${templateId}`,
    templateId,
    narration,
    onScreenText: cloneRecord(TEMPLATE_DEFAULT_TEXT[templateId]),
    visualParams: { theme: "clean" },
    sfxCue: "none",
  };
}

function projectFixture(): ProjectDto {
  return {
    id: "p1",
    title: "Proyek uji",
    inputText: "Ide uji",
    language: "id",
    durationSec: 60,
    aspectRatio: "16:9",
    style: "clean",
    voice: "id-ID-GadisNeural",
    musicVolume: 0.18,
    sfxVolume: 0.45,
    status: "draft",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    scenes: [
      {
        id: "db-scene-1",
        order: 0,
        narration: "Narasi pertama yang cukup panjang.",
        onScreenText: { headline: "Judul pertama", subheadline: "Sub" },
        templateId: "title-hook",
        visualParams: { theme: "clean", layout: "center" },
        sfxCue: "pop",
        image: undefined,
        durationMs: null,
        wordTimings: null,
      },
      {
        id: "db-scene-2",
        order: 1,
        narration: "Narasi kedua yang cukup panjang.",
        onScreenText: { quote: "Kutipan uji", author: "GerakKata" },
        templateId: "quote",
        visualParams: { theme: "clean" },
        sfxCue: "none",
        image: undefined,

        durationMs: null,
        wordTimings: null,
      },
    ],
    latestJob: null,
    recentJobs: [],
  };
}

describe("editor draft helpers", () => {
  it("has structured fields and valid defaults for all 7 templates", () => {
    for (const templateId of TEMPLATE_IDS) {
      expect(TEMPLATE_FIELDS[templateId]?.length).toBeGreaterThan(0);
      expect(TEMPLATE_DEFAULT_TEXT[templateId]).toBeTruthy();
      expect(validateEditable("Judul", [newScene("clean"), scene(templateId)])).toBeNull();
      const payload = buildScenePayload([newScene("clean"), scene(templateId)], "clean");
      expect(() => SceneSchema.parse(payload[1])).not.toThrow();
    }
  });

  it("accepts empty optional fields such as subheadline and author", () => {
    const first = scene("title-hook");
    first.onScreenText = { headline: "Judul", subheadline: "" };
    const second = scene("quote");
    second.onScreenText = { quote: "Kutipan", author: "" };
    expect(validateEditable("Judul", [first, second])).toBeNull();
  });

  it("validates required text, list bounds, narration, title, and scene count in Indonesian", () => {
    expect(validateEditable("   ", [newScene("clean"), newScene("clean")])).toBe(
      "Judul proyek wajib diisi.",
    );
    expect(validateEditable("Judul", [newScene("clean")])).toBe("Storyboard minimal berisi 2 scene.");

    const tooShort = [newScene("clean"), scene("quote", "pendek")];
    expect(validateEditable("Judul", tooShort)).toBe("Scene 2: narasi minimal 8 karakter.");

    const missingQuote = [scene("quote"), newScene("clean")];
    missingQuote[0].onScreenText = { quote: "   " };
    expect(validateEditable("Judul", missingQuote)).toBe("Scene 1: Kutipan wajib diisi.");

    const oneItem = [scene("bullet-list"), newScene("clean")];
    oneItem[0].onScreenText = { headline: "Poin", items: ["Hanya satu"] };
    expect(validateEditable("Judul", oneItem)).toBe("Scene 1: Poin daftar minimal 2 item.");

    const blankItem = [scene("bullet-list"), newScene("clean")];
    blankItem[0].onScreenText = { headline: "Poin", items: ["Satu", " "] };
    expect(validateEditable("Judul", blankItem)).toBe("Scene 1: setiap poin wajib diisi.");
  });

  it("tracks unsaved changes robustly regardless of key order and scene ids", () => {
    const project = projectFixture();
    const editable = toEditableScenes(project);
    expect(isDraftDirty(project, project.title, editable)).toBe(false);
    expect(isDraftDirty(project, `${project.title} `, editable)).toBe(true);

    editable[0] = { ...editable[0], narration: "Narasi yang sudah diubah." };
    expect(isDraftDirty(project, project.title, editable)).toBe(true);

    editable[0] = { ...editable[0], narration: "Narasi pertama yang cukup panjang." };
    expect(isDraftDirty(project, project.title, editable)).toBe(false);

    expect(stableStringify({ b: 1, a: { d: 2, c: 3 } })).toBe(
      stableStringify({ a: { c: 3, d: 2 }, b: 1 }),
    );
  });

  it("deep-copies a scene for duplication without sharing editable state", () => {
    const project = projectFixture();
    const editable = toEditableScenes(project);
    const source = editable[0];
    const copy = duplicateEditableScene(source);
    expect(copy.key).not.toBe(source.key);
    expect(copy.templateId).toBe(source.templateId);
    expect(copy.narration).toBe(source.narration);
    expect(copy.onScreenText).toEqual(source.onScreenText);
    expect(copy.visualParams).toEqual(source.visualParams);
    expect(copy.sfxCue).toBe(source.sfxCue);
    copy.onScreenText.headline = "Judul salinan";
    (copy.onScreenText.items as string[] | undefined)?.push?.("Poin tambahan");
    expect(source.onScreenText).not.toEqual(copy.onScreenText);
    const payload = buildScenePayload([source, copy, editable[1]], project.style);
    expect(payload.map((scene) => scene.id)).toEqual(["scene-1", "scene-2", "scene-3"]);
  });

  it("marks style, aspect ratio, and voice changes dirty and clean again when restored", () => {
    const project = projectFixture();
    const editable = toEditableScenes(project);
    const base = {
      musicVolume: project.musicVolume,
      sfxVolume: project.sfxVolume,
      style: project.style,
      aspectRatio: project.aspectRatio,
      voice: project.voice,
    };
    expect(isDraftDirty(project, project.title, editable, base)).toBe(false);
    expect(isDraftDirty(project, project.title, editable, { ...base, style: "bold" })).toBe(true);
    expect(isDraftDirty(project, project.title, editable, { ...base, aspectRatio: "9:16" })).toBe(true);
    expect(
      isDraftDirty(project, project.title, editable, { ...base, voice: "id-ID-ArdiNeural" }),
    ).toBe(true);
    expect(isDraftDirty(project, project.title, editable, base)).toBe(false);
  });

  it("marks audio volume changes dirty and clean again when restored", () => {
    const project = projectFixture();
    const editable = toEditableScenes(project);
    expect(
      isDraftDirty(project, project.title, editable, { musicVolume: 0.18, sfxVolume: 0.45 }),
    ).toBe(false);
    expect(
      isDraftDirty(project, project.title, editable, { musicVolume: 0.3, sfxVolume: 0.45 }),
    ).toBe(true);
    expect(
      isDraftDirty(project, project.title, editable, { musicVolume: 0, sfxVolume: 0 }),
    ).toBe(true);
    expect(
      isDraftDirty(project, project.title, editable, { musicVolume: 0.18, sfxVolume: 0.45 }),
    ).toBe(false);
  });

  it("builds sequential scene ids and applies the project theme to visual params", () => {
    const project = projectFixture();
    project.style = "bold";
    const editable = toEditableScenes(project);
    editable[0].visualParams = { theme: "calm", layout: "left" };
    editable.reverse();
    const payload = buildScenePayload(editable, "bold");
    expect(payload.map((item) => item.id)).toEqual(["scene-1", "scene-2"]);
    expect(payload[0].templateId).toBe("quote");
    expect(payload[0].visualParams).toEqual({ theme: "bold" });
    expect(payload[1].templateId).toBe("title-hook");
    expect(payload[1].visualParams).toEqual({ theme: "bold", layout: "left" });
  });

  it("switches templates with safe defaults and preserves the headline when supported", () => {
    const original = scene("bullet-list");
    original.onScreenText = { headline: "Judul dipertahankan", items: ["A", "B"] };
    const next = switchSceneTemplate(original, "big-number", "calm");
    expect(next.templateId).toBe("big-number");
    expect(next.onScreenText).toEqual({
      headline: "Judul dipertahankan",
      number: "26°C",
      caption: "Keterangan singkat",
    });
    expect(next.visualParams).toEqual({ theme: "calm" });

    const toQuote = switchSceneTemplate(original, "quote", "calm");
    expect(toQuote.onScreenText).toEqual(TEMPLATE_DEFAULT_TEXT.quote);
    expect(switchSceneTemplate(original, "bullet-list", "calm")).toBe(original);
  });

  it("preserves topic images through editing, dirty tracking, duplication, and payloads", () => {
    const project = projectFixture();
    project.scenes[0].image = {
      query: "coffee cup",
      alt: "Cup of coffee",
      fileName: `${"a".repeat(24)}.jpg`,
      source: "openverse",
      sourceUrl: "https://www.flickr.com/photos/example/123",
      author: "Etenil",
      license: "CC BY-SA 2.0",
    };
    const editable = toEditableScenes(project);
    expect(editable[0].image).toEqual(project.scenes[0].image);
    expect(editable[0].image).not.toBe(project.scenes[0].image);
    expect(isDraftDirty(project, project.title, editable)).toBe(false);

    const copy = duplicateEditableScene(editable[0]);
    expect(copy.image).toEqual(editable[0].image);
    expect(copy.image).not.toBe(editable[0].image);
    copy.image!.query = "coffee beans";

    editable[0].image = { ...editable[0].image!, query: "coffee beans" };
    expect(isDraftDirty(project, project.title, editable)).toBe(true);
    expect(buildScenePayload(editable, "clean")[0].image?.query).toBe("coffee beans");

    const switched = switchSceneTemplate(editable[0], "bullet-list", "clean");
    expect(switched.image).toEqual(editable[0].image);
    expect(switched.image).not.toBe(editable[0].image);

    const invalid = [editable[0], editable[1]];
    invalid[0] = { ...invalid[0], image: { query: "   " } };
    expect(validateEditable(project.title, invalid)).toBe("Scene 1: kata kunci gambar wajib diisi.");
    invalid[0] = { ...invalid[0], image: { query: "x".repeat(101) } };
    expect(validateEditable(project.title, invalid)).toBe("Scene 1: kata kunci gambar maksimal 100 karakter.");
  });

  it("treats removing a scene image as a dirty edit", () => {
    const project = projectFixture();
    project.scenes[0].image = { query: "coffee cup" };
    const editable = toEditableScenes(project);
    expect(isDraftDirty(project, project.title, editable)).toBe(false);
    editable[0].image = undefined;
    expect(isDraftDirty(project, project.title, editable)).toBe(true);
    expect(buildScenePayload(editable, "clean")[0].image).toBeUndefined();
  });
});
