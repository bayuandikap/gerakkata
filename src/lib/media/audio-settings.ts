export const DEFAULT_MUSIC_VOLUME = 0.18;
export const DEFAULT_SFX_VOLUME = 0.45;

/** Clamp stored or caller-provided audio volumes to the 0..1 range. */
export function clampAudioVolume(value: unknown, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(1, Math.max(0, value));
}
