export interface Resolution {
  width: number;
  height: number;
}

/** Test renders stay at 540x960 / 960x540; full resolution is only for final output. */
export function getResolution(aspectRatio: string, quality = process.env.RENDER_QUALITY ?? "test"): Resolution {
  const full = quality === "full";
  if (aspectRatio === "16:9") {
    return full ? { width: 1920, height: 1080 } : { width: 960, height: 540 };
  }
  return full ? { width: 1080, height: 1920 } : { width: 540, height: 960 };
}
