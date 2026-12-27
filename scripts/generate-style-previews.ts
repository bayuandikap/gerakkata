/**
 * Pre-render small static style preview images into public/styles/*.png from
 * the same HTML/CSS/GSAP templates used by the render pipeline.
 * Usage: npx tsx scripts/generate-style-previews.ts
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { resolveChromePath, renderSceneHtml } from "../src/lib/templates/render-html";
import { sceneTemplateVariables } from "../src/lib/templates/scene-html";
import { StoryboardSchema } from "../src/lib/storyboard/schema";
import { listStyles } from "../src/lib/styles/registry";

const WIDTH = 270;
const HEIGHT = 480;
const WORK_ROOT = "/tmp/gerakkata/style-previews";

function main(): void {
  const root = process.cwd();
  const chrome = resolveChromePath();
  if (!chrome) throw new Error("No Chrome/Chromium binary found for style previews.");
  const gsapSource = path.join(root, "node_modules", "gsap", "dist", "gsap.min.js");
  const outDir = path.join(root, "public", "styles");
  fs.mkdirSync(outDir, { recursive: true });
  fs.rmSync(WORK_ROOT, { recursive: true, force: true });
  fs.mkdirSync(WORK_ROOT, { recursive: true });

  const sample = StoryboardSchema.parse({
    version: "1",
    title: "Pratinjau gaya",
    language: "id",
    aspectRatio: "9:16",
    style: "clean",
    scenes: [
      {
        id: "scene-1",
        templateId: "bullet-list",
        narration: "Tiga langkah kecil supaya ide jadi video yang enak ditonton.",
        onScreenText: { headline: "Tiga langkah", items: ["Mulai kecil", "Konsisten", "Evaluasi"] },
        visualParams: { theme: "clean" },
        sfxCue: "none",
      },
      {
        id: "scene-2",
        templateId: "big-number",
        narration: "Contoh angka besar untuk menonjolkan satu data penting.",
        onScreenText: { headline: "Hasilnya", number: "3x", caption: "Lebih cepat" },
        visualParams: { theme: "clean" },
        sfxCue: "none",
      },
    ],
  });

  for (const style of listStyles()) {
    const dir = path.join(WORK_ROOT, style.id);
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(gsapSource, path.join(dir, "gsap.min.js"));
    // Alternate templates so thumbnails show both list and number typography.
    const scene = style.id === "chalkboard" || style.id === "swiss" || style.id === "neon" ? sample.scenes[1] : sample.scenes[0];
    const html = renderSceneHtml({
      templateId: scene.templateId,
      themeId: style.id,
      width: WIDTH,
      height: HEIGHT,
      durationSec: 4,
      variables: sceneTemplateVariables(scene),
      gsapSrc: "./gsap.min.js",
    }).replace(
      "</body>",
      `<script>(function(){function finish(){var tl=window.__timelines&&window.__timelines.main;if(tl){tl.progress(1);tl.pause();}}if(document.readyState==="complete")finish();else window.addEventListener("load",finish);})();</script>\n</body>`,
    );
    const htmlPath = path.join(dir, "preview.html");
    const pngPath = path.join(dir, "preview.png");
    fs.writeFileSync(htmlPath, html, "utf8");
    execFileSync(
      chrome,
      [
        "--headless=new",
        "--no-sandbox",
        "--disable-gpu",
        "--hide-scrollbars",
        "--force-device-scale-factor=1",
        `--window-size=${WIDTH},${HEIGHT}`,
        "--virtual-time-budget=3000",
        `--screenshot=${pngPath}`,
        `file://${htmlPath}`,
      ],
      { stdio: "pipe" },
    );
    if (!fs.existsSync(pngPath)) throw new Error(`Preview screenshot failed for ${style.id}`);
    fs.copyFileSync(pngPath, path.join(outDir, `${style.id}.png`));
    console.log("preview", style.id, (fs.statSync(pngPath).size / 1024).toFixed(1) + " KB");
  }
}

main();
