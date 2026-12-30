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

  it("injects an escaped scene image into the preview", () => {
    const html = buildScenePreviewHtml({
      templateId: "title-hook",
      aspectRatio: "9:16",
      onScreenText: { headline: "Dengan gambar" },
      visualParams: { theme: "clean", layout: "center" },
      imageSrc: "http://localhost/api/images/upload.png?x=\"onerror",
    });
    expect(html).toContain('class="gerakkata-scene-image"');
    expect(html).toContain('src="http://localhost/api/images/upload.png?x=&quot;onerror"');
  });

  it("rejects invalid scene text with a Zod error", () => {
    expect(() =>
      buildScenePreviewHtml({
        templateId: "bullet-list",
        aspectRatio: "9:16",
        onScreenText: { headline: "Poin", items: ["Hanya satu"] },
        visualParams: { theme: "clean" },
      }),
    ).toThrow();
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
    expect(bad.status).toBe(400);
    const payload = (await bad.json()) as { error: string; issues?: string[] };
    expect(payload.error).toBeTruthy();
    expect(payload.issues?.length).toBeGreaterThan(0);
  });

  it("serves the pinned local GSAP bundle", async () => {
    const response = await gsapGet();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/javascript");
    expect((await response.text()).length).toBeGreaterThan(50_000);
  });
});
