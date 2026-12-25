import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { removeRenderFiles } from "../src/lib/render/files";

let rendersDir: string;

beforeEach(() => {
  rendersDir = fs.mkdtempSync(path.join(os.tmpdir(), "gerakkata-renders-"));
});

afterEach(() => {
  fs.rmSync(rendersDir, { recursive: true, force: true });
});

describe("removeRenderFiles", () => {
  it("deletes only MP4 files inside the renders directory", () => {
    fs.writeFileSync(path.join(rendersDir, "a.mp4"), "video");
    fs.writeFileSync(path.join(rendersDir, "b.mp4"), "video");
    const outside = path.join(path.dirname(rendersDir), `outside-${Date.now()}.mp4`);
    fs.writeFileSync(outside, "keep me");
    try {
      const removed = removeRenderFiles(["a.mp4", null, undefined, "../outside.mp4", "missing.mp4"], rendersDir);
      expect(removed).toEqual(["a.mp4"]);
      expect(fs.existsSync(path.join(rendersDir, "a.mp4"))).toBe(false);
      expect(fs.existsSync(path.join(rendersDir, "b.mp4"))).toBe(true);
      expect(fs.existsSync(outside)).toBe(true);
    } finally {
      fs.rmSync(outside, { force: true });
    }
  });
});
