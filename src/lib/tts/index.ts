import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { concatenateAudioSegments, probeDurationMs } from "../media/ffmpeg";
import { clampInt, DEFAULT_SENTENCE_PAUSE_MS, MAX_SENTENCE_PAUSE_MS, MIN_SENTENCE_PAUSE_MS } from "../media/voice-settings";
import { EdgeTTSProvider } from "./edge-tts";
import { GeminiTtsProvider } from "./gemini-tts";
import { GoogleTranslateTTSProvider } from "./google-translate";
import {
  DEFAULT_PRONUNCIATIONS,
  normalizeTextForTts,
  splitSentences,
  type PronunciationEntry,
} from "./normalize";
import { PiperTTSProvider } from "./piper";
import type { TTSProvider, TTSRequest, TTSResult } from "./provider";
import { DEFAULT_VOICE, GOOGLE_TRANSLATE_VOICE, isGeminiTtsVoice, isGoogleTranslateVoice } from "./voices";

export type TTSProviderName = "edge-tts" | "google-translate" | "gemini-tts" | "piper" | "auto";

export function getTTSProvider(name: TTSProviderName = "edge-tts"): TTSProvider {
  if (name === "google-translate") return new GoogleTranslateTTSProvider();
  if (name === "piper") return new PiperTTSProvider();
  return new EdgeTTSProvider();
}

function resolveProviderForRequest(
  request: TTSRequest,
  preferred: TTSProviderName,
): TTSProviderName {
  if (isGoogleTranslateVoice(request.voice) || preferred === "google-translate") {
    return "google-translate";
  }
  if (isGeminiTtsVoice(request.voice)) return "gemini-tts";
  if (preferred === "piper") return "piper";
  return "edge-tts";
}

/** Default provider: edge-tts; optional offline fallback to Piper when configured. */
export async function synthesizeWithFallback(
  request: TTSRequest,
  preferred: TTSProviderName = "edge-tts",
): Promise<TTSResult> {
  const resolved = resolveProviderForRequest(request, preferred);
  if (resolved === "gemini-tts") {
    try {
      return await new GeminiTtsProvider().synthesize(request);
    } catch (error) {
      // Keep renders working without Gemini: fall back to Edge with a slightly
      // quicker Gadis voice so the casual track still sounds lively.
      console.warn(
        `[tts] Gemini voice failed, falling back to Edge: ${error instanceof Error ? error.message : String(error)}`,
      );
      const fallbackRate = Math.min(25, Math.max(-25, (request.ratePercent ?? 0) + 10));
      return synthesizeWithFallback(
        { ...request, voice: DEFAULT_VOICE, ratePercent: fallbackRate },
        "edge-tts",
      );
    }
  }
  if (resolved === "piper") return new PiperTTSProvider().synthesize(request);
  if (resolved === "google-translate") {
    const provider = new GoogleTranslateTTSProvider();
    let lastError: unknown;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        return await provider.synthesize(request);
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError;
  }
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await new EdgeTTSProvider().synthesize(request);
    } catch (error) {
      lastError = error;
    }
  }
  if (preferred === "auto" && process.env.PIPER_BIN && process.env.PIPER_MODEL) {
    return new PiperTTSProvider().synthesize(request);
  }
  throw lastError;
}

export interface SceneSpeechOptions {
  text: string;
  voice?: string;
  language?: string;
  ratePercent?: number;
  pitchHz?: number;
  sentencePauseMs?: number;
  pronunciations?: PronunciationEntry[];
  preferred?: TTSProviderName;
}

export interface SceneSpeechResult extends TTSResult {
  normalizedText: string;
}

/**
 * Normalize narration text, then synthesize it sentence by sentence when a
 * sentence pause is configured. Concatenating each real sentence clip with
 * silent gaps yields predictable pauses and word timings aligned to the real
 * audio (the final file is probed and offsets are scaled to its duration).
 */
export async function synthesizeSceneSpeech(options: SceneSpeechOptions): Promise<SceneSpeechResult> {
  const normalizedText = normalizeTextForTts(
    options.text,
    options.pronunciations ?? DEFAULT_PRONUNCIATIONS,
  );
  if (!normalizedText) throw new Error("Narasi kosong setelah normalisasi teks.");
  const preferred = options.preferred ?? "auto";
  const baseRequest: TTSRequest = {
    text: normalizedText,
    voice: options.voice,
    language: options.language,
    ratePercent: options.ratePercent,
    pitchHz: options.pitchHz,
  };
  const pauseMs = clampInt(
    options.sentencePauseMs,
    MIN_SENTENCE_PAUSE_MS,
    MAX_SENTENCE_PAUSE_MS,
    DEFAULT_SENTENCE_PAUSE_MS,
  );
  const sentences = pauseMs > 0 ? splitSentences(normalizedText) : [normalizedText];
  if (sentences.length <= 1) {
    const result = await synthesizeWithFallback(baseRequest, preferred);
    return { ...result, normalizedText };
  }

  const tempDir = await mkdtemp(join(tmpdir(), "gerakkata-sentences-"));
  try {
    const segments: Array<{ filePath: string; durationMs: number; result: TTSResult }> = [];
    for (let i = 0; i < sentences.length; i += 1) {
      const result = await synthesizeWithFallback({ ...baseRequest, text: sentences[i] }, preferred);
      const filePath = join(tempDir, `sentence-${i}.mp3`);
      await writeFile(filePath, result.audio);
      segments.push({ filePath, durationMs: result.durationMs, result });
    }
    const finalPath = join(tempDir, "scene.mp3");
    await concatenateAudioSegments(
      segments.map((segment, index) => ({
        filePath: segment.filePath,
        pauseAfterMs: index < segments.length - 1 ? pauseMs : 0,
      })),
      finalPath,
    );
    const finalDurationMs = await probeDurationMs(finalPath);
    const audio = await readFile(finalPath);

    const expectedDuration = segments.reduce(
      (sum, segment, index) => sum + segment.durationMs + (index < segments.length - 1 ? pauseMs : 0),
      0,
    );
    const scale = expectedDuration > 0 ? finalDurationMs / expectedDuration : 1;
    const wordTimings: TTSResult["wordTimings"] = [];
    let cursor = 0;
    segments.forEach((segment, index) => {
      for (const word of segment.result.wordTimings) {
        const startMs = Math.max(0, Math.min(finalDurationMs, Math.round(cursor + word.startMs * scale)));
        const endMs = Math.max(startMs + 1, Math.min(finalDurationMs, Math.round(cursor + word.endMs * scale)));
        if (endMs > startMs) wordTimings.push({ word: word.word, startMs, endMs });
      }
      cursor += (segment.durationMs + (index < segments.length - 1 ? pauseMs : 0)) * scale;
    });
    const providerIds = new Set(segments.map((segment) => segment.result.providerId));
    return {
      audio,
      format: "mp3",
      durationMs: finalDurationMs,
      wordTimings,
      providerId: providerIds.size === 1 ? segments[0].result.providerId : "mixed",
      voice: segments[0].result.voice,
      normalizedText,
    };
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

export { GEMINI_CASUAL_VOICE, GOOGLE_TRANSLATE_VOICE } from "./voices";
export type { TTSProvider, TTSRequest, TTSResult } from "./provider";
