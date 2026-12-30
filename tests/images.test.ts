import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "../generated/prisma/client";
import { GET as getImage } from "../src/app/api/images/[name]/route";
import { POST as searchImage } from "../src/app/api/images/search/route";
import {
  buildOpenverseUrl,
  buildWikimediaUrl,
  enrichScenesWithImages,
  parseOpenverseResponse,
  parseWikimediaResponse,
  resolveSceneImage,
  resolveSceneImageCandidates,
} from "../src/lib/images/resolve";
import {
  copySceneImageToWorkingDir,
  getImagesDir,
  imageFileNameFrom,
  isValidImageFileName,
  removeUnreferencedImageFiles,
  resolveStoredImagePath,
} from "../src/lib/images/storage";
import { createProjectFromStoryboard } from "../src/lib/storyboard/project";
import type { Scene, Storyboard } from "../src/lib/storyboard/schema";
import { createTestDb, type TestDb } from "./helpers/test-db";

const JPEG_BYTES = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
  Buffer.alloc(700, 0x11),
]);

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function imageResponse(bytes = JPEG_BYTES, contentType = "image/jpeg"): Response {
  return new Response(bytes, { status: 200, headers: { "Content-Type": contentType } });
}

function openverseCandidate(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    title: "Cup of coffee",
    url: "https://live.staticflickr.com/4070/coffee_b.jpg",
    foreign_landing_url: "https://www.flickr.com/photos/example/123",
    creator: "Etenil",
    license: "by-sa",
    license_version: "2.0",
    width: 1024,
    height: 768,
    filetype: "image/jpeg",
    ...overrides,
  };
}

function wikimediaPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    query: {
      pages: {
        "1": {
          index: 1,
          title: "File:Coffee cup.jpg",
          imageinfo: [
            {
              url: "https://upload.wikimedia.org/wikipedia/commons/c/coffee.jpg",
              thumburl: "https://upload.wikimedia.org/wikipedia/commons/thumb/c/coffee.jpg/1280px-coffee.jpg",
              descriptionurl: "https://commons.wikimedia.org/wiki/File:Coffee_cup.jpg",
              mime: "image/jpeg",
              thumbwidth: 1280,
              thumbheight: 960,
              extmetadata: {
                ImageDescription: { value: "A <b>fresh</b> cup of coffee" },
                Artist: { value: '<a href="/wiki/User:Alice">Alice</a>' },
                LicenseShortName: { value: "CC BY-SA 4.0" },
              },
              ...overrides,
            },
          ],
        },
      },
    },
  };
}

function sceneWithText(): Scene {
  return {
    id: "scene-1",
    templateId: "title-hook",
    narration: "Secangkir kopi rumahan bisa membuat pagi terasa lebih hangat.",
    onScreenText: { headline: "Kopi rumahan", subheadline: "Mudah dibuat" },
    visualParams: { theme: "clean", layout: "center" },
    sfxCue: "pop",
  } as Scene;
}

let tempDir: string;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "gerakkata-images-"));
});

afterEach(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
  delete process.env.GERAKKATA_IMAGES_DIR;
  vi.unstubAllGlobals();
});

describe("image search URL and response parsing", () => {
  it("builds free provider search URLs without API keys", () => {
    const openverse = new URL(buildOpenverseUrl("coffee beans"));
    expect(openverse.searchParams.get("q")).toBe("coffee beans");
    expect(openverse.searchParams.get("license_type")).toBe("commercial");
    expect(openverse.toString()).not.toContain("key=");

    const wikimedia = new URL(buildWikimediaUrl("coffee beans"));
    expect(wikimedia.searchParams.get("gsrsearch")).toContain("coffee beans");
    expect(wikimedia.searchParams.get("gsrnamespace")).toBe("6");
    expect(wikimedia.toString()).not.toContain("key=");
  });

  it("keeps only commercial-friendly Openverse candidates", () => {
    const candidates = parseOpenverseResponse({
      results: [
        openverseCandidate(),
        openverseCandidate({ license: "by-nc", url: "https://example.com/nc.jpg" }),
        openverseCandidate({ license: "cc0", url: "https://example.com/zero.jpg", width: 100, height: 80 }),
        openverseCandidate({ url: "https://example.com/vector.svg", filetype: "image/svg+xml" }),
      ],
    });
    expect(candidates).toHaveLength(1);
    expect(candidates[0].provider).toBe("openverse");
    expect(candidates[0].license).toBe("CC BY-SA 2.0");
    expect(candidates[0].author).toBe("Etenil");
  });

  it("parses Wikimedia Commons images with attribution and strips HTML metadata", () => {
    const candidates = parseWikimediaResponse(wikimediaPayload());
    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toMatchObject({
      provider: "wikimedia",
      imageUrl: "https://upload.wikimedia.org/wikipedia/commons/thumb/c/coffee.jpg/1280px-coffee.jpg",
      sourceUrl: "https://commons.wikimedia.org/wiki/File:Coffee_cup.jpg",
      alt: "A fresh cup of coffee",
      author: "Alice",
      license: "CC BY-SA 4.0",
    });
    expect(parseWikimediaResponse({ error: { code: "busy" } })).toEqual([]);
  });
});

describe("topic image resolution", () => {
  it("downloads an Openverse image locally with validated metadata and magic bytes", async () => {
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.startsWith("https://api.openverse.org/")) {
        return jsonResponse({ results: [openverseCandidate()] });
      }
      if (url === "https://live.staticflickr.com/4070/coffee_b.jpg") {
        return imageResponse();
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as unknown as typeof fetch;

    const image = await resolveSceneImage("coffee beans", { fetchImpl, imagesDir: tempDir });
    expect(image.fileName).toMatch(/^[a-f0-9]{24}\.jpg$/);
    expect(image.source).toBe("openverse");
    expect(image.sourceUrl).toBe("https://www.flickr.com/photos/example/123");
    expect(image.alt).toBe("Cup of coffee");
    expect(image.license).toBe("CC BY-SA 2.0");
    const storedPath = resolveStoredImagePath(image.fileName!, tempDir);
    expect(storedPath).toBeTruthy();
    expect(fs.statSync(storedPath!).size).toBe(JPEG_BYTES.length);
    expect(isValidImageFileName(image.fileName)).toBe(true);
  });

  it("falls back to Wikimedia when Openverse returns no results", async () => {
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.startsWith("https://api.openverse.org/")) return jsonResponse({ results: [] });
      if (url.startsWith("https://commons.wikimedia.org/w/api.php")) {
        return jsonResponse(wikimediaPayload());
      }
      if (url.includes("upload.wikimedia.org")) return imageResponse();
      throw new Error(`Unexpected URL: ${url}`);
    }) as unknown as typeof fetch;

    const image = await resolveSceneImage("coffee cup", { fetchImpl, imagesDir: tempDir });
    expect(image.fileName).toMatch(/^[a-f0-9]{24}\.jpg$/);
    expect(image.source).toBe("wikimedia");
    expect(image.author).toBe("Alice");
    expect(image.license).toBe("CC BY-SA 4.0");
  });

  it("keeps the search query when providers return non-image content or fail", async () => {
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.startsWith("https://api.openverse.org/")) {
        return jsonResponse({ results: [openverseCandidate()] });
      }
      if (url.includes("flickr")) {
        return imageResponse(Buffer.from("<html>not an image</html>".repeat(40)), "text/html");
      }
      return jsonResponse({ error: { code: "busy" } });
    }) as unknown as typeof fetch;

    const image = await resolveSceneImage("coffee beans", { fetchImpl, imagesDir: tempDir });
    expect(image).toEqual({ query: "coffee beans" });
    expect(fs.readdirSync(tempDir)).toEqual([]);
  });

  it("downloads several previewable candidates for one query", async () => {
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.startsWith("https://api.openverse.org/")) {
        return jsonResponse({
          results: [
            openverseCandidate(),
            openverseCandidate({
              title: "Coffee beans",
              url: "https://live.staticflickr.com/4070/coffee_beans.jpg",
              foreign_landing_url: "https://www.flickr.com/photos/example/456",
              creator: "Bob",
              license: "by",
              width: 800,
              height: 600,
            }),
            openverseCandidate({ width: 100, height: 100, url: "https://example.com/tiny.jpg" }),
          ],
        });
      }
      if (url.includes("upload.wikimedia.org")) return jsonResponse(wikimediaPayload());
      if (url.includes("commons.wikimedia.org/w/api.php")) return jsonResponse({ query: { pages: {} } });
      if (url.includes("staticflickr.com")) return imageResponse();
      throw new Error(`Unexpected URL: ${url}`);
    }) as unknown as typeof fetch;

    const candidates = await resolveSceneImageCandidates("coffee", {
      fetchImpl,
      imagesDir: tempDir,
      maxCandidates: 3,
    });
    expect(candidates).toHaveLength(2);
    expect(candidates[0]?.alt).toBe("Cup of coffee");
    expect(candidates[1]?.alt).toBe("Coffee beans");
    expect(candidates[0]?.fileName).not.toBe(candidates[1]?.fileName);
    for (const candidate of candidates) {
      expect(isValidImageFileName(candidate.fileName)).toBe(true);
      expect(fs.existsSync(resolveStoredImagePath(candidate.fileName!, tempDir)!)).toBe(true);
    }
  });

  it("reuses an existing local file without hitting the network", async () => {
    const fileName = `${"a".repeat(24)}.jpg`;
    fs.writeFileSync(path.join(tempDir, fileName), JPEG_BYTES);
    const fetchImpl = vi.fn(async () => {
      throw new Error("network should not be called");
    }) as unknown as typeof fetch;
    const scene: Scene = {
      ...sceneWithText(),
      image: { query: "coffee beans", fileName },
    };
    const [enriched] = await enrichScenesWithImages([scene], "Kopi rumahan", {
      fetchImpl,
      imagesDir: tempDir,
    });
    expect(enriched.image?.fileName).toBe(fileName);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("derives a safe query and downloads a missing image for older scenes", async () => {
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.startsWith("https://api.openverse.org/")) {
        return jsonResponse({ results: [openverseCandidate()] });
      }
      return imageResponse();
    }) as unknown as typeof fetch;
    const [enriched] = await enrichScenesWithImages([sceneWithText()], "Kopi rumahan", {
      fetchImpl,
      imagesDir: tempDir,
    });
    expect(enriched.image?.fileName).toMatch(/\.jpg$/);
    expect(enriched.image?.query).toContain("Kopi rumahan");
  });
});

describe("image API routes", () => {
  it("serves stored image bytes and rejects unsafe names", async () => {
    process.env.GERAKKATA_IMAGES_DIR = tempDir;
    const fileName = `${"a".repeat(24)}.jpg`;
    fs.writeFileSync(path.join(tempDir, fileName), JPEG_BYTES);

    const ok = await getImage(new Request(`http://localhost/api/images/${fileName}`), {
      params: Promise.resolve({ name: fileName }),
    });
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("image/jpeg");
    expect(ok.headers.get("cache-control")).toContain("immutable");
    expect(Buffer.from(await ok.arrayBuffer()).length).toBe(JPEG_BYTES.length);

    const traversal = await getImage(new Request("http://localhost/api/images/evil"), {
      params: Promise.resolve({ name: "../evil.jpg" }),
    });
    expect(traversal.status).toBe(404);

    const missing = await getImage(new Request("http://localhost/api/images/missing"), {
      params: Promise.resolve({ name: `${"b".repeat(24)}.png` }),
    });
    expect(missing.status).toBe(404);
  });

  it("searches and stores a topic image for a valid JSON query", async () => {
    process.env.GERAKKATA_IMAGES_DIR = tempDir;
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.startsWith("https://api.openverse.org/")) {
        return jsonResponse({ results: [openverseCandidate()] });
      }
      if (url === "https://live.staticflickr.com/4070/coffee_b.jpg") {
        return imageResponse();
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as unknown as typeof fetch;
    vi.stubGlobal("fetch", fetchImpl);

    const response = await searchImage(
      new Request("http://localhost/api/images/search", {
        method: "POST",
        body: JSON.stringify({ query: "coffee beans" }),
      }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      image: { query: string; fileName: string };
      candidates: Array<{ query: string; fileName: string }>;
    };
    expect(body.image.query).toBe("coffee beans");
    expect(body.image.fileName).toMatch(/^[a-f0-9]{24}\.jpg$/);
    expect(body.candidates).toHaveLength(1);
    expect(body.candidates[0]?.fileName).toBe(body.image.fileName);
    expect(fs.existsSync(path.join(tempDir, body.image.fileName))).toBe(true);

    const invalid = await searchImage(
      new Request("http://localhost/api/images/search", {
        method: "POST",
        body: JSON.stringify({ query: "x" }),
      }),
    );
    expect(invalid.status).toBe(400);
  });
});

describe("image file storage helpers", () => {
  it("rejects unsafe file names and paths", () => {
    expect(isValidImageFileName("../evil.jpg")).toBe(false);
    expect(isValidImageFileName("abc.jpg")).toBe(false);
    expect(resolveStoredImagePath("../evil.jpg", tempDir)).toBeNull();
    expect(resolveStoredImagePath("A".repeat(24) + ".jpg", tempDir)).toBeNull();
    expect(imageFileNameFrom({ fileName: "a".repeat(24) + ".png" })).toBe("a".repeat(24) + ".png");
    expect(imageFileNameFrom("not-object")).toBeNull();
  });

  it("copies a stored image into a render working directory", async () => {
    process.env.GERAKKATA_IMAGES_DIR = tempDir;
    expect(getImagesDir()).toBe(tempDir);
    const fileName = `${"b".repeat(24)}.png`;
    fs.writeFileSync(path.join(tempDir, fileName), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const renderDir = path.join(tempDir, "scene-0");
    const src = await copySceneImageToWorkingDir({ fileName }, renderDir, tempDir);
    expect(src).toBe(`./${fileName}`);
    expect(fs.existsSync(path.join(renderDir, fileName))).toBe(true);
    expect(await copySceneImageToWorkingDir({ fileName: `${"c".repeat(24)}.jpg` }, renderDir, tempDir)).toBeUndefined();
  });
});

describe("image file cleanup with Prisma", () => {
  let testDb: TestDb;
  let db: PrismaClient;

  beforeEach(() => {
    testDb = createTestDb("gerakkata-images-db-");
    db = testDb.db;
  });

  afterEach(async () => {
    await testDb.cleanup();
  });

  it("removes only image files no longer referenced by any scene", async () => {
    const fileA = `${"d".repeat(24)}.jpg`;
    const fileB = `${"e".repeat(24)}.jpg`;
    fs.writeFileSync(path.join(tempDir, fileA), JPEG_BYTES);
    fs.writeFileSync(path.join(tempDir, fileB), JPEG_BYTES);
    const storyboard: Storyboard = {
      version: "1",
      title: "Kopi",
      language: "id",
      aspectRatio: "9:16",
      style: "clean",
      scenes: [
        { ...sceneWithText(), image: { query: "coffee", fileName: fileA } },
        {
          id: "scene-2",
          templateId: "outro",
          narration: "Coba seduh kopi rumahan hari ini lalu bagikan hasilnya.",
          onScreenText: { headline: "Mulai sekarang", cta: "Seduh kopi" },
          visualParams: { theme: "clean" },
          sfxCue: "none",
          image: { query: "coffee beans", fileName: fileB },
        },
      ] as Storyboard["scenes"],
    };
    await createProjectFromStoryboard(
      {
        inputText: "Cara membuat kopi rumahan",
        durationSec: 60,
        aspectRatio: "9:16",
        style: "clean",
        language: "id",
        voice: "id-ID-GadisNeural",
      },
      storyboard,
      undefined,
      db,
    );

    const removed = await removeUnreferencedImageFiles([fileA], db, tempDir);
    expect(removed).toEqual([]);
    expect(fs.existsSync(path.join(tempDir, fileA))).toBe(true);

    const sceneA = await db.scene.findFirstOrThrow({ where: { order: 0 } });
    await db.scene.update({ where: { id: sceneA.id }, data: { image: { query: "coffee" } } });
    const removedNow = await removeUnreferencedImageFiles([fileA], db, tempDir);
    expect(removedNow).toEqual([fileA]);
    expect(fs.existsSync(path.join(tempDir, fileA))).toBe(false);
    expect(fs.existsSync(path.join(tempDir, fileB))).toBe(true);
  });
});
