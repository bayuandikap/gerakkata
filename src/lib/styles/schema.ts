import { z } from "zod";

/**
 * Safe CSS value validators. Style definitions are local data files, but keeping
 * values constrained means a new style file can never inject arbitrary CSS/JS.
 */
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Expected #RRGGBB color");
const cssColor = z.string().regex(/^(#[0-9a-fA-F]{6}|rgba?\([0-9.,\s]+\))$/, "Unsafe CSS color");
const fontName = z.string().regex(/^[A-Za-z0-9 ,-]{1,60}$/, "Unsafe font name");
const gsapEase = z.string().regex(/^[A-Za-z0-9()., -]{1,40}$/, "Unsafe easing name");
const safeText = z.string().trim().min(1).max(160);

export const STYLE_BACKGROUND_KINDS = [
  "gradient",
  "grid",
  "lines",
  "dots",
  "scanlines",
  "rays",
  "solid",
] as const;

export const STYLE_ENTRANCES = ["rise", "fade", "slide", "zoom", "blur", "snap"] as const;
export const STYLE_TRANSITIONS = ["fade", "slide", "zoom", "wipe", "glitch", "none"] as const;

export const StyleDefinitionSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/, "Style id must be lowercase kebab-case"),
    label: safeText,
    category: safeText,
    description: safeText,
    tags: z.array(safeText).min(1).max(12),
    order: z.number().int().min(0).max(9999),
    radius: z.number().min(0).max(48),

    colors: z
      .object({
        bg: hexColor,
        bgAlt: hexColor,
        accent: hexColor,
        accentText: hexColor,
        text: hexColor,
        muted: hexColor,
        surface: cssColor,
        border: cssColor,
        transition: hexColor,
      })
      .strict(),

    fonts: z
      .object({
        heading: fontName,
        body: fontName,
        mono: fontName,
      })
      .strict(),

    background: z
      .object({
        kind: z.enum(STYLE_BACKGROUND_KINDS),
        /** Pattern size in CSS pixels (design grid); ignored for solid/rays. */
        size: z.number().min(2).max(96).default(40),
        opacity: z.number().min(0).max(1).default(0.2),
        /** Optional pattern color; derived from accent/text when omitted. */
        color: hexColor.optional(),
        /** Keep the template's soft glow blobs. */
        glow: z.boolean().default(true),
      })
      .strict(),

    motion: z
      .object({
        /** > 1 is faster, < 1 is slower. */
        tempo: z.number().min(0.5).max(1.8),
        ease: gsapEase,
        entrance: z.enum(STYLE_ENTRANCES),
        /** Stagger multiplier for list items. */
        stagger: z.number().min(0.5).max(1.8),
      })
      .strict(),

    transition: z
      .object({
        type: z.enum(STYLE_TRANSITIONS),
        durationMs: z.number().int().min(80).max(900),
      })
      .strict(),

    subtitle: z
      .object({
        font: fontName,
        fontSize: z.number().min(18).max(48),
        color: hexColor,
        highlight: hexColor,
        outline: hexColor,
        outlineWidth: z.number().min(0).max(8),
        bold: z.boolean().default(true),
        italic: z.boolean().default(false),
        uppercase: z.boolean().default(false),
        letterSpacing: z.number().min(0).max(4).default(0),
        box: z.boolean().default(false),
        marginV: z.number().min(20).max(320).default(210),
        marginH: z.number().min(8).max(160).default(36),
      })
      .strict(),

    musicMood: z.string().regex(/^[a-z0-9-]+$/),
    sfxSet: z.string().regex(/^[a-z0-9-]+$/),
  })
  .strict();

export type StyleDefinition = z.infer<typeof StyleDefinitionSchema>;

/** Lightweight card metadata for the create form, editor picker, and /api/styles. */
export interface StyleCard {
  id: string;
  label: string;
  category: string;
  description: string;
  tags: string[];
  previewUrl: string;
  previewAlt: string;
  colors: { bg: string; accent: string; text: string };
}
export type StyleBackgroundKind = (typeof STYLE_BACKGROUND_KINDS)[number];
export type StyleEntrance = (typeof STYLE_ENTRANCES)[number];
export type StyleTransition = (typeof STYLE_TRANSITIONS)[number];
