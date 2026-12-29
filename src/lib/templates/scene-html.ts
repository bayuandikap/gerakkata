import type { Scene } from "../storyboard/schema";
import { escapeHtml, renderSceneHtml, type RenderSceneHtmlOptions } from "./render-html";

function listHtml(
  items: string[],
  itemClass: string,
  marker?: { className: string; numbered?: boolean },
): string {
  return items
    .map((item, i) => {
      const prefix = marker ? `<span class="${marker.className}">${marker.numbered ? i + 1 : "•"}</span>` : "";
      return `<li class="${itemClass}">${prefix}<span>${escapeHtml(item)}</span></li>`;
    })
    .join("");
}

/** Build escaped template-specific placeholder values from a validated storyboard scene. */
export function sceneTemplateVariables(scene: Scene): Record<string, string> {
  switch (scene.templateId) {
    case "title-hook":
      return {
        HEADLINE: escapeHtml(scene.onScreenText.headline),
        SUBHEADLINE: escapeHtml(scene.onScreenText.subheadline ?? ""),
      };
    case "bullet-list":
      return {
        HEADLINE: escapeHtml(scene.onScreenText.headline),
        ITEMS_HTML: listHtml(scene.onScreenText.items, "item", { className: "bullet", numbered: true }),
      };
    case "big-number":
      return {
        HEADLINE: escapeHtml(scene.onScreenText.headline),
        NUMBER: escapeHtml(scene.onScreenText.number),
        CAPTION: escapeHtml(scene.onScreenText.caption ?? ""),
      };
    case "comparison":
      return {
        HEADLINE: escapeHtml(scene.onScreenText.headline),
        LEFT_LABEL: escapeHtml(scene.onScreenText.leftLabel),
        RIGHT_LABEL: escapeHtml(scene.onScreenText.rightLabel),
        LEFT_POINTS_HTML: listHtml(scene.onScreenText.leftPoints, "point"),
        RIGHT_POINTS_HTML: listHtml(scene.onScreenText.rightPoints, "point"),
      };
    case "timeline":
      return {
        HEADLINE: escapeHtml(scene.onScreenText.headline),
        STEPS_HTML: listHtml(scene.onScreenText.steps, "step", { className: "step-num", numbered: true }),
      };
    case "quote":
      return {
        QUOTE: escapeHtml(scene.onScreenText.quote),
        AUTHOR: escapeHtml(scene.onScreenText.author ?? ""),
      };
    case "outro":
      return {
        HEADLINE: escapeHtml(scene.onScreenText.headline),
        CTA: escapeHtml(scene.onScreenText.cta),
      };
  }
}

/** Render one storyboard scene using its approved HTML/CSS/GSAP template. */
export function renderStoryboardSceneHtml(
  scene: Scene,
  options: Pick<RenderSceneHtmlOptions, "width" | "height" | "durationSec" | "imageSrc">,
): string {
  return renderSceneHtml({
    templateId: scene.templateId,
    themeId: scene.visualParams.theme,
    width: options.width,
    height: options.height,
    durationSec: options.durationSec,
    variables: sceneTemplateVariables(scene),
    imageSrc: options.imageSrc,
  });
}
