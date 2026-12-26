import { z } from "zod";

export const RENDER_QUALITIES = ["test", "full"] as const;
export const RenderQualitySchema = z.enum(RENDER_QUALITIES);
export type RenderQuality = z.infer<typeof RenderQualitySchema>;

export interface Resolution {
  width: number;
  height: number;
}

/** Resolve the env/default render preset while keeping only supported values. */
export function defaultRenderQuality(value: string | undefined = process.env.RENDER_QUALITY): RenderQuality {
  return value === "full" ? "full" : "test";
}

export function normalizeRenderQuality(
  value: unknown,
  fallback: RenderQuality = defaultRenderQuality(),
): RenderQuality {
  if (value === "test" || value === "full") return value;
  return fallback;
}

/** Test renders stay at 540x960 / 960x540; full resolution is only for final output. */
export function getResolution(
  aspectRatio: string,
  quality: string = defaultRenderQuality(),
): Resolution {
  const full = quality === "full";
  if (aspectRatio === "16:9") {
    return full ? { width: 1920, height: 1080 } : { width: 960, height: 540 };
  }
  return full ? { width: 1080, height: 1920 } : { width: 540, height: 960 };
}
