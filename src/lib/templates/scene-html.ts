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

export interface SceneTemplateVariablesOptions {
  /** Image source written to the <img> tag; defaults to the local render asset path. */
  imageSrc?: string;
}

function sceneImageHtml(scene: Scene, options: SceneTemplateVariablesOptions): string {
  const image = scene.image;
  if (!image?.fileName) return "";
  const src = options.imageSrc === undefined ? `./${image.fileName}` : options.imageSrc;
  if (!src) return "";
  const alt = escapeHtml(image.alt?.trim() || image.query);
  const credit = [image.author, image.license]
    .map((value) => value?.trim())
    .filter((value): value is string => Boolean(value))
    .map((value) => escapeHtml(value))
    .join(" · ");
  const caption = credit ? `<figcaption class="scene-image-credit">${credit}</figcaption>` : "";
  return `<figure class="scene-image" id="scene-image"><img src="${escapeHtml(src)}" alt="${alt}" />${caption}</figure>`;
}

/** Build escaped template-specific placeholder values from a validated storyboard scene. */
export function sceneTemplateVariables(
  scene: Scene,
  options: SceneTemplateVariablesOptions = {},
): Record<string, string> {
  const imageHtml = sceneImageHtml(scene, options);
  const imageVars = {
    IMAGE_CLASS: imageHtml ? "has-image" : "",
    IMAGE_HTML: imageHtml,
  };
  switch (scene.templateId) {
    case "title-hook":
      return {
        ...imageVars,
        HEADLINE: escapeHtml(scene.onScreenText.headline),
        SUBHEADLINE: escapeHtml(scene.onScreenText.subheadline ?? ""),
      };
    case "bullet-list":
      return {
        ...imageVars,
        HEADLINE: escapeHtml(scene.onScreenText.headline),
        ITEMS_HTML: listHtml(scene.onScreenText.items, "item", { className: "bullet", numbered: true }),
      };
    case "big-number":
      return {
        ...imageVars,
        HEADLINE: escapeHtml(scene.onScreenText.headline),
        NUMBER: escapeHtml(scene.onScreenText.number),
        CAPTION: escapeHtml(scene.onScreenText.caption ?? ""),
      };
    case "comparison":
      return {
        ...imageVars,
        HEADLINE: escapeHtml(scene.onScreenText.headline),
        LEFT_LABEL: escapeHtml(scene.onScreenText.leftLabel),
        RIGHT_LABEL: escapeHtml(scene.onScreenText.rightLabel),
        LEFT_POINTS_HTML: listHtml(scene.onScreenText.leftPoints, "point"),
        RIGHT_POINTS_HTML: listHtml(scene.onScreenText.rightPoints, "point"),
      };
    case "timeline":
      return {
        ...imageVars,
        HEADLINE: escapeHtml(scene.onScreenText.headline),
        STEPS_HTML: listHtml(scene.onScreenText.steps, "step", { className: "step-num", numbered: true }),
      };
    case "quote":
      return {
        ...imageVars,
        QUOTE: escapeHtml(scene.onScreenText.quote),
        AUTHOR: escapeHtml(scene.onScreenText.author ?? ""),
      };
    case "outro":
      return {
        ...imageVars,
        HEADLINE: escapeHtml(scene.onScreenText.headline),
        CTA: escapeHtml(scene.onScreenText.cta),
      };
  }
}

/** Render one storyboard scene using its approved HTML/CSS/GSAP template. */
export function renderStoryboardSceneHtml(
  scene: Scene,
  options: Pick<RenderSceneHtmlOptions, "width" | "height" | "durationSec"> & SceneTemplateVariablesOptions,
): string {
  return renderSceneHtml({
    templateId: scene.templateId,
    themeId: scene.visualParams.theme,
    width: options.width,
    height: options.height,
    durationSec: options.durationSec,
    variables: sceneTemplateVariables(scene, { imageSrc: options.imageSrc }),
  });
}
