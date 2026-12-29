import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "../generated/prisma/client";
import {
  createProjectFromStoryboard,
  duplicateProject,
  duplicateProjectTitle,
  updateProjectStoryboard,
  UpdateProjectSchema,
} from "../src/lib/storyboard/project";
import type { Storyboard } from "../src/lib/storyboard/schema";
import { createTestDb, type TestDb } from "./helpers/test-db";

function storyboardFixture(): Storyboard {
  return {
    version: "1",
    title: "Kopi Rumahan",
    language: "id",
    aspectRatio: "9:16",
    style: "bold",
    scenes: [
      {
        id: "scene-1",
        templateId: "title-hook",
        narration: "Mulai hari dengan secangkir kopi rumahan yang mudah dibuat.",
        onScreenText: { headline: "Kopi rumahan", subheadline: "Mudah dan hemat" },
        visualParams: { theme: "bold", layout: "center" },
        sfxCue: "pop",
      },
      {
        id: "scene-2",
        templateId: "bullet-list",
        narration: "Siapkan biji kopi, air panas, dan waktu seduh yang tepat.",
        onScreenText: { headline: "Tiga bahan", items: ["Biji kopi", "Air panas"] },
        visualParams: { theme: "bold" },
        sfxCue: "ding",
      },
    ],
  };
}

let testDb: TestDb;
let db: PrismaClient;

async function createSourceProject() {
  return createProjectFromStoryboard(
    {
      inputText: "Cara membuat kopi rumahan",
      durationSec: 60,
      aspectRatio: "9:16",
      style: "bold",
      language: "id",
      voice: "id-ID-ArdiNeural",
    },
    storyboardFixture(),
    undefined,
    db,
  );
}

beforeEach(() => {
  testDb = createTestDb("gerakkata-project-");
  db = testDb.db;
});

afterEach(async () => {
  await testDb.cleanup();
});

describe("duplicating projects", () => {
  it("copies metadata and scenes into a fresh draft without render history", async () => {
    const source = await createSourceProject();
    await db.project.update({
      where: { id: source.id },
      data: { musicVolume: 0.5, sfxVolume: 0.2 },
    });
    const sourceScenes = await db.scene.findMany({
      where: { projectId: source.id },
      orderBy: { order: "asc" },
    });
    await db.scene.update({
      where: { id: sourceScenes[0].id },
      data: {
        durationMs: 3200,
        audioPath: "/tmp/gerakkata/voice-0.mp3",
        wordTimings: [{ word: "Mulai", startMs: 0, endMs: 200 }],
      },
    });
    await db.renderJob.create({
      data: {
        projectId: source.id,
        status: "done",
        stage: "done",
        progress: 100,
        quality: "full",
        outputPath: "source.mp4",
      },
    });

    const copy = await duplicateProject(source.id, db);
    expect(copy.id).not.toBe(source.id);
    expect(copy.title).toBe("Kopi Rumahan (salinan)");
    expect(copy.status).toBe("draft");
    expect(copy.inputText).toBe("Cara membuat kopi rumahan");
    expect(copy.language).toBe("id");
    expect(copy.durationSec).toBe(60);
    expect(copy.aspectRatio).toBe("9:16");
    expect(copy.style).toBe("bold");
    expect(copy.voice).toBe("id-ID-ArdiNeural");
    expect(copy.musicVolume).toBe(0.5);
    expect(copy.sfxVolume).toBe(0.2);

    const copiedScenes = await db.scene.findMany({
      where: { projectId: copy.id },
      orderBy: { order: "asc" },
    });
    expect(copiedScenes).toHaveLength(2);
    for (let i = 0; i < sourceScenes.length; i += 1) {
      const original = sourceScenes[i];
      const copied = copiedScenes[i];
      expect(copied.id).not.toBe(original.id);
      expect(copied.order).toBe(original.order);
      expect(copied.narration).toBe(original.narration);
      expect(copied.templateId).toBe(original.templateId);
      expect(copied.onScreenText).toEqual(original.onScreenText);
      expect(copied.visualParams).toEqual(original.visualParams);
      expect(copied.sfxCue).toBe(original.sfxCue);
      expect(copied.durationMs).toBeNull();
      expect(copied.audioPath).toBeNull();
      expect(copied.wordTimings).toBeNull();
    }
    expect(await db.renderJob.count({ where: { projectId: copy.id } })).toBe(0);
  });

  it("numbers repeated copies and rejects a missing source project", async () => {
    const source = await createSourceProject();
    const first = await duplicateProject(source.id, db);
    const second = await duplicateProject(source.id, db);
    const third = await duplicateProject(first.id, db);
    expect(first.title).toBe("Kopi Rumahan (salinan)");
    expect(second.title).toBe("Kopi Rumahan (salinan 2)");
    expect(third.title).toBe("Kopi Rumahan (salinan 3)");
    await expect(duplicateProject("missing-project", db)).rejects.toThrow("Proyek tidak ditemukan.");
  });

  it("stores validated audio volumes with storyboard updates", async () => {
    const source = await createSourceProject();
    const update = UpdateProjectSchema.parse({
      title: "Kopi Rumahan Baru",
      scenes: storyboardFixture().scenes,
      musicVolume: 0.3,
      sfxVolume: 0,
    });
    await updateProjectStoryboard(source.id, update, db);
    const updated = await db.project.findUniqueOrThrow({ where: { id: source.id } });
    expect(updated.title).toBe("Kopi Rumahan Baru");
    expect(updated.musicVolume).toBe(0.3);
    expect(updated.sfxVolume).toBe(0);
    expect(() =>
      UpdateProjectSchema.parse({
        title: "Kopi",
        scenes: storyboardFixture().scenes,
        musicVolume: 1.5,
      }),
    ).toThrow();
    expect(() =>
      UpdateProjectSchema.parse({
        title: "Kopi",
        scenes: storyboardFixture().scenes,
        sfxVolume: -0.1,
      }),
    ).toThrow();
  });

  it("updates project style, aspect ratio, and voice while normalizing scene themes", async () => {
    const source = await createSourceProject();
    const update = UpdateProjectSchema.parse({
      title: "Kopi Lanskap",
      scenes: storyboardFixture().scenes,
      style: "calm",
      aspectRatio: "16:9",
      voice: "id-ID-GadisNeural",
    });
    await updateProjectStoryboard(source.id, update, db);
    const updated = await db.project.findUniqueOrThrow({ where: { id: source.id } });
    expect(updated.title).toBe("Kopi Lanskap");
    expect(updated.style).toBe("calm");
    expect(updated.aspectRatio).toBe("16:9");
    expect(updated.voice).toBe("id-ID-GadisNeural");
    const scenes = await db.scene.findMany({ where: { projectId: source.id } });
    expect(scenes).toHaveLength(2);
    for (const scene of scenes) {
      expect((scene.visualParams as { theme: string }).theme).toBe("calm");
    }
    expect(() =>
      UpdateProjectSchema.parse({
        title: "Kopi",
        scenes: storyboardFixture().scenes,
        aspectRatio: "4:3",
      }),
    ).toThrow();
    expect(() =>
      UpdateProjectSchema.parse({
        title: "Kopi",
        scenes: storyboardFixture().scenes,
        voice: "xx-UnknownNeural",
      }),
    ).toThrow();
  });

  it("stores, duplicates, and updates optional scene image metadata", async () => {
    const storyboard = storyboardFixture();
    storyboard.scenes[0].image = {
      query: "coffee cup",
      alt: "Cup of coffee",
      fileName: `${"a".repeat(24)}.jpg`,
      source: "openverse",
      sourceUrl: "https://www.flickr.com/photos/example/123",
      author: "Etenil",
      license: "CC BY-SA 2.0",
    };
    const created = await createProjectFromStoryboard(
      {
        inputText: "Cara membuat kopi rumahan",
        durationSec: 60,
        aspectRatio: "9:16",
        style: "bold",
        language: "id",
        voice: "id-ID-ArdiNeural",
      },
      storyboard,
      undefined,
      db,
    );
    const scenes = await db.scene.findMany({
      where: { projectId: created.id },
      orderBy: { order: "asc" },
    });
    expect(scenes[0].image).toEqual(storyboard.scenes[0].image);
    expect(scenes[1].image).toBeNull();

    const copy = await duplicateProject(created.id, db);
    const copiedScenes = await db.scene.findMany({
      where: { projectId: copy.id },
      orderBy: { order: "asc" },
    });
    expect(copiedScenes[0].image).toEqual(storyboard.scenes[0].image);

    const changed = storyboardFixture();
    changed.scenes[1].image = { query: "hot water", source: "wikimedia", license: "CC0" };
    const update = UpdateProjectSchema.parse({ title: "Kopi Baru", scenes: changed.scenes });
    await updateProjectStoryboard(created.id, update, db);
    const updatedScenes = await db.scene.findMany({
      where: { projectId: created.id },
      orderBy: { order: "asc" },
    });
    expect(updatedScenes[0].image).toBeNull();
    expect(updatedScenes[1].image).toEqual(changed.scenes[1].image);
    expect(() =>
      UpdateProjectSchema.parse({
        title: "Kopi",
        scenes: [{ ...storyboard.scenes[0], image: { query: "x", fileName: "../evil.jpg" } }, storyboard.scenes[1]],
      }),
    ).toThrow();
  });

  it("keeps duplicated titles within 120 characters", () => {
    const longTitle = "A".repeat(120);
    const copyTitle = duplicateProjectTitle(longTitle, []);
    expect(copyTitle.length).toBeLessThanOrEqual(120);
    expect(copyTitle.endsWith(" (salinan)")).toBe(true);
    const secondTitle = duplicateProjectTitle(longTitle, [copyTitle]);
    expect(secondTitle.length).toBeLessThanOrEqual(120);
    expect(secondTitle.endsWith(" (salinan 2)")).toBe(true);
  });
});
