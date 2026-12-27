export const MIN_SPEECH_RATE = -25;
export const MAX_SPEECH_RATE = 25;
export const DEFAULT_SPEECH_RATE = 0;

export const MIN_SPEECH_PITCH = -20;
export const MAX_SPEECH_PITCH = 20;
export const DEFAULT_SPEECH_PITCH = 0;

export const MIN_SENTENCE_PAUSE_MS = 0;
export const MAX_SENTENCE_PAUSE_MS = 800;
export const DEFAULT_SENTENCE_PAUSE_MS = 250;

export const MIN_SCENE_PAUSE_MS = 0;
export const MAX_SCENE_PAUSE_MS = 1500;
export const DEFAULT_SCENE_PAUSE_MS = 180;

export interface SpeechSettings {
  speechRate: number;
  speechPitch: number;
  sentencePauseMs: number;
  scenePauseMs: number;
}

export function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

/** Clamp stored or caller-provided speech controls to their safe ranges. */
export function clampSpeechSettings(settings: Partial<SpeechSettings>): SpeechSettings {
  return {
    speechRate: clampInt(settings.speechRate, MIN_SPEECH_RATE, MAX_SPEECH_RATE, DEFAULT_SPEECH_RATE),
    speechPitch: clampInt(settings.speechPitch, MIN_SPEECH_PITCH, MAX_SPEECH_PITCH, DEFAULT_SPEECH_PITCH),
    sentencePauseMs: clampInt(
      settings.sentencePauseMs,
      MIN_SENTENCE_PAUSE_MS,
      MAX_SENTENCE_PAUSE_MS,
      DEFAULT_SENTENCE_PAUSE_MS,
    ),
    scenePauseMs: clampInt(settings.scenePauseMs, MIN_SCENE_PAUSE_MS, MAX_SCENE_PAUSE_MS, DEFAULT_SCENE_PAUSE_MS),
  };
}

/** Format a numeric rate percentage as the Edge TTS string ("+10%" / "-5%"). */
export function formatEdgeRate(ratePercent: number): string {
  const rounded = Math.round(ratePercent);
  return `${rounded >= 0 ? "+" : ""}${rounded}%`;
}

/** Format a numeric pitch in Hz as the Edge TTS string ("+4Hz" / "-2Hz"). */
export function formatEdgePitch(pitchHz: number): string {
  const rounded = Math.round(pitchHz);
  return `${rounded >= 0 ? "+" : ""}${rounded}Hz`;
}
