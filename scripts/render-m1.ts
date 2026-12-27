/**
 * M1 toolchain proof: render one hardcoded title-hook composition to MP4 with HyperFrames.
 * No LLM, TTS, or database involved yet.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { buildStyleCss, buildStyleRuntimeScript } from "../src/lib/styles/render";
import { getStyle } from "../src/lib/styles/registry";

const ROOT = process.cwd();
// HyperFrames requires >= 1 GB free at its working directory. $HOME only has 5 GB,
// so author compositions and encode temporary files on /tmp (29 GB overlay), then
// copy the final MP4 into $HOME/storage/renders for persistence.
const WORK_DIR = "/tmp/gerakkata/m1-work";
const TEMP_OUTPUT = "/tmp/gerakkata/m1-test.mp4";
const OUTPUT = path.join(ROOT, "storage", "renders", "m1-test.mp4");

const WIDTH = 540;
const HEIGHT = 960;
const DURATION = 3;
const SCALE = 1;

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function findCachedHeadlessShell(): string[] {
  const root = path.join(process.env.HOME ?? "", ".cache", "hyperframes", "chrome", "chrome-headless-shell");
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .sort()
    .reverse()
    .map((entry) =>
      path.join(root, entry.name, "chrome-headless-shell-linux64", "chrome-headless-shell"),
    );
}

function resolveChromePath(): string | undefined {
  const candidates = [
    process.env.CHROME_PATH,
    process.env.HYPERFRAMES_BROWSER_PATH,
    process.env.PUPPETEER_EXECUTABLE_PATH,
    ...findCachedHeadlessShell(),
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
  ].filter((value): value is string => Boolean(value));

  return candidates.find((candidate) => fs.existsSync(candidate));
}

function main(): void {
  fs.rmSync(WORK_DIR, { recursive: true, force: true });
  fs.mkdirSync(WORK_DIR, { recursive: true });
  fs.rmSync(TEMP_OUTPUT, { force: true });
  fs.mkdirSync(path.dirname(TEMP_OUTPUT), { recursive: true });
  fs.mkdirSync(path.dirname(OUTPUT), { recursive: true });

  // Bundle GSAP locally so deterministic renders do not depend on a CDN.
  const gsapSource = path.join(ROOT, "node_modules", "gsap", "dist", "gsap.min.js");
  if (!fs.existsSync(gsapSource)) {
    throw new Error(`GSAP not found at ${gsapSource}. Run npm install first.`);
  }
  fs.copyFileSync(gsapSource, path.join(WORK_DIR, "gsap.min.js"));

  const style = getStyle("clean");
  const template = fs.readFileSync(path.join(ROOT, "templates", "title-hook.html"), "utf8");
  const html = template
    .replaceAll("{{WIDTH}}", String(WIDTH))
    .replaceAll("{{HEIGHT}}", String(HEIGHT))
    .replaceAll("{{DURATION}}", String(DURATION))
    .replaceAll("{{SCALE}}", String(SCALE))
    .replaceAll("{{OFFSET_X}}", "0")
    .replaceAll("{{OFFSET_Y}}", "0")
    .replaceAll("{{BG}}", style.colors.bg)
    .replaceAll("{{ACCENT}}", style.colors.accent)
    .replaceAll("{{TEXT}}", style.colors.text)
    .replaceAll("{{STYLE_CSS}}", buildStyleCss(style))
    .replaceAll("{{STYLE_RUNTIME}}", buildStyleRuntimeScript(style))
    .replaceAll("{{GSAP_SRC}}", "./gsap.min.js")
    .replaceAll("{{HEADLINE}}", escapeHtml("Satu ide, jadi video yang bergerak."))
    .replaceAll("{{SUBHEADLINE}}", escapeHtml("Uji alur render HyperFrames di Cloud Shell."));

  const compositionPath = path.join(WORK_DIR, "composition.html");
  fs.writeFileSync(compositionPath, html, "utf8");

  const cliEntry = path.join(ROOT, "node_modules", "hyperframes", "bin", "hyperframes.mjs");
  if (!fs.existsSync(cliEntry)) {
    throw new Error(`HyperFrames CLI not found at ${cliEntry}. Run npm install first.`);
  }

  const chromePath = resolveChromePath();
  const env = { ...process.env };
  if (chromePath) {
    env.HYPERFRAMES_BROWSER_PATH = chromePath;
    env.PUPPETEER_EXECUTABLE_PATH = chromePath;
  }

  console.log(`[M1] Rendering ${WIDTH}x${HEIGHT}, ${DURATION}s, 1 worker, software capture`);
  console.log(`[M1] Chrome: ${chromePath ?? "HyperFrames default"}`);

  execFileSync(
    process.execPath,
    [
      cliEntry,
      "render",
      "--composition",
      "composition.html",
      "--output",
      TEMP_OUTPUT,
      "--workers",
      "1",
      "--no-browser-gpu",
      "--low-memory-mode",
      "--quality",
      "draft",
      "--fps",
      "30",
      "--frames-cache-dir",
      "/tmp/gerakkata-hf-cache",
    ],
    { cwd: WORK_DIR, env, stdio: "inherit" },
  );

  if (!fs.existsSync(TEMP_OUTPUT)) {
    throw new Error(`Render finished but output is missing: ${TEMP_OUTPUT}`);
  }
  fs.copyFileSync(TEMP_OUTPUT, OUTPUT);
  console.log(`[M1] Done: ${OUTPUT} (${(fs.statSync(OUTPUT).size / 1024).toFixed(1)} KB)`);

  execFileSync("ffprobe", ["-hide_banner", "-show_entries", "format=duration,size:stream=width,height,codec_name", "-of", "compact", OUTPUT], {
    stdio: "inherit",
  });
}

main();
