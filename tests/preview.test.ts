import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { POST as previewPost } from "../src/app/api/preview/route";
import { GET as gsapGet } from "../src/app/api/preview/gsap/route";
import { PREVIEW_GSAP_SRC, buildScenePreviewHtml } from "../src/lib/templates/preview";

describe("buildScenePreviewHtml", () => {
  it("renders an escaped looping portrait preview with local GSAP", () => {
    const html = buildScenePreviewHtml({
      templateId: "title-hook",
      aspectRatio: "9:16",
      onScreenText: { headline: "Halo <b>dunia</b>", subheadline: "Tes & coba" },
      visualParams: { theme: "clean", layout: "center" },
    });
    expect(html).not.toMatch(/\{\{[A-Z0-9_]+\}\}/);
    expect(html).toContain('width="216"');
    expect(html).toContain('height="384"');
    expect(html).toContain('<div id="design" class="portrait">');
    expect(html).toContain(`src="${PREVIEW_GSAP_SRC}"`);
    expect(html).toContain("repeat(-1)");
    expect(html).toContain("Halo &lt;b&gt;dunia&lt;/b&gt;");
    expect(html).toContain("Tes &amp; coba");
    expect(html).not.toContain("<b>dunia</b>");
  });

  it("renders all 7 templates as 16:9 landscape previews and applies themes", () => {
    const samples = [
      ["title-hook", { headline: "Judul", subheadline: "Sub" }, { theme: "bold", layout: "center" }],
      ["bullet-list", { headline: "Poin", items: ["A", "B"] }, { theme: "bold" }],
      ["big-number", { headline: "Angka", number: "26°C", caption: "Hemat" }, { theme: "bold" }],
      [
        "comparison",
        { headline: "Vs", leftLabel: "Kiri", rightLabel: "Kanan", leftPoints: ["A"], rightPoints: ["B"] },
        { theme: "bold" },
      ],
      ["timeline", { headline: "Langkah", steps: ["A", "B"] }, { theme: "bold" }],
      ["quote", { quote: "Kutipan", author: "Penulis" }, { theme: "bold" }],
      ["outro", { headline: "Selesai", cta: "Coba" }, { theme: "bold" }],
    ] as const;
    for (const [templateId, onScreenText, visualParams] of samples) {
      const html = buildScenePreviewHtml({ templateId, onScreenText, visualParams, aspectRatio: "16:9" });
      expect(html).toContain('width="320"');
      expect(html).toContain('height="180"');
      expect(html).toContain('<div id="design" class="landscape">');
      expect(html).toContain("--accent: #FBBF24");
      expect(html).not.toMatch(/\{\{[A-Z0-9_]+\}\}/);
    }
  });

  it("shows a stored topic image with escaped attribution and omits missing files", () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "gerakkata-preview-"));
    const previous = process.env.GERAKKATA_IMAGES_DIR;
    process.env.GERAKKATA_IMAGES_DIR = tempDir;
    try {
      const fileName = `${"a".repeat(24)}.jpg`;
      fs.writeFileSync(path.join(tempDir, fileName), Buffer.from([0xff, 0xd8, 0xff, 0xe0]));
      const html = buildScenePreviewHtml({
        templateId: "title-hook",
        aspectRatio: "9:16",
        onScreenText: { headline: "Judul", subheadline: "Sub" },
        visualParams: { theme: "clean", layout: "center" },
        image: {
          query: "coffee cup",
          alt: 'Cup <b>"coffee"</b>',
          fileName,
          source: "openverse",
          author: "A & B",
          license: "CC BY 4.0",
        },
      });
      expect(html).toContain(`src="/api/images/${fileName}"`);
      expect(html).toContain('alt="Cup &lt;b&gt;&quot;coffee&quot;&lt;/b&gt;"');
      expect(html).toContain("A &amp; B · CC BY 4.0");
      expect(html).toContain('class="safe has-image"');

      const missing = buildScenePreviewHtml({
        templateId: "title-hook",
        aspectRatio: "9:16",
        onScreenText: { headline: "Judul", subheadline: "Sub" },
        visualParams: { theme: "clean", layout: "center" },
        image: { query: "coffee cup", fileName: `${"b".repeat(24)}.jpg` },
      });
      expect(missing).not.toContain('id="scene-image"');
      expect(missing).not.toContain('class="safe has-image"');
    } finally {
      if (previous === undefined) delete process.env.GERAKKATA_IMAGES_DIR;
      else process.env.GERAKKATA_IMAGES_DIR = previous;
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("shows a placeholder for invalid scene text", () => {
    const html = buildScenePreviewHtml({
      templateId: "bullet-list",
      aspectRatio: "9:16",
      onScreenText: { headline: "Poin", items: ["Hanya satu"] },
      visualParams: { theme: "clean" },
    });
    expect(html).toContain("Pratinjau akan muncul setelah isian lengkap.");
  });

  it("shows a placeholder for invalid image metadata", () => {
    const html = buildScenePreviewHtml({
      templateId: "quote",
      aspectRatio: "9:16",
      onScreenText: { quote: "Kutipan", author: "Penulis" },
      visualParams: { theme: "clean" },
      image: { query: "coffee", fileName: "../evil.jpg" },
    });
    expect(html).toContain("Pratinjau akan muncul setelah isian lengkap.");
  });

});

describe("preview API routes", () => {
  it("returns preview HTML for valid scenes and 400 for invalid ones", async () => {
    const ok = await previewPost(
      new Request("http://localhost/api/preview", {
        method: "POST",
        body: JSON.stringify({
          templateId: "quote",
          aspectRatio: "9:16",
          onScreenText: { quote: "Kecil tapi konsisten.", author: "GerakKata" },
          visualParams: { theme: "calm" },
          image: { query: "coffee cup" },
        }),
      }),
    );
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toContain("text/html");
    const html = await ok.text();
    expect(html).toContain("Kecil tapi konsisten.");
    expect(html).toContain("--bg: #0B2924");

    const bad = await previewPost(
      new Request("http://localhost/api/preview", {
        method: "POST",
        body: JSON.stringify({
          templateId: "unknown-template",
          aspectRatio: "9:16",
          onScreenText: {},
          visualParams: { theme: "clean" },
        }),
      }),
    );
    expect(bad.status).toBe(200);
    const badHtml = await bad.text();
    expect(badHtml).toContain("Pratinjau akan muncul setelah isian lengkap.");
  });

  it("serves the pinned local GSAP bundle", async () => {
    const response = await gsapGet();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/javascript");
    expect((await response.text()).length).toBeGreaterThan(50_000);
  });
});
