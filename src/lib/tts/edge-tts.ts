import { EdgeTTS } from "node-edge-tts";
import { probeDurationMs } from "../media/ffmpeg";
import { normalizeWordTimings, type WordTiming } from "../media/timing";
import { formatEdgePitch, formatEdgeRate } from "../media/voice-settings";
import type { TTSProvider, TTSRequest, TTSResult } from "./provider";
import { DEFAULT_VOICE } from "./voices";

export const DEFAULT_EDGE_VOICE = DEFAULT_VOICE;
export const DEFAULT_EDGE_RATE = "+0%";
export const DEFAULT_EDGE_PITCH = "+0Hz";

/**
 * Free (unofficial) Microsoft Edge online TTS. Requires internet access.
 * Word boundaries come from the service's WordBoundary events (milliseconds).
 */
export class EdgeTTSProvider implements TTSProvider {
  readonly id = "edge-tts";

  async synthesize(request: TTSRequest): Promise<TTSResult> {
    const voice = request.voice || DEFAULT_EDGE_VOICE;
    const lang = request.language || voice.split("-").slice(0, 2).join("-");
    const tts = new EdgeTTS({
      voice,
      lang,
      rate: formatEdgeRate(request.ratePercent ?? 0),
      pitch: formatEdgePitch(request.pitchHz ?? 0),
      saveSubtitles: true,
      timeout: 20000,
    });

    const chunks: Buffer[] = [];
    const rawWords: WordTiming[] = [];
    for await (const chunk of tts.streamAudio(request.text)) {
      if (Buffer.isBuffer(chunk)) {
        chunks.push(chunk);
      } else if (
        typeof chunk === "object" &&
        chunk !== null &&
        "part" in chunk &&
        "start" in chunk &&
        "end" in chunk
      ) {
        const sub = chunk as { part: string; start: number; end: number };
        rawWords.push({ word: sub.part, startMs: sub.start, endMs: sub.end });
      }
    }

    if (chunks.length === 0) {
      throw new Error("edge-tts returned no audio data");
    }

    const audio = Buffer.concat(chunks);
    // Duration is measured from the real MP3 so scene lengths match the audio.
    const { writeFile, mkdtemp, rm } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const tempDir = await mkdtemp(join(tmpdir(), "gerakkata-edge-"));
    const tempFile = join(tempDir, "probe.mp3");
    try {
      await writeFile(tempFile, audio);
      const durationMs = await probeDurationMs(tempFile);
      return {
        audio,
        format: "mp3",
        durationMs,
        wordTimings: normalizeWordTimings(rawWords, durationMs, request.text),
        providerId: this.id,
        voice,
      };
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  }
}
