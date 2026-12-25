import type { Scene } from "../storyboard/schema";
import { renderSceneHtml, type RenderSceneHtmlOptions } from "./render-html";

/** Extract a headline/subheadline pair for the M4 single-composition renderer. */
export function extractSceneText(scene: Scene): { headline: string; subheadline?: string } {
  switch (scene.templateId) {
    case "title-hook":
      return { headline: scene.onScreenText.headline, subheadline: scene.onScreenText.subheadline };
    case "bullet-list":
      return { headline: scene.onScreenText.headline, subheadline: scene.onScreenText.items.join(" · ") };
    case "big-number":
      return {
        headline: scene.onScreenText.headline,
        subheadline: [scene.onScreenText.number, scene.onScreenText.caption].filter(Boolean).join(" — "),
      };
    case "comparison":
      return {
        headline: scene.onScreenText.headline,
        subheadline: `${scene.onScreenText.leftLabel} vs ${scene.onScreenText.rightLabel}`,
      };
    case "timeline":
      return { headline: scene.onScreenText.headline, subheadline: scene.onScreenText.steps.join(" → ") };
    case "quote":
      return { headline: scene.onScreenText.quote, subheadline: scene.onScreenText.author };
    case "outro":
      return { headline: scene.onScreenText.headline, subheadline: scene.onScreenText.cta };
  }
}

/** Render one storyboard scene to HTML (M4 uses title-hook visuals; M5 adds 7 layouts). */
export function renderStoryboardSceneHtml(
  scene: Scene,
  options: Pick<RenderSceneHtmlOptions, "width" | "height" | "durationSec">,
): string {
  const text = extractSceneText(scene);
  return renderSceneHtml({
    ...text,
    themeId: scene.visualParams.theme,
    width: options.width,
    height: options.height,
    durationSec: options.durationSec,
  });
}
