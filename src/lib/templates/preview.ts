import { imagePublicUrl, storedImageExists } from "../images/storage";
import { AspectRatioSchema, SceneSchema } from "../storyboard/schema";
import { renderSceneHtml } from "./render-html";
import { sceneTemplateVariables } from "./scene-html";

export const PREVIEW_GSAP_SRC = "/api/preview/gsap";
const PREVIEW_DURATION_SEC = 6;

export interface ScenePreviewInput {
  templateId: unknown;
  onScreenText: unknown;
  visualParams: unknown;
  aspectRatio: unknown;
  image?: unknown;
}

/**
 * Validate an editor scene with the same Zod schema used for rendering, then
 * produce an escaped standalone HTML preview that loops its GSAP timeline.
 */
export function buildScenePreviewHtml(input: ScenePreviewInput): string {
  const placeholder = `<!doctype html><html><body style="margin:0;display:flex;align-items:center;justify-content:center;height:100vh;font-family:sans-serif;color:#666;font-size:12px;">Pratinjau akan muncul setelah isian lengkap.</body></html>`;
  let aspectRatio: "9:16" | "16:9";
  try {
    aspectRatio = AspectRatioSchema.parse(input.aspectRatio);
  } catch {
    aspectRatio = "9:16";
  }
  try {
  const parsed = SceneSchema.safeParse({
    id: "scene-1",
    narration: "Pratinjau tampilan adegan.",
    templateId: input.templateId,
    onScreenText: input.onScreenText,
    visualParams: input.visualParams,
    sfxCue: "none",
    ...(input.image !== undefined && input.image !== null ? { image: input.image } : {}),
  });
  if (!parsed.success) {
    return `<!doctype html><html><body style="margin:0;display:flex;align-items:center;justify-content:center;height:100vh;font-family:sans-serif;color:#666;font-size:12px;">Pratinjau akan muncul setelah isian lengkap.</body></html>`;
  }
  const scene = parsed.data;
  // Preview at the exact CSS pixel size shown in the editor card (9:16 = 216x384, 16:9 = 320x180).
  const { width, height } =
    aspectRatio === "16:9" ? { width: 320, height: 180 } : { width: 216, height: 384 };
  const fileName = scene.image?.fileName;
  const imageSrc = fileName && storedImageExists(fileName) ? imagePublicUrl(fileName) : undefined;
  const html = renderSceneHtml({
    templateId: scene.templateId,
    themeId: scene.visualParams.theme,
    width,
    height,
    durationSec: PREVIEW_DURATION_SEC,
    variables: sceneTemplateVariables(scene, { imageSrc: imageSrc ?? "" }),
    gsapSrc: PREVIEW_GSAP_SRC,
  });
  const loopScript = `<script>(function(){function start(){var tl=window.__timelines&&window.__timelines.main;if(!tl)return;tl.repeat(-1);tl.repeatDelay(1.4);tl.play(0);}if(document.readyState==="complete")start();else window.addEventListener("load",start);})();</script>`;
  return html.replace("</body>", `${loopScript}\n</body>`);
  } catch {
    return placeholder;
  }
}
