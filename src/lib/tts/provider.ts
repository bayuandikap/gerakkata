import type { WordTiming } from "../media/timing";

export interface TTSRequest {
  text: string;
  voice?: string;
  language?: string;
  /** Speech speed adjustment in percent (-25..25). */
  ratePercent?: number;
  /** Pitch adjustment in Hz (-20..20). */
  pitchHz?: number;
}

export interface TTSResult {
  /** MP3 audio bytes for a single scene. */
  audio: Buffer;
  format: "mp3";
  /** Exact audio duration in milliseconds, measured from the generated file. */
  durationMs: number;
  /** Normalized word boundaries on the scene-local clock (0..durationMs). */
  wordTimings: WordTiming[];
  providerId: string;
  voice: string;
}

export interface TTSProvider {
  readonly id: string;
  synthesize(request: TTSRequest): Promise<TTSResult>;
}
