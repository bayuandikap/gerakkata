import { z } from "zod";
import { DEFAULT_STYLE_ID, resolveStyleId } from "../styles/registry";
import { DEFAULT_TONE, ToneSchema, type Tone } from "./tone";

export { DEFAULT_TONE, ToneSchema };
export type { Tone };

export const SfxCueSchema = z.enum(["none", "pop", "whoosh", "ding", "impact", "transition"]);

export const SCENE_IMAGE_SOURCES = ["openverse", "wikimedia", "upload", "generated"] as const;
export const SceneImageSourceSchema = z.enum(SCENE_IMAGE_SOURCES);

const HttpUrlSchema = z
  .string()
  .trim()
  .max(2000)
  .refine((value) => /^https?:\/\//i.test(value), "URL must start with http:// or https://");

/**
 * Topic image metadata attached to a scene. The LLM may only choose the search
 * query; local file fields are filled server-side after fetching a free,
 * license-compatible image. fileName is a fixed hash-like name (never a path).
 */
export const SceneImageSchema = z
  .object({
    query: z.string().trim().min(1, "Image query is required").max(100),
    alt: z.string().trim().max(160).optional(),
    fileName: z
      .string()
      .regex(/^[a-f0-9]{16,64}\.(jpg|jpeg|png|webp)$/, "Invalid image file name")
      .optional(),
    source: SceneImageSourceSchema.optional(),
    sourceUrl: HttpUrlSchema.optional(),
    author: z.string().trim().max(160).optional(),
    license: z.string().trim().max(80).optional(),
  })
  .strict();

export type SceneImageSource = z.infer<typeof SceneImageSourceSchema>;
export type SceneImage = z.infer<typeof SceneImageSchema>;

/**
 * Style ids are data-driven (see src/lib/styles/data/*.json). Any unknown or
 * missing style value falls back to "clean" so old JSON keeps working.
 */
export const ThemeSchema = z.preprocess(
  (value) => (typeof value === "string" && value.trim() ? value : DEFAULT_STYLE_ID),
  z.string().transform((value) => resolveStyleId(value)),
);
export const AspectRatioSchema = z.enum(["9:16", "16:9"]);
export const LanguageSchema = z.enum(["id", "en"]);
export const DurationSchema = z.union([z.literal(30), z.literal(60), z.literal(90)]);

export type SfxCue = z.infer<typeof SfxCueSchema>;
export type ThemeId = string;
export type AspectRatio = z.infer<typeof AspectRatioSchema>;
export type Language = z.infer<typeof LanguageSchema>;

/** Map common LLM language labels/codes to the strict "id" | "en" schema enum. */
export function normalizeLanguage(value: unknown, fallback: Language = "id"): Language {
  if (typeof value !== "string") return fallback;
  const code = value.trim().toLowerCase().replace(/[\s_]+/g, "-");
  if (
    code === "id" ||
    code.startsWith("id-") ||
    code === "in" ||
    code.startsWith("in-") ||
    code === "ind" ||
    code === "indonesia" ||
    code === "indonesian" ||
    code === "bahasa" ||
    code === "bahasa-indonesia"
  ) {
    return "id";
  }
  if (
    code === "en" ||
    code.startsWith("en-") ||
    code === "eng" ||
    code === "english" ||
    code === "inggris" ||
    code === "bahasa-inggris"
  ) {
    return "en";
  }
  return fallback;
}

const BaseScene = {
  id: z.string().regex(/^scene-\d+$/, "Scene id must look like scene-1"),
  narration: z.string().trim().min(8, "Narration is too short").max(700),
  sfxCue: SfxCueSchema.default("none"),
  image: SceneImageSchema.optional(),
};

export const TitleHookSceneSchema = z
  .object({
    ...BaseScene,
    templateId: z.literal("title-hook"),
    onScreenText: z
      .object({
        headline: z.string().trim().min(1).max(80),
        subheadline: z.string().trim().max(120).optional(),
      })
      .strict(),
    visualParams: z
      .object({
        theme: ThemeSchema,
        layout: z.enum(["center", "left"]).default("center"),
      })
      .strict(),
  })
  .strict();

export const BulletListSceneSchema = z
  .object({
    ...BaseScene,
    templateId: z.literal("bullet-list"),
    onScreenText: z
      .object({
        headline: z.string().trim().min(1).max(80),
        items: z.array(z.string().trim().min(1).max(60)).min(2).max(5),
      })
      .strict(),
    visualParams: z.object({ theme: ThemeSchema }).strict(),
  })
  .strict();

export const BigNumberSceneSchema = z
  .object({
    ...BaseScene,
    templateId: z.literal("big-number"),
    onScreenText: z
      .object({
        headline: z.string().trim().min(1).max(80),
        number: z.string().trim().min(1).max(16),
        caption: z.string().trim().max(80).optional(),
      })
      .strict(),
    visualParams: z.object({ theme: ThemeSchema }).strict(),
  })
  .strict();

export const ComparisonSceneSchema = z
  .object({
    ...BaseScene,
    templateId: z.literal("comparison"),
    onScreenText: z
      .object({
        headline: z.string().trim().min(1).max(80),
        leftLabel: z.string().trim().min(1).max(40),
        rightLabel: z.string().trim().min(1).max(40),
        leftPoints: z.array(z.string().trim().min(1).max(50)).min(1).max(3),
        rightPoints: z.array(z.string().trim().min(1).max(50)).min(1).max(3),
      })
      .strict(),
    visualParams: z.object({ theme: ThemeSchema }).strict(),
  })
  .strict();

export const TimelineSceneSchema = z
  .object({
    ...BaseScene,
    templateId: z.literal("timeline"),
    onScreenText: z
      .object({
        headline: z.string().trim().min(1).max(80),
        steps: z.array(z.string().trim().min(1).max(60)).min(2).max(5),
      })
      .strict(),
    visualParams: z.object({ theme: ThemeSchema }).strict(),
  })
  .strict();

export const QuoteSceneSchema = z
  .object({
    ...BaseScene,
    templateId: z.literal("quote"),
    onScreenText: z
      .object({
        quote: z.string().trim().min(1).max(160),
        author: z.string().trim().max(60).optional(),
      })
      .strict(),
    visualParams: z.object({ theme: ThemeSchema }).strict(),
  })
  .strict();

export const OutroSceneSchema = z
  .object({
    ...BaseScene,
    templateId: z.literal("outro"),
    onScreenText: z
      .object({
        headline: z.string().trim().min(1).max(80),
        cta: z.string().trim().min(1).max(80),
      })
      .strict(),
    visualParams: z.object({ theme: ThemeSchema }).strict(),
  })
  .strict();

/** Parse a JSON-encoded field only when it is a string; never throw during Zod preprocess. */
function parseJsonField(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

export const SceneSchema = z.preprocess(
  (value) => {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const record = value as Record<string, unknown>;
      return {
        ...record,
        onScreenText: parseJsonField(record.onScreenText),
        visualParams: parseJsonField(record.visualParams),
        image: parseJsonField(record.image),
      };
    }
    return value;
  },
  z.discriminatedUnion("templateId", [
    TitleHookSceneSchema,
    BulletListSceneSchema,
    BigNumberSceneSchema,
    ComparisonSceneSchema,
    TimelineSceneSchema,
    QuoteSceneSchema,
    OutroSceneSchema,
  ]),
);

export const StoryboardSchema = z
  .object({
    version: z.literal("1"),
    title: z.string().trim().min(1).max(120),
    language: LanguageSchema,
    aspectRatio: AspectRatioSchema,
    style: ThemeSchema,
    scenes: z.array(SceneSchema).min(2).max(12),
  })
  .strict();

export type Scene = z.infer<typeof SceneSchema>;
export type Storyboard = z.infer<typeof StoryboardSchema>;

export const TEMPLATE_IDS = [
  "title-hook",
  "bullet-list",
  "big-number",
  "comparison",
  "timeline",
  "quote",
  "outro",
] as const;

export type TemplateId = (typeof TEMPLATE_IDS)[number];
