import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  adjustVoiceAudio,
  concatenateAudioSegments,
  probeDurationMs,
} from "../media/ffmpeg";
import { estimateWordTimings, type WordTiming } from "../media/timing";
import type { TTSProvider, TTSRequest, TTSResult } from "./provider";
import { GOOGLE_TRANSLATE_VOICE } from "./voices";

/** The public translate_tts endpoint rejects requests above roughly 200 chars. */
export const GOOGLE_TTS_MAX_CHARS = 200;
export const GOOGLE_TTS_ENDPOINT = "https://translate.google.com/translate_tts";

/**
 * Split a normalized text into <= maxChars chunks, preferring sentence ends,
 * then commas/spaces, so each request stays within the endpoint's limit.
 */
export function chunkTextForGoogleTts(text: string, maxChars = GOOGLE_TTS_MAX_CHARS): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.length <= maxChars) return [trimmed];
  const chunks: string[] = [];
  let remaining = trimmed;
  while (remaining.length > maxChars) {
    const window = remaining.slice(0, maxChars);
    let splitAt = -1;
    // Prefer the last sentence boundary inside the window.
    for (const mark of [". ", "! ", "? ", "; ", ", "]) {
      const index = window.lastIndexOf(mark);
      if (index > 0) {
        splitAt = index + mark.length - (mark.endsWith(" ") ? 1 : 0);
        break;
      }
    }
    if (splitAt <= 0) {
      const spaceIndex = window.lastIndexOf(" ");
      splitAt = spaceIndex > 0 ? spaceIndex : maxChars;
    }
    const piece = remaining.slice(0, splitAt).trim();
    if (piece) chunks.push(piece);
    remaining = remaining.slice(splitAt).trim();
  }
  if (remaining) chunks.push(remaining);
  return chunks;
}

async function fetchGoogleTtsChunk(text: string, language: string): Promise<Buffer> {
  const params = new URLSearchParams({
    ie: "UTF-8",
    q: text,
    tl: language.toLowerCase().startsWith("en") ? "en" : "id",
    client: "tw-ob",
  });
  const url = `${GOOGLE_TTS_ENDPOINT}?${params.toString()}`;
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36",
          Referer: "https://translate.google.com/",
        },
        signal: AbortSignal.timeout(20_000),
      });
      if (!response.ok) throw new Error(`Google Translate TTS HTTP ${response.status}`);
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.length < 512) throw new Error("Google Translate TTS returned empty audio");
      return buffer;
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)));
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

/**
 * Free (unofficial) Google Translate TTS fallback provider. No API key; each
 * request is limited to ~200 characters, so long narration is chunked and
 * concatenated locally. Word timings are estimated per chunk against the real
 * chunk durations so subtitles stay aligned with the audio.
 */
export class GoogleTranslateTTSProvider implements TTSProvider {
  readonly id = "google-translate";

  async synthesize(request: TTSRequest): Promise<TTSResult> {
    const chunks = chunkTextForGoogleTts(request.text);
    if (chunks.length === 0) throw new Error("Teks kosong untuk Google Translate TTS.");
    const tempDir = await mkdtemp(join(tmpdir(), "gerakkata-gtts-"));
    try {
      const segments: Array<{ filePath: string; durationMs: number }> = [];
      for (let i = 0; i < chunks.length; i += 1) {
        const raw = await fetchGoogleTtsChunk(chunks[i], request.language ?? "id");
        const rawPath = join(tempDir, `raw-${i}.mp3`);
        await writeFile(rawPath, raw);
        const audioPath = join(tempDir, `chunk-${i}.mp3`);
        if ((request.ratePercent ?? 0) !== 0 || (request.pitchHz ?? 0) !== 0) {
          await adjustVoiceAudio(rawPath, audioPath, {
            ratePercent: request.ratePercent,
            pitchHz: request.pitchHz,
          });
        } else {
          await writeFile(audioPath, raw);
        }
        const durationMs = await probeDurationMs(audioPath);
        segments.push({ filePath: audioPath, durationMs });
      }

      const finalPath = join(tempDir, "final.mp3");
      if (segments.length === 1) {
        await writeFile(finalPath, await readFile(segments[0].filePath));
      } else {
        await concatenateAudioSegments(
          segments.map((segment) => ({ filePath: segment.filePath, pauseAfterMs: 0 })),
          finalPath,
        );
      }
      const finalDurationMs = await probeDurationMs(finalPath);
      const audio = await readFile(finalPath);

      const wordTimings: WordTiming[] = [];
      let cursorMs = 0;
      chunks.forEach((chunk, index) => {
        const segment = segments[index];
        const words = estimateWordTimings(chunk, segment.durationMs);
        for (const word of words) {
          wordTimings.push({
            word: word.word,
            startMs: Math.min(finalDurationMs, cursorMs + word.startMs),
            endMs: Math.min(finalDurationMs, cursorMs + word.endMs),
          });
        }
        cursorMs += segment.durationMs;
      });

      return {
        audio,
        format: "mp3",
        durationMs: finalDurationMs,
        wordTimings: wordTimings.filter((word) => word.endMs > word.startMs),
        providerId: this.id,
        voice: request.voice || GOOGLE_TRANSLATE_VOICE,
      };
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  }
}
