import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { withFontConfig } from "../media/fonts";
import { normalizeRenderQuality, type RenderQuality } from "../media/resolution";
import { TEMPLATE_IDS, type TemplateId } from "../storyboard/schema";
import { buildStyleCss, buildStyleRuntimeScript } from "../styles/render";
import { getStyle } from "../styles/registry";

export interface RenderSceneHtmlOptions {
  headline?: string;
  subheadline?: string;
  templateId?: TemplateId;
  /** Any style id from the data registry; unknown ids fall back to clean. */
  themeId: string;
  width: number;
  height: number;
  durationSec: number;
  /** Additional HTML-escaped placeholder values for template-specific fields. */
  variables?: Record<string, string>;
  /** Script source for GSAP; renders use the local file, previews use an API route. */
  gsapSrc?: string;
  /** Optional related image filename (relative to the composition working dir). */
  imageSrc?: string;
}

export interface RenderCompositionOptions {
  workingDir: string;
  html: string;
  outputPath: string;
  width: number;
  height: number;
  durationSec: number;
  /** Per-job quality preset; falls back to RENDER_QUALITY for older callers. */
  quality?: RenderQuality;
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** Find the chrome-headless-shell binary installed by `hyperframes browser ensure`. */
export function resolveChromePath(): string | undefined {
  const root = path.join(process.env.HOME ?? "", ".cache", "hyperframes", "chrome", "chrome-headless-shell");
  const cached: string[] = [];
  if (fs.existsSync(root)) {
    cached.push(
      ...fs
        .readdirSync(root, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .sort()
        .reverse()
        .map((entry) =>
          path.join(root, entry.name, "chrome-headless-shell-linux64", "chrome-headless-shell"),
        ),
    );
  }
  return [
    process.env.CHROME_PATH,
    process.env.HYPERFRAMES_BROWSER_PATH,
    process.env.PUPPETEER_EXECUTABLE_PATH,
    ...cached,
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
  ]
    .filter((value): value is string => Boolean(value))
    .find((candidate) => fs.existsSync(candidate));
}

/**
 * Find user-space Chrome shared libraries for hosts where the system
 * packages are missing (for example a rootless container). Set
 * GERAKKATA_CHROME_LIBS to override, or extract the libraries to
 * $HOME/.cache/gerakkata/chrome-libs.
 */
export function resolveChromeLibPath(): string | undefined {
  const home = process.env.HOME;
  const candidates = [
    process.env.GERAKKATA_CHROME_LIBS,
    home ? path.join(home, ".cache", "gerakkata", "chrome-libs") : undefined,
    "/tmp/libs/root/usr/lib/x86_64-linux-gnu",
  ].filter((value): value is string => Boolean(value));
  return candidates.find((candidate) => fs.existsSync(candidate));
}

/** Prefix LD_LIBRARY_PATH with the user-space Chrome libraries when present. */
export function withChromeLibraryPath(
  env: NodeJS.ProcessEnv,
  libPath: string | undefined = resolveChromeLibPath(),
): NodeJS.ProcessEnv {
  if (!libPath) return env;
  const existing = env.LD_LIBRARY_PATH;
  if (existing && existing.split(":").includes(libPath)) return env;
  return { ...env, LD_LIBRARY_PATH: existing ? `${libPath}:${existing}` : libPath };
}

/**
 * Replace every {{PLACEHOLDER}} in a template in a single pass. Unknown
 * placeholders fail loudly instead of shipping broken HTML to HyperFrames.
 */
export function fillTemplatePlaceholders(
  templateId: string,
  template: string,
  values: Record<string, string>,
): string {
  const missing = new Set<string>();
  const filled = template.replace(/\{\{([A-Z0-9_]+)\}\}/g, (token, key: string) => {
    if (!Object.prototype.hasOwnProperty.call(values, key)) {
      missing.add(key);
      return token;
    }
    return values[key];
  });
  if (missing.size > 0) {
    throw new Error(`Template ${templateId} has unfilled placeholders: ${[...missing].join(", ")}`);
  }
  return filled;
}

/** Fill one of the 7 approved HTML/CSS/GSAP compositions with validated, escaped data. */
export function renderSceneHtml(options: RenderSceneHtmlOptions): string {
  const templateId = options.templateId ?? "title-hook";
  if (!TEMPLATE_IDS.includes(templateId)) {
    throw new Error(`Unknown template: ${templateId}`);
  }
  const style = getStyle(options.themeId);
  // Portrait compositions use a 540x960 design grid; landscape uses 960x540.
  const landscape = options.width > options.height;
  const designWidth = landscape ? 960 : 540;
  const designHeight = landscape ? 540 : 960;
  const scale = Math.min(options.width / designWidth, options.height / designHeight);
  const offsetX = Math.round((options.width - designWidth * scale) / 2);
  const offsetY = Math.round((options.height - designHeight * scale) / 2);
  const templatePath = path.join(process.cwd(), "templates", `${templateId}.html`);
  const values: Record<string, string> = {
    WIDTH: String(options.width),
    HEIGHT: String(options.height),
    DESIGN_W: String(designWidth),
    DESIGN_H: String(designHeight),
    ORIENTATION: landscape ? "landscape" : "portrait",
    DURATION: options.durationSec.toFixed(3),
    SCALE: String(scale),
    OFFSET_X: String(offsetX),
    OFFSET_Y: String(offsetY),
    BG: style.colors.bg,
    ACCENT: style.colors.accent,
    TEXT: style.colors.text,
    STYLE_CSS: buildStyleCss(style),
    STYLE_RUNTIME: buildStyleRuntimeScript(style),
    GSAP_SRC: options.gsapSrc ?? "./gsap.min.js",
    HEADLINE: escapeHtml(options.headline ?? ""),
    SUBHEADLINE: escapeHtml(options.subheadline ?? ""),
    IMAGE_HTML: "",
    IMAGE_CLASS: "",
    ...(options.variables ?? {}),
  };

  const template = fs.readFileSync(templatePath, "utf8");
  const filled = fillTemplatePlaceholders(templateId, template, values);
  if (!options.imageSrc) return filled;
  const imageTag =
    `<style>.gerakkata-scene-image{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0.45;z-index:0;pointer-events:none;}#stage>*:not(.gerakkata-scene-image){position:relative;z-index:1;}</style>` +
    `<img class="gerakkata-scene-image" src="${escapeHtml(options.imageSrc)}" alt="" />`;
  const stageClose = `<div id="gk-transition"></div>\n    </div>`;
  if (filled.includes(stageClose)) {
    return filled.replace(stageClose, `<div id="gk-transition"></div>\n    ${imageTag}\n    </div>`);
  }
  if (filled.includes("</body>")) {
    return filled.replace("</body>", `${imageTag}\n</body>`);
  }
  return `${filled}\n${imageTag}`;
}

/** Render one HTML composition to a silent MP4 via HyperFrames with 1 worker. */
export function renderComposition(options: RenderCompositionOptions): void {
  const root = process.cwd();
  fs.mkdirSync(options.workingDir, { recursive: true });

  const gsapSource = path.join(root, "node_modules", "gsap", "dist", "gsap.min.js");
  fs.copyFileSync(gsapSource, path.join(options.workingDir, "gsap.min.js"));
  fs.writeFileSync(path.join(options.workingDir, "composition.html"), options.html, "utf8");

  const cliEntry = path.join(root, "node_modules", "hyperframes", "bin", "hyperframes.mjs");
  const env = withFontConfig(withChromeLibraryPath({ ...process.env }));
  const chromePath = resolveChromePath();
  if (chromePath) {
    env.HYPERFRAMES_BROWSER_PATH = chromePath;
    env.PUPPETEER_EXECUTABLE_PATH = chromePath;
  }
  const quality = normalizeRenderQuality(options.quality) === "full" ? "delivery" : "draft";

  const sceneTimeoutMs = Number(process.env.HYPERFRAMES_SCENE_TIMEOUT_MS ?? 300000);
  try {
    execFileSync(
      process.execPath,
      [
        cliEntry,
        "render",
        "--composition",
        "composition.html",
        "--output",
        options.outputPath,
        "--workers",
        "1",
        "--no-browser-gpu",
        "--low-memory-mode",
        "--quality",
        quality,
        "--fps",
        "30",
        "--frames-cache-dir",
        "/tmp/gerakkata-hf-cache",
      ],
      { cwd: options.workingDir, env, stdio: "pipe", timeout: sceneTimeoutMs, killSignal: "SIGKILL", maxBuffer: 10 * 1024 * 1024 },
    );
  } catch (error) {
    if (error && (error as NodeJS.ErrnoException).code === "ETIMEDOUT") {
      throw new Error(`HyperFrames render timed out after ${sceneTimeoutMs} ms`);
    }
    throw error;
  }

  if (!fs.existsSync(options.outputPath)) {
    throw new Error(`HyperFrames finished without producing ${options.outputPath}`);
  }
}
