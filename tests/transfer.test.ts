import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "../generated/prisma/client";
import { createProjectFromStoryboard } from "../src/lib/storyboard/project";
import type { Storyboard } from "../src/lib/storyboard/schema";
import {
  buildStoryboardTransfer,
  exportFilename,
  importStoryboardTransfer,
  parseStoryboardTransfer,
  TRANSFER_FORMAT,
  TRANSFER_VERSION,
} from "../src/lib/storyboard/transfer";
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
        image: {
          query: "coffee cup",
          alt: "Cup of coffee",
          fileName: `${"a".repeat(24)}.jpg`,
          source: "openverse",
          sourceUrl: "https://www.flickr.com/photos/example/123",
          author: "Etenil",
          license: "CC BY-SA 2.0",
        },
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
  const project = await createProjectFromStoryboard(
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
  await db.project.update({
    where: { id: project.id },
    data: { musicVolume: 0.25, sfxVolume: 0.7 },
  });
  return db.project.findUniqueOrThrow({
    where: { id: project.id },
    include: { scenes: { orderBy: { order: "asc" } } },
  });
}

beforeEach(() => {
  testDb = createTestDb("gerakkata-transfer-");
  db = testDb.db;
});

afterEach(async () => {
  await testDb.cleanup();
});

describe("storyboard JSON transfer", () => {
  it("exports a saved project as a portable validated snapshot", async () => {
    const source = await createSourceProject();
    const transfer = buildStoryboardTransfer(source);
    expect(transfer.format).toBe(TRANSFER_FORMAT);
    expect(transfer.version).toBe(TRANSFER_VERSION);
    expect(transfer.title).toBe("Kopi Rumahan");
    expect(transfer.inputText).toBe("Cara membuat kopi rumahan");
    expect(transfer.durationSec).toBe(60);
    expect(transfer.aspectRatio).toBe("9:16");
    expect(transfer.style).toBe("bold");
    expect(transfer.voice).toBe("id-ID-ArdiNeural");
    expect(transfer.musicVolume).toBe(0.25);
    expect(transfer.sfxVolume).toBe(0.7);
    expect(transfer.scenes).toHaveLength(2);
    expect(transfer.scenes[0].templateId).toBe("title-hook");
    expect(transfer.scenes[0].image).toEqual(storyboardFixture().scenes[0].image);
    expect(transfer.scenes[1].onScreenText).toEqual({
      headline: "Tiga bahan",
      items: ["Biji kopi", "Air panas"],
    });
    expect(parseStoryboardTransfer(JSON.parse(JSON.stringify(transfer)))).toEqual(transfer);
  });

  it("normalizes scene ids and scene themes to the imported project theme", async () => {
    const source = await createSourceProject();
    const exported = buildStoryboardTransfer(source);
    const changed = {
      ...exported,
      style: "calm",
      scenes: [
        { ...exported.scenes[0], id: "scene-4", visualParams: { theme: "bold", layout: "left" } },
        { ...exported.scenes[1], id: "scene-9", visualParams: { theme: "bold" } },
      ],
    };
    const parsed = parseStoryboardTransfer(changed);
    expect(parsed.style).toBe("calm");
    expect(parsed.scenes.map((scene) => scene.id)).toEqual(["scene-1", "scene-2"]);
    expect(parsed.scenes[0].visualParams).toEqual({ theme: "calm", layout: "left" });
    expect(parsed.scenes[1].visualParams).toEqual({ theme: "calm" });
  });

  it("defaults audio volumes when older JSON omits them", async () => {
    const source = await createSourceProject();
    const exported = buildStoryboardTransfer(source);
    const { musicVolume: _music, sfxVolume: _sfx, ...withoutAudio } = exported;
    const parsed = parseStoryboardTransfer(withoutAudio);
    expect(parsed.musicVolume).toBe(0.18);
    expect(parsed.sfxVolume).toBe(0.45);
  });

  it("imports a transfer as a fresh draft project with no render history", async () => {
    const source = await createSourceProject();
    const exported = buildStoryboardTransfer(source);
    const created = await importStoryboardTransfer(
      parseStoryboardTransfer({ ...exported, title: "Kopi Impor", style: "calm" }),
      db,
    );
    expect(created.id).not.toBe(source.id);
    const imported = await db.project.findUniqueOrThrow({
      where: { id: created.id },
      include: { scenes: { orderBy: { order: "asc" } }, renderJobs: true },
    });
    expect(imported.title).toBe("Kopi Impor");
    expect(imported.inputText).toBe("Cara membuat kopi rumahan");
    expect(imported.status).toBe("draft");
    expect(imported.language).toBe("id");
    expect(imported.durationSec).toBe(60);
    expect(imported.aspectRatio).toBe("9:16");
    expect(imported.style).toBe("calm");
    expect(imported.voice).toBe("id-ID-ArdiNeural");
    expect(imported.musicVolume).toBe(0.25);
    expect(imported.sfxVolume).toBe(0.7);
    expect(imported.renderJobs).toHaveLength(0);
    expect(imported.scenes).toHaveLength(2);
    for (const scene of imported.scenes) {
      expect((scene.visualParams as { theme: string }).theme).toBe("calm");
      expect(scene.durationMs).toBeNull();
      expect(scene.audioPath).toBeNull();
      expect(scene.wordTimings).toBeNull();
    }
    expect(imported.scenes[0].image).toEqual(storyboardFixture().scenes[0].image);
  });

  it("rejects malformed or unsupported transfer payloads", async () => {
    const source = await createSourceProject();
    const valid = buildStoryboardTransfer(source);
    expect(() => parseStoryboardTransfer({ ...valid, format: "other" })).toThrow();
    expect(() => parseStoryboardTransfer({ ...valid, version: 2 })).toThrow();
    expect(() => parseStoryboardTransfer({ ...valid, scenes: valid.scenes.slice(0, 1) })).toThrow();
    expect(() => parseStoryboardTransfer({ ...valid, musicVolume: 1.5 })).toThrow();
    expect(() => parseStoryboardTransfer({ ...valid, sfxVolume: -0.1 })).toThrow();
    expect(() => parseStoryboardTransfer({ ...valid, extraField: true })).toThrow();
    expect(() => parseStoryboardTransfer({ ...valid, title: " " })).toThrow();
    expect(() => parseStoryboardTransfer(null)).toThrow();
  });

  it("builds safe ASCII download filenames", () => {
    expect(exportFilename("Kopi Rumahan: Tips & Trik!")).toBe("kopi-rumahan-tips-trik.gerakkata.json");
    expect(exportFilename("   ")).toBe("proyek.gerakkata.json");
    expect(exportFilename("../../etc/passwd")).toBe("etc-passwd.gerakkata.json");
    expect(exportFilename("A".repeat(200)).length).toBeLessThanOrEqual("a".repeat(60).length + ".gerakkata.json".length);
  });
});
