import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { generateWordHighlightAss } from "../src/lib/media/subtitles";
import type { AbsoluteWordTiming } from "../src/lib/media/timing";
import { resolveMusicFileForStyle, resolveSfxFileForStyle } from "../src/lib/styles/assets";
import {
  DEFAULT_STYLE_ID,
  LEGACY_STYLE_IDS,
  clearStyleCache,
  getStyle,
  listStyleCards,
  listStyles,
  resolveStyleId,
} from "../src/lib/styles/registry";
import { buildStyleCss } from "../src/lib/styles/render";
import { SceneSchema, StoryboardSchema, TEMPLATE_IDS, type Scene } from "../src/lib/storyboard/schema";
import { parseStoryboardTransfer } from "../src/lib/storyboard/transfer";
import { renderSceneHtml } from "../src/lib/templates/render-html";
import { sceneTemplateVariables } from "../src/lib/templates/scene-html";

const NEW_STYLE_IDS = ["whiteboard", "chalkboard", "swiss", "risograph", "neon", "data"];

const SAMPLE_TEXT: Record<string, Record<string, unknown>> = {
  "title-hook": { headline: "Ide jadi gerak", subheadline: "Gratis dan lokal" },
  "bullet-list": { headline: "Tiga poin", items: ["Mulai kecil", "Konsisten", "Evaluasi"] },
  "big-number": { headline: "Suhu ideal", number: "26°C", caption: "Lebih hemat" },
  comparison: {
    headline: "Sebelum vs sesudah",
    leftLabel: "Sebelum",
    rightLabel: "Sesudah",
    leftPoints: ["Boros", "Lampu menyala"],
    rightPoints: ["Hemat", "Lampu mati"],
  },
  timeline: { headline: "Langkah", steps: ["Siapkan", "Jalankan", "Catat"] },
  quote: { quote: "Kecil tapi konsisten.", author: "GerakKata" },
  outro: { headline: "Mulai hari ini", cta: "Coba sekarang" },
};

function scenesForStyle(styleId: string): Scene[] {
  return TEMPLATE_IDS.map((templateId, index) =>
    SceneSchema.parse({
      id: `scene-${index + 1}`,
      templateId,
      narration: "Satu ide sederhana bisa jadi cerita bergerak hari ini.",
      onScreenText: SAMPLE_TEXT[templateId],
      visualParams: templateId === "title-hook" ? { theme: styleId, layout: "center" } : { theme: styleId },
      sfxCue: "none",
    }),
  );
}

function legacyTransfer(styleValue?: unknown): Record<string, unknown> {
  const transfer: Record<string, unknown> = {
    format: "gerakkata.storyboard",
    version: 1,
    title: "Proyek lama",
    inputText: "Ide lama yang tetap jalan",
    language: "id",
    durationSec: 60,
    aspectRatio: "9:16",
    voice: "id-ID-GadisNeural",
    scenes: [
      {
        id: "scene-1",
        templateId: "title-hook",
        narration: "Proyek lama tetap bisa dibuka dan dirender tanpa masalah.",
        onScreenText: { headline: "Proyek lama" },
        visualParams: { layout: "center" },
        sfxCue: "none",
      },
      {
        id: "scene-2",
        templateId: "outro",
        narration: "Coba lagi proyek lama dengan gaya baru yang tersedia.",
        onScreenText: { headline: "Selesai", cta: "Coba lagi" },
        visualParams: {},
        sfxCue: "none",
      },
    ],
  };
  if (styleValue !== undefined) transfer.style = styleValue;
  return transfer;
}

afterEach(() => {
  delete process.env.GERAKKATA_STYLES_DIR;
  clearStyleCache();
});

describe("data-only style registry", () => {
  it("loads legacy and new styles from data files and falls back to clean for unknown/missing ids", () => {
    const styles = listStyles();
    expect(styles.length).toBeGreaterThanOrEqual(9);
    for (const id of LEGACY_STYLE_IDS) expect(styles.some((style) => style.id === id)).toBe(true);
    for (const id of NEW_STYLE_IDS) expect(styles.some((style) => style.id === id)).toBe(true);
    expect(DEFAULT_STYLE_ID).toBe("clean");
    expect(resolveStyleId("clean")).toBe("clean");
    expect(resolveStyleId("bold")).toBe("bold");
    expect(resolveStyleId("calm")).toBe("calm");
    expect(resolveStyleId("tidak-ada")).toBe("clean");
    expect(resolveStyleId("")).toBe("clean");
    expect(resolveStyleId(undefined)).toBe("clean");
    expect(resolveStyleId(null)).toBe("clean");
    expect(getStyle("tidak-ada").id).toBe("clean");
    expect(getStyle(undefined).id).toBe("clean");
  });

  it("exposes searchable style cards with static preview images for every style", () => {
    const cards = listStyleCards();
    const root = process.cwd();
    for (const style of listStyles()) {
      const card = cards.find((item) => item.id === style.id);
      expect(card).toBeDefined();
      expect(card?.label).toBe(style.label);
      expect(card?.category).toBe(style.category);
      expect(card?.tags.length).toBeGreaterThan(0);
      expect(card?.previewUrl).toBe(`/styles/${style.id}.png`);
      const previewFile = path.join(root, "public", "styles", `${style.id}.png`);
      expect(fs.existsSync(previewFile)).toBe(true);
      expect(fs.statSync(previewFile).size).toBeGreaterThan(3000);
    }
    const categories = new Set(cards.map((card) => card.category));
    expect(categories.size).toBeGreaterThanOrEqual(4);
  });

  it("keeps the 6+ new styles clearly different in colors, typography, background, motion, transition, subtitle, music and SFX", () => {
    const styles = NEW_STYLE_IDS.map((id) => getStyle(id));
    expect(styles.length).toBeGreaterThanOrEqual(6);
    const signatures = styles.map((style) =>
      JSON.stringify({
        bg: style.colors.bg,
        accent: style.colors.accent,
        fonts: style.fonts,
        background: style.background.kind,
        motion: [style.motion.entrance, style.motion.ease, style.motion.tempo],
        transition: [style.transition.type, style.transition.durationMs],
        subtitle: [style.subtitle.font, style.subtitle.color, style.subtitle.highlight, style.subtitle.box],
        musicMood: style.musicMood,
        sfxSet: style.sfxSet,
      }),
    );
    expect(new Set(signatures).size).toBe(styles.length);
    expect(new Set(styles.map((style) => style.colors.bg)).size).toBe(styles.length);
    expect(new Set(styles.map((style) => style.colors.accent)).size).toBe(styles.length);
    expect(new Set(styles.map((style) => style.background.kind)).size).toBeGreaterThanOrEqual(4);
    expect(new Set(styles.map((style) => style.musicMood)).size).toBe(styles.length);
    expect(new Set(styles.map((style) => style.sfxSet)).size).toBe(styles.length);
    expect(new Set(styles.map((style) => style.motion.entrance)).size).toBeGreaterThanOrEqual(4);
    expect(new Set(styles.map((style) => style.transition.type)).size).toBeGreaterThanOrEqual(4);
  });

  it("adds a new style by dropping one JSON file without pipeline changes", () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "gerakkata-style-data-"));
    try {
      const clean = JSON.parse(
        fs.readFileSync(path.join(process.cwd(), "src/lib/styles/data/clean.json"), "utf8"),
      ) as Record<string, unknown>;
      const custom = {
        ...clean,
        id: "custom-uji",
        label: "Custom Uji",
        category: "Eksperimen",
        description: "Gaya tambahan dari satu file data.",
        tags: ["uji", "data"],
        order: 99,
        colors: {
          ...(clean.colors as Record<string, string>),
          bg: "#221133",
          accent: "#FF8800",
        },
        motion: { tempo: 1.4, ease: "power2.out", entrance: "snap", stagger: 0.6 },
        transition: { type: "wipe", durationMs: 200 },
      };
      fs.writeFileSync(path.join(tempDir, "custom-uji.json"), JSON.stringify(custom));
      process.env.GERAKKATA_STYLES_DIR = tempDir;
      clearStyleCache();

      expect(listStyles().map((style) => style.id)).toEqual(["custom-uji"]);
      const style = getStyle("custom-uji");
      expect(style.label).toBe("Custom Uji");
      const html = renderSceneHtml({
        templateId: "title-hook",
        themeId: "custom-uji",
        width: 540,
        height: 960,
        durationSec: 5,
        variables: sceneTemplateVariables(scenesForStyle("custom-uji")[0]),
      });
      expect(html).toContain("--bg: #221133;");
      expect(html).toContain("--accent: #FF8800;");
      expect(html).toContain('"id":"custom-uji"');
      expect(html).toContain('"entrance":"snap"');
      expect(html).not.toMatch(/\{\{[A-Z0-9_]+\}\}/);
      // With only the custom file loaded, an unknown legacy id falls back to clean, which is absent -> clean error is explicit.
      expect(resolveStyleId("tidak-ada")).toBe("clean");
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("keeps legacy style ids and defaults missing/unknown values when parsing old storyboards and exports", () => {
    for (const id of LEGACY_STYLE_IDS) {
      const board = StoryboardSchema.parse({
        version: "1",
        title: "Gaya lama",
        language: "id",
        aspectRatio: "9:16",
        style: id,
        scenes: scenesForStyle(id),
      });
      expect(board.style).toBe(id);
    }

    const withoutStyle = legacyTransfer();
    const parsedMissing = parseStoryboardTransfer(withoutStyle);
    expect(parsedMissing.style).toBe("clean");
    expect(parsedMissing.tone).toBe("santai");
    expect(parsedMissing.musicVolume).toBe(0.18);
    expect(parsedMissing.sfxVolume).toBe(0.45);
    expect(parsedMissing.speechRate).toBe(0);
    expect(parsedMissing.speechPitch).toBe(0);
    expect(parsedMissing.sentencePauseMs).toBe(250);
    expect(parsedMissing.scenePauseMs).toBe(180);
    for (const scene of parsedMissing.scenes) {
      expect(scene.visualParams.theme).toBe("clean");
    }

    const parsedUnknown = parseStoryboardTransfer(legacyTransfer("gaya-yang-tidak-ada"));
    expect(parsedUnknown.style).toBe("clean");
    for (const scene of parsedUnknown.scenes) expect(scene.visualParams.theme).toBe("clean");

    // Old scene-level theme values are normalized through ThemeSchema too.
    expect(
      SceneSchema.parse({
        id: "scene-1",
        templateId: "quote",
        narration: "Kalimat lama tetap bisa dibuka di editor baru.",
        onScreenText: { quote: "Tetap jalan" },
        visualParams: { theme: "unknown-theme" },
        sfxCue: "none",
      }).visualParams.theme,
    ).toBe("clean");
    expect(
      SceneSchema.parse({
        id: "scene-1",
        templateId: "quote",
        narration: "Kalimat lama tetap bisa dibuka di editor baru.",
        onScreenText: { quote: "Tetap jalan" },
        visualParams: {},
        sfxCue: "none",
      }).visualParams.theme,
    ).toBe("clean");
  });
});

describe("style-driven rendering, subtitles, and assets", () => {
  it("renders all 7 templates with every style in both orientations at test and full resolution", () => {
    const styles = listStyles();
    const sceneCache = new Map<string, Scene[]>();
    for (const style of styles) {
      const scenes = scenesForStyle(style.id);
      sceneCache.set(style.id, scenes);
      const css = buildStyleCss(style);
      expect(css).toContain(`--bg: ${style.colors.bg};`);
      expect(css).toContain(`--accent: ${style.colors.accent};`);
      expect(css).toContain(`--font-heading: "${style.fonts.heading}"`);
      expect(css).toContain("#stage::before");
      for (const scene of scenes) {
        for (const [width, height] of [
          [540, 960],
          [1080, 1920],
          [960, 540],
          [1920, 1080],
        ]) {
          const html = renderSceneHtml({
            templateId: scene.templateId,
            themeId: style.id,
            width,
            height,
            durationSec: 8.5,
            variables: sceneTemplateVariables(scene),
          });
          expect(html, `${style.id} ${scene.templateId} ${width}x${height}`).not.toMatch(/\{\{[A-Z0-9_]+\}\}/);
          expect(html).toContain(`--bg: ${style.colors.bg};`);
          expect(html).toContain(`data-width="${width}"`);
          expect(html).toContain('id="gk-transition"');
          expect(html).toContain("createStyledTimeline");
          expect(html).toContain(`"id":"${style.id}"`);
          expect(html).toContain(`"transition":{"type":"${style.transition.type}"`);
        }
      }
    }
    // Same template + same style id but different styles must produce visibly different HTML/CSS.
    const titleScenes = sceneCache.get("clean")!;
    const outputs = NEW_STYLE_IDS.map((id) =>
      renderSceneHtml({
        templateId: titleScenes[0].templateId,
        themeId: id,
        width: 540,
        height: 960,
        durationSec: 5,
        variables: sceneTemplateVariables(titleScenes[0]),
      }),
    );
    expect(new Set(outputs).size).toBe(outputs.length);
  });

  it("applies style subtitle fonts, colors, casing, boxes, and margins in ASS output", () => {
    const words: AbsoluteWordTiming[] = [
      { word: "halo", startMs: 0, endMs: 400, sceneIndex: 0 },
      { word: "dunia", startMs: 400, endMs: 900, sceneIndex: 0 },
    ];
    const swiss = generateWordHighlightAss({
      width: 540,
      height: 960,
      words,
      subtitleStyle: getStyle("swiss").subtitle,
    });
    expect(swiss).toContain("Style: Default,DejaVu Sans,30,");
    expect(swiss).toContain("HALO");
    expect(swiss).toContain("DUNIA");
    expect(swiss).toContain("&H303BFF&"); // #FF3B30 in ASS BGR override
    expect(swiss).toContain(",48,48,195,1");

    const whiteboard = generateWordHighlightAss({
      width: 540,
      height: 960,
      words,
      subtitleStyle: getStyle("whiteboard").subtitle,
    });
    expect(whiteboard).toContain("Style: Default,Noto Sans,29,");
    expect(whiteboard).toMatch(/,3,6,0,2,28,28,200,1/); // BorderStyle 3 = box

    const neon = generateWordHighlightAss({
      width: 1080,
      height: 1920,
      words,
      subtitleStyle: getStyle("neon").subtitle,
    });
    expect(neon).toContain("Style: Default,Noto Mono,56,");
    expect(neon).toContain(",64,64,400,1");
  });

  it("resolves distinct music moods and per-style SFX sets for every style", () => {
    const root = process.cwd();
    const newSets = new Set<string>();
    for (const style of listStyles()) {
      const music = resolveMusicFileForStyle(style);
      expect(music, style.id).toBeTruthy();
      expect(fs.existsSync(music!), style.id).toBe(true);
      expect(fs.statSync(music!).size).toBeGreaterThan(10000);
      expect(music!).toContain(style.musicMood === "ambient" ? "gerakkata-ambient.mp3" : `${style.musicMood}.mp3`);

      for (const cue of ["pop", "whoosh", "ding", "impact", "transition"]) {
        const sfx = resolveSfxFileForStyle(style, cue);
        expect(sfx, `${style.id} ${cue}`).toBeTruthy();
        expect(fs.existsSync(sfx!), `${style.id} ${cue}`).toBe(true);
        expect(fs.statSync(sfx!).size, `${style.id} ${cue}`).toBeGreaterThan(1000);
        if (style.sfxSet !== "default") {
          expect(sfx!).toContain(path.join("assets", "sfx", style.sfxSet, `${cue}.mp3`));
        }
      }
      if (style.sfxSet !== "default") newSets.add(style.sfxSet);
      expect(resolveSfxFileForStyle(style, "none")).toBeUndefined();
    }
    expect(newSets.size).toBeGreaterThanOrEqual(6);
    const missingMood = resolveMusicFileForStyle({ musicMood: "tidak-ada" });
    expect(missingMood).toBeTruthy(); // falls back to ambient
    expect(missingMood!).toContain(path.join(root, "assets", "music", "gerakkata-ambient.mp3"));
  });
});
