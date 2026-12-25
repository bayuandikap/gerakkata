export interface WordTiming {
  word: string;
  startMs: number;
  endMs: number;
}

export interface SceneTiming {
  index: number;
  startMs: number;
  endMs: number;
  durationMs: number;
}

export interface SceneTimelineInput {
  durationMs: number;
}

export interface SceneTimelineResult {
  scenes: SceneTiming[];
  totalDurationMs: number;
}

export interface AbsoluteWordTiming extends WordTiming {
  sceneIndex: number;
}

/** Split spoken text into whitespace-delimited words. */
export function splitTextIntoWords(text: string): string[] {
  return text.trim().split(/\s+/).filter(Boolean);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/**
 * Distribute word timings proportionally to word length when a TTS provider
 * returns no word boundaries (e.g. offline Piper fallback).
 */
export function estimateWordTimings(text: string, durationMs: number): WordTiming[] {
  const words = splitTextIntoWords(text);
  if (words.length === 0) return [];
  const totalWeight = words.reduce((sum, word) => sum + Math.max(1, word.length), 0);
  let weightCursor = 0;
  return words.map((word, index) => {
    const weight = Math.max(1, word.length);
    const startMs = Math.round((durationMs * weightCursor) / totalWeight);
    const endMs =
      index === words.length - 1
        ? Math.max(durationMs, startMs)
        : Math.round((durationMs * (weightCursor + weight)) / totalWeight);
    weightCursor += weight;
    return { word, startMs, endMs };
  });
}

/**
 * Normalize provider word boundaries: sort by start, clamp to [0, durationMs],
 * drop zero/negative-length intervals, and backfill with estimates if none remain.
 */
export function normalizeWordTimings(
  raw: WordTiming[],
  durationMs: number,
  fallbackText = "",
): WordTiming[] {
  const valid = raw
    .map((item) => ({
      word: item.word.trim(),
      startMs: Math.round(clamp(item.startMs, 0, durationMs)),
      endMs: Math.round(clamp(item.endMs, 0, durationMs)),
    }))
    .filter((item) => item.word.length > 0 && item.endMs > item.startMs)
    .sort((a, b) => a.startMs - b.startMs);

  if (valid.length === 0) return estimateWordTimings(fallbackText, durationMs);

  // Remove overlaps by clamping the next start to the previous end.
  for (let i = 1; i < valid.length; i++) {
    if (valid[i].startMs < valid[i - 1].endMs) {
      valid[i].startMs = valid[i - 1].endMs;
    }
    if (valid[i].endMs <= valid[i].startMs) {
      valid[i].endMs = Math.min(durationMs, valid[i].startMs + 1);
    }
  }
  return valid;
}

/**
 * Lay scenes out sequentially using real audio durations plus a short pause
 * between scenes. Total duration equals the sum of audio + gaps, so visuals,
 * audio, and subtitles share one clock.
 */
export function buildSceneTimeline(
  scenes: SceneTimelineInput[],
  gapMs = 180,
): SceneTimelineResult {
  let cursor = 0;
  const timings: SceneTiming[] = scenes.map((scene, index) => {
    const durationMs = Math.max(1, Math.round(scene.durationMs));
    const timing: SceneTiming = {
      index,
      startMs: cursor,
      endMs: cursor + durationMs,
      durationMs,
    };
    cursor = timing.endMs + (index < scenes.length - 1 ? gapMs : 0);
    return timing;
  });
  return { scenes: timings, totalDurationMs: cursor };
}

/** Shift per-scene word timings onto the global video timeline. */
export function buildWordTimeline(
  wordsByScene: WordTiming[][],
  sceneTimings: SceneTiming[],
): AbsoluteWordTiming[] {
  const result: AbsoluteWordTiming[] = [];
  wordsByScene.forEach((words, sceneIndex) => {
    const scene = sceneTimings[sceneIndex];
    if (!scene) return;
    for (const word of words) {
      result.push({
        ...word,
        startMs: scene.startMs + word.startMs,
        endMs: Math.min(scene.endMs, scene.startMs + word.endMs),
        sceneIndex,
      });
    }
  });
  return result.filter((word) => word.endMs > word.startMs);
}
