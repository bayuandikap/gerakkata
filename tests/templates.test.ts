import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { withFontConfig, writeUserFontConfig } from "../src/lib/media/fonts";
import { defaultRenderQuality, getResolution, normalizeRenderQuality } from "../src/lib/media/resolution";
import { StoryboardSchema, type Scene, type Storyboard } from "../src/lib/storyboard/schema";
import {
  escapeHtml,
  fillTemplatePlaceholders,
  renderSceneHtml,
  resolveChromeLibPath,
  withChromeLibraryPath,
} from "../src/lib/templates/render-html";
import { renderStoryboardSceneHtml, sceneTemplateVariables } from "../src/lib/templates/scene-html";
import { THEMES, type ThemeId } from "../src/lib/templates/themes";
import { TEMPLATE_IDS } from "../src/lib/storyboard/schema";

function exampleStoryboard(): Storyboard {
  return StoryboardSchema.parse({
    version: "1",
    title: "Uji template",
    language: "id",
    aspectRatio: "9:16",
    style: "clean",
    scenes: [
      {
        id: "scene-1",
        templateId: "title-hook",
        narration: "Satu ide sederhana bisa jadi cerita yang bergerak hari ini.",
        onScreenText: { headline: "Ide jadi gerak", subheadline: "Gratis & lokal" },
        visualParams: { theme: "clean", layout: "center" },
        sfxCue: "pop",
      },
      {
        id: "scene-2",
        templateId: "bullet-list",
        narration: "Ada tiga poin penting yang perlu kamu ingat sebelum mulai.",
        onScreenText: { headline: "Tiga poin", items: ["Mulai kecil", "Konsisten", "Evaluasi"] },
        visualParams: { theme: "bold" },
        sfxCue: "ding",
      },
      {
        id: "scene-3",
        templateId: "big-number",
        narration: "Dua puluh enam derajat adalah suhu AC yang lebih hemat.",
        onScreenText: { headline: "Suhu ideal", number: "26°C", caption: "Lebih hemat" },
        visualParams: { theme: "calm" },
        sfxCue: "impact",
      },
      {
        id: "scene-4",
        templateId: "comparison",
        narration: "Bandingkan kondisi sebelum dan sesudah kebiasaan baru ini.",
        onScreenText: {
          headline: "Sebelum vs Sesudah",
          leftLabel: "Sebelum",
          rightLabel: "Sesudah",
          leftPoints: ["Boros", "Lampu menyala"],
          rightPoints: ["Hemat", "Lampu mati"],
        },
        visualParams: { theme: "clean" },
        sfxCue: "transition",
      },
      {
        id: "scene-5",
        templateId: "timeline",
        narration: "Ikuti urutan tiga langkah berikut secara berurutan.",
        onScreenText: { headline: "Langkah", steps: ["Siapkan", "Jalankan", "Catat"] },
        visualParams: { theme: "bold" },
        sfxCue: "whoosh",
      },
      {
        id: "scene-6",
        templateId: "quote",
        narration: "Konsistensi kecil setiap hari jauh lebih kuat dari motivasi sesaat.",
        onScreenText: { quote: "Kecil tapi konsisten.", author: "GerakKata" },
        visualParams: { theme: "calm" },
        sfxCue: "none",
      },
      {
        id: "scene-7",
        templateId: "outro",
        narration: "Coba satu langkah hari ini dan bagikan hasilnya ke temanmu.",
        onScreenText: { headline: "Mulai hari ini", cta: "Coba sekarang" },
        visualParams: { theme: "clean" },
        sfxCue: "ding",
      },
    ],
  });
}

describe("approved templates", () => {
  const scenes = exampleStoryboard().scenes;

  it("covers all 7 template ids", () => {
    expect(scenes.map((s) => s.templateId)).toEqual([...TEMPLATE_IDS]);
  });

  it("renders all 7 templates at test and full 9:16 resolution without leftover placeholders", () => {
    for (const scene of scenes as Scene[]) {
      for (const { width, height } of [getResolution("9:16", "test"), getResolution("9:16", "full")]) {
        const html = renderStoryboardSceneHtml(scene, { width, height, durationSec: 8.5 });
        expect(html).not.toMatch(/\{\{[A-Z0-9_]+\}\}/);
        expect(html).toContain(`data-width="${width}"`);
        expect(html).toContain(`data-height="${height}"`);
        expect(html).toContain('src="./gsap.min.js"');
        expect(html).toContain("window.__timelines.main = timeline");
        expect(html).toContain("bottom: 190px"); // TikTok/Reels safe area
        expect(html).toContain('<div id="design" class="portrait">');
        expect(html).toContain("width: 540px;");
        expect(html).toContain("height: 960px;");
      }
    }
  });

  it("renders all 7 templates with a dedicated 960x540 landscape layout for 16:9", () => {
    for (const scene of scenes as Scene[]) {
      for (const { width, height, scale } of [
        { ...getResolution("16:9", "test"), scale: 1 },
        { ...getResolution("16:9", "full"), scale: 2 },
      ]) {
        const html = renderStoryboardSceneHtml(scene, { width, height, durationSec: 8.5 });
        expect(html).not.toMatch(/\{\{[A-Z0-9_]+\}\}/);
        expect(html).toContain(`data-width="${width}"`);
        expect(html).toContain(`data-height="${height}"`);
        expect(html).toContain('<div id="design" class="landscape">');
        expect(html).toContain(`--scale: ${scale};`);
        expect(html).toContain("width: 960px;");
        expect(html).toContain("height: 540px;");
        expect(html).toContain("#design.landscape .safe");
        expect(html).not.toContain("width: 540px;\n        height: 960px;");
      }
    }
  });

  it("fills every template placeholder with correct geometry and theme values for 9:16 and 16:9", () => {
    const themeIds = Object.keys(THEMES) as ThemeId[];
    const orientations: Array<["9:16" | "16:9", "test" | "full"]> = [
      ["9:16", "test"],
      ["9:16", "full"],
      ["16:9", "test"],
      ["16:9", "full"],
    ];
    for (const scene of scenes as Scene[]) {
      for (const themeId of themeIds) {
        for (const [aspectRatio, quality] of orientations) {
          const { width, height } = getResolution(aspectRatio, quality);
          const landscape = aspectRatio === "16:9";
          const designW = landscape ? 960 : 540;
          const designH = landscape ? 540 : 960;
          const scale = Math.min(width / designW, height / designH);
          const offsetX = Math.round((width - designW * scale) / 2);
          const offsetY = Math.round((height - designH * scale) / 2);
          const theme = THEMES[themeId];
          const label = `${scene.templateId} ${aspectRatio} ${quality} ${themeId}`;
          const html = renderSceneHtml({
            templateId: scene.templateId,
            themeId,
            width,
            height,
            durationSec: 8.5,
            variables: sceneTemplateVariables(scene),
          });
          expect(html, label).not.toMatch(/\{\{[A-Z0-9_]+\}\}/);
          expect(html, label).toContain(`content="width=${width}, height=${height}"`);
          expect(html, label).toContain(`data-width="${width}"`);
          expect(html, label).toContain(`data-height="${height}"`);
          expect(html, label).toContain(`--scale: ${scale};`);
          expect(html, label).toContain(`left: ${offsetX}px;`);
          expect(html, label).toContain(`top: ${offsetY}px;`);
          expect(html, label).toContain(`width: ${designW}px;\n        height: ${designH}px;`);
          expect(html, label).toContain(
            `<div id="design" class="${landscape ? "landscape" : "portrait"}">`,
          );
          expect(html, label).toContain(`--bg: ${theme.bg};`);
          expect(html, label).toContain(`--accent: ${theme.accent};`);
          expect(html, label).toContain(`--text: ${theme.text};`);
          expect(html, label).toContain(`<title>GerakKata — ${scene.templateId}</title>`);
          expect(html, label).toContain('src="./gsap.min.js"');
        }
      }
    }
  });

  it("substitutes placeholders in one pass and reports missing keys", () => {
    expect(fillTemplatePlaceholders("demo", "{{A}} {{B}}", { A: "satu", B: "<dua>" })).toBe(
      "satu <dua>",
    );
    expect(() => fillTemplatePlaceholders("demo", "{{A}} {{MISSING}} {{OTHER}}", { A: "x" })).toThrow(
      "Template demo has unfilled placeholders: MISSING, OTHER",
    );
    // Values containing placeholder syntax must not be expanded recursively.
    expect(fillTemplatePlaceholders("demo", "{{A}}", { A: "{{B}}", B: "boom" })).toBe("{{B}}");
  });

  it("applies each of the 3 themes to background, accent and text", () => {
    const scene = scenes[0] as Scene;
    for (const themeId of Object.keys(THEMES) as ThemeId[]) {
      const theme = THEMES[themeId];
      const html = renderSceneHtml({
        templateId: scene.templateId,
        themeId,
        headline: "Judul",
        width: 540,
        height: 960,
        durationSec: 5,
      });
      expect(html).toContain(`--bg: ${theme.bg}`);
      expect(html).toContain(`--accent: ${theme.accent}`);
      expect(html).toContain(`--text: ${theme.text}`);
    }
  });

  it("uses the marker classes each template styles (bullet-list, timeline, comparison)", () => {
    const bulletHtml = renderStoryboardSceneHtml(scenes[1], { width: 540, height: 960, durationSec: 8 });
    expect(bulletHtml).toContain('<span class="bullet">1</span>');
    expect(bulletHtml).not.toContain('class="step-num"');

    const comparisonHtml = renderStoryboardSceneHtml(scenes[3], { width: 540, height: 960, durationSec: 8 });
    expect(comparisonHtml).not.toContain('class="bullet"');

    const timelineHtml = renderStoryboardSceneHtml(scenes[4], { width: 540, height: 960, durationSec: 8 });
    expect(timelineHtml).toContain('<span class="step-num">1</span>');
  });

  it("renders topic images with escaped attribution in all 7 approved templates", () => {
    for (const scene of scenes as Scene[]) {
      const withImage: Scene = {
        ...scene,
        image: {
          query: "coffee <cup>",
          alt: 'Cup & "beans"',
          fileName: `${"a".repeat(24)}.jpg`,
          source: "openverse",
          sourceUrl: "https://www.flickr.com/photos/example/123",
          author: "<b>Alice & Bob</b>",
          license: "CC BY-SA 4.0",
        },
      };
      const html = renderStoryboardSceneHtml(withImage, {
        width: 540,
        height: 960,
        durationSec: 8,
        imageSrc: `./${withImage.image!.fileName}`,
      });
      expect(html, scene.templateId).toContain('class="scene-image"');
      expect(html, scene.templateId).toContain(`src="./${withImage.image!.fileName}"`);
      expect(html, scene.templateId).toContain("&lt;b&gt;Alice &amp; Bob&lt;/b&gt; · CC BY-SA 4.0");
      expect(html, scene.templateId).toContain("Cup &amp; &quot;beans&quot;");
      expect(html, scene.templateId).not.toContain("<b>Alice");
      expect(html, scene.templateId).toContain('class="safe has-image"');

      const landscape = renderStoryboardSceneHtml(withImage, {
        width: 960,
        height: 540,
        durationSec: 8,
      });
      expect(landscape, `${scene.templateId} landscape`).toContain("#design.landscape .safe.has-image");
      expect(landscape, `${scene.templateId} landscape`).toContain('class="scene-image"');
    }
    const noImage = renderStoryboardSceneHtml(scenes[0] as Scene, {
      width: 540,
      height: 960,
      durationSec: 8,
    });
    expect(noImage).not.toContain('id="scene-image"');
    expect(noImage).not.toContain('class="safe has-image"');
  });

  it("escapes list items and template-specific fields from LLM scenes", () => {
    const base = scenes[1] as Extract<Scene, { templateId: "bullet-list" }>;
    const scene: Scene = {
      ...base,
      onScreenText: { headline: "<b>Judul</b>", items: ["<img src=x onerror=alert(1)>", "A & B"] },
    };
    const vars = sceneTemplateVariables(scene);
    expect(vars.ITEMS_HTML).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(vars.ITEMS_HTML).toContain("A &amp; B");
    expect(vars.ITEMS_HTML).not.toContain("<img");
  });

  it("rejects unknown templates and unfilled placeholders instead of shipping broken HTML", () => {
    expect(() =>
      renderSceneHtml({
        templateId: "not-a-template" as never,
        themeId: "clean",
        width: 540,
        height: 960,
        durationSec: 5,
      }),
    ).toThrow("Unknown template");
    expect(() =>
      renderSceneHtml({ templateId: "big-number", themeId: "clean", width: 540, height: 960, durationSec: 5 }),
    ).toThrow("unfilled placeholders");
  });

  it("escapes HTML in on-screen text so LLM output cannot inject markup", () => {
    const html = renderSceneHtml({
      templateId: "quote",
      themeId: "clean",
      width: 540,
      height: 960,
      durationSec: 5,
      variables: { QUOTE: escapeHtml("<script>alert(1)</script>"), AUTHOR: escapeHtml("A & B") },
    });
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("A &amp; B");
  });
});

describe("Font config path", () => {
  it("sets FONTCONFIG_FILE when a user-space font config is needed", () => {
    const env = withFontConfig({ NODE_ENV: "test" }, "/home/u/.cache/gerakkata/fonts.conf");
    expect(env.FONTCONFIG_FILE).toBe("/home/u/.cache/gerakkata/fonts.conf");
    expect(
      withFontConfig({ NODE_ENV: "test", FONTCONFIG_FILE: "/home/u/.cache/gerakkata/fonts.conf" }, "/home/u/.cache/gerakkata/fonts.conf")
        .FONTCONFIG_FILE,
    ).toBe("/home/u/.cache/gerakkata/fonts.conf");
    expect(withFontConfig({ NODE_ENV: "test" }, undefined).FONTCONFIG_FILE).toBeUndefined();
  });

  it("writes a config that points fontconfig at HOME/.fonts", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "gerakkata-fonts-&-"));
    try {
      expect(writeUserFontConfig(home)).toBeUndefined();
      const fontsDir = path.join(home, ".fonts");
      fs.mkdirSync(fontsDir, { recursive: true });
      const conf = writeUserFontConfig(home);
      expect(conf).toBe(path.join(home, ".cache", "gerakkata", "fonts.conf"));
      const xml = fs.readFileSync(conf!, "utf8");
      expect(xml).toContain(`<dir>${fontsDir.replaceAll("&", "&amp;")}</dir>`);
      expect(xml).toContain(
        `<cachedir>${path.join(home, ".cache", "fontconfig").replaceAll("&", "&amp;")}</cachedir>`,
      );
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }
  });
});

describe("Chrome library path", () => {
  it("prepends the library path to LD_LIBRARY_PATH without dropping existing entries", () => {
    const env = withChromeLibraryPath(
      { NODE_ENV: "test", LD_LIBRARY_PATH: "/usr/lib/custom" },
      "/tmp/chrome-libs",
    );
    expect(env.LD_LIBRARY_PATH).toBe("/tmp/chrome-libs:/usr/lib/custom");
    expect(withChromeLibraryPath({ NODE_ENV: "test" }, "/tmp/chrome-libs").LD_LIBRARY_PATH).toBe(
      "/tmp/chrome-libs",
    );
    expect(
      withChromeLibraryPath({ NODE_ENV: "test", LD_LIBRARY_PATH: "/tmp/chrome-libs" }, "/tmp/chrome-libs")
        .LD_LIBRARY_PATH,
    ).toBe("/tmp/chrome-libs");
    expect(
      withChromeLibraryPath({ NODE_ENV: "test", LD_LIBRARY_PATH: "/usr/lib/custom" }, "").LD_LIBRARY_PATH,
    ).toBe("/usr/lib/custom");
  });

  it("uses GERAKKATA_CHROME_LIBS when the directory exists", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gerakkata-chrome-libs-"));
    const previous = process.env.GERAKKATA_CHROME_LIBS;
    try {
      process.env.GERAKKATA_CHROME_LIBS = dir;
      expect(resolveChromeLibPath()).toBe(dir);
      process.env.GERAKKATA_CHROME_LIBS = path.join(dir, "missing");
      expect(resolveChromeLibPath()).not.toBe(path.join(dir, "missing"));
    } finally {
      if (previous === undefined) delete process.env.GERAKKATA_CHROME_LIBS;
      else process.env.GERAKKATA_CHROME_LIBS = previous;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("local media assets", () => {
  it("ships all 5 original SFX files and the ambient music bed", () => {
    const root = process.cwd();
    const files = [
      "assets/music/gerakkata-ambient.mp3",
      ...["pop", "whoosh", "ding", "impact", "transition"].map((cue) => `assets/sfx/${cue}.mp3`),
    ];
    for (const file of files) {
      expect(fs.statSync(path.join(root, file)).size).toBeGreaterThan(1000);
    }
  });

  it("maps test vs full resolution presets", () => {
    expect(getResolution("9:16", "test")).toEqual({ width: 540, height: 960 });
    expect(getResolution("9:16", "full")).toEqual({ width: 1080, height: 1920 });
    expect(getResolution("16:9", "test")).toEqual({ width: 960, height: 540 });
    expect(getResolution("16:9", "full")).toEqual({ width: 1920, height: 1080 });
  });

  it("normalizes unknown render qualities safely", () => {
    expect(normalizeRenderQuality("full")).toBe("full");
    expect(normalizeRenderQuality("test")).toBe("test");
    expect(normalizeRenderQuality("4k", "test")).toBe("test");
    expect(normalizeRenderQuality(undefined, "full")).toBe("full");
    expect(defaultRenderQuality("full")).toBe("full");
    expect(defaultRenderQuality("bogus")).toBe("test");
  });
});
