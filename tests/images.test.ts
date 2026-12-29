import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchRelatedImage } from "../src/lib/media/images";

let destPath: string;
let originalGeminiKey: string | undefined;

beforeEach(() => {
  destPath = path.join(os.tmpdir(), `gerakkata-img-${Date.now()}-${Math.random()}.jpg`);
  originalGeminiKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
});

afterEach(() => {
  vi.unstubAllGlobals();
  if (originalGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
  else process.env.GEMINI_API_KEY = originalGeminiKey;
  fs.rmSync(destPath, { force: true });
});

const OPENVERSE_OK = {
  results: [
    {
      title: "a cat sitting on a mat",
      url: "https://example.com/cat.jpg",
      width: 800,
      height: 600,
      mime_type: "image/jpeg",
    },
  ],
};

const WIKIMEDIA_OK = {
  query: {
    pages: {
      "1": {
        title: "File:Cat.jpg",
        imageinfo: [
          {
            url: "https://upload.wikimedia.org/wikipedia/commons/Cat.jpg",
            mime: "image/jpeg",
            width: 800,
            height: 600,
          },
        ],
      },
    },
  },
};

describe("fetchRelatedImage", () => {
  it("saves an image on Openverse success", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("api.openverse.org")) {
        return new Response(JSON.stringify(OPENVERSE_OK), { status: 200 });
      }
      return new Response(new Uint8Array(2048), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await fetchRelatedImage("cat", destPath);

    expect(result).toBe(true);
    expect(fs.existsSync(destPath)).toBe(true);
    expect(fs.statSync(destPath).size).toBeGreaterThanOrEqual(1024);
  });

  it("returns false when both sources have no results", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("api.openverse.org")) {
        return new Response(JSON.stringify({ results: [] }), { status: 200 });
      }
      if (url.includes("commons.wikimedia.org")) {
        return new Response(JSON.stringify({ query: { pages: {} } }), { status: 200 });
      }
      return new Response(new Uint8Array(2048), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await fetchRelatedImage("cat", destPath);

    expect(result).toBe(false);
    expect(fs.existsSync(destPath)).toBe(false);
  });

  it("falls back to Wikimedia when Openverse has no usable candidates", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("api.openverse.org")) {
        return new Response(JSON.stringify({ results: [] }), { status: 200 });
      }
      if (url.includes("commons.wikimedia.org")) {
        return new Response(JSON.stringify(WIKIMEDIA_OK), { status: 200 });
      }
      return new Response(new Uint8Array(2048), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await fetchRelatedImage("cat", destPath);

    expect(result).toBe(true);
    expect(fs.existsSync(destPath)).toBe(true);
  });
});
