import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { adjustVoiceAudio, probeDurationMs } from "../media/ffmpeg";
import { estimateWordTimings } from "../media/timing";
import type { TTSProvider, TTSRequest, TTSResult } from "./provider";
import {
  GEMINI_BALI_VOICE,
  GEMINI_BANDUNG_VOICE,
  GEMINI_CASUAL_VOICE,
  GEMINI_MAKASSAR_VOICE,
  GEMINI_MALANG_VOICE,
  GEMINI_MEDAN_VOICE,
  GEMINI_SEMARANG_VOICE,
  GEMINI_SURABAYA_VOICE,
} from "./voices";

/** Gemini free-tier TTS model used for the casual Jakarta voice. */
export const DEFAULT_GEMINI_TTS_MODEL = "gemini-3.8-flash-lite-tts";
export const GEMINI_TTS_VOICE_NAME = "Kore";
const GEMINI_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";

/** Style prompt for everyday Jakarta talk, not formal news reading. */
export const GEMINI_CASUAL_STYLE =
  "Casual, cheerful Jakarta tone, like talking with a close friend. Relaxed, friendly, and lively everyday Indonesian speech, not formal news reading.";

export const GEMINI_REGIONAL_STYLES: Record<string, string> = {
  [GEMINI_CASUAL_VOICE]: GEMINI_CASUAL_STYLE,
  [GEMINI_SURABAYA_VOICE]: "Casual Surabaya tone, faster and direct, like talking with a close friend.",
  [GEMINI_MALANG_VOICE]: "Casual Malang tone, relaxed and direct, like talking with a close friend.",
  [GEMINI_BANDUNG_VOICE]: "Casual Bandung tone, soft Sundanese flavor, like talking with a close friend.",
  [GEMINI_SEMARANG_VOICE]: "Casual Semarang tone, calm Central Java style, like talking with a close friend.",
  [GEMINI_MEDAN_VOICE]: "Casual Medan tone, fast and energetic, like talking with a close friend.",
  [GEMINI_MAKASSAR_VOICE]: "Casual Makassar tone, firm and friendly, like talking with a close friend.",
  [GEMINI_BALI_VOICE]: "Casual Bali tone, relaxed and friendly, like talking with a close friend.",
};

export function geminiStyleForVoice(voice: string | undefined): string {
  if (voice && Object.prototype.hasOwnProperty.call(GEMINI_REGIONAL_STYLES, voice)) {
    return GEMINI_REGIONAL_STYLES[voice];
  }
  return GEMINI_CASUAL_STYLE;
}

/** Wrap headerless 16-bit little-endian mono PCM in a WAV container. */
export function wrapPcmAsWav(pcm: Buffer, sampleRate = 24000, channels = 1): Buffer {
  const bitsPerSample = 16;
  const byteRate = sampleRate * channels * (bitsPerSample / 8);
  const blockAlign = channels * (bitsPerSample / 8);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

function parsePcmFormat(mimeType: string | undefined): { sampleRate: number; channels: number } {
  const rate = /rate=(\d+)/i.exec(mimeType ?? "")?.[1];
  const channels = /channels=(\d+)/i.exec(mimeType ?? "")?.[1];
  return {
    sampleRate: rate ? Number.parseInt(rate, 10) : 24000,
    channels: channels ? Number.parseInt(channels, 10) : 1,
  };
}

interface GeminiInlineAudio {
  inlineData?: { mimeType?: string; data?: string };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Gemini TTS provider with a casual Jakarta style prompt. Needs GEMINI_API_KEY
 * (free tier). Audio comes back as WAV (or headerless PCM) and is converted to
 * MP3 with FFmpeg so the rest of the render pipeline stays the same. Gemini
 * does not return word boundaries, so word timings are estimated from the
 * real clip duration.
 *
 * Free tier is rate-limited; retry a few times on 429/5xx with backoff.
 */
export class GeminiTtsProvider implements TTSProvider {
  readonly id = "gemini-tts";

  async synthesize(request: TTSRequest): Promise<TTSResult> {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY is not set. Add it to .env or project settings to use the Gemini voice.");
    }
    const model = process.env.GEMINI_TTS_MODEL?.trim() || DEFAULT_GEMINI_TTS_MODEL;
    const url = `${GEMINI_ENDPOINT}/${encodeURIComponent(model)}:generateContent`;
    const body = {
      contents: [
        {
          role: "user",
          parts: [
            {
              text: request.text,
              speech_metadata: { style: geminiStyleForVoice(request.voice) },
            },
          ],
        },
      ],
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: { voiceConfig: { voice: GEMINI_TTS_VOICE_NAME } },
      },
    };

    let response: Response | null = null;
    let lastDetail = "";
    for (let attempt = 0; attempt < 4; attempt += 1) {
      response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(90_000),
      });
      if (response.ok) break;
      lastDetail = (await response.text()).slice(0, 400);
      const retryable = response.status === 429 || response.status >= 500;
      if (!retryable || attempt === 3) {
        throw new Error(`Gemini TTS API error ${response.status}: ${lastDetail}`);
      }
      await sleep(1500 * (attempt + 1));
    }
    if (!response || !response.ok) {
      throw new Error(`Gemini TTS API error ${response?.status ?? 0}: ${lastDetail}`);
    }

    const payload = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: GeminiInlineAudio[] } }>;
      promptFeedback?: { blockReason?: string };
    };
    if (payload.promptFeedback?.blockReason) {
      throw new Error(`Gemini TTS blocked the request: ${payload.promptFeedback.blockReason}`);
    }
    const part = payload.candidates?.[0]?.content?.parts?.find((item) => item.inlineData?.data);
    if (!part?.inlineData?.data) throw new Error("Gemini TTS returned no audio data");
    const raw = Buffer.from(part.inlineData.data, "base64");
    if (raw.length < 512) throw new Error("Gemini TTS returned empty audio");

    const mimeType = part.inlineData.mimeType ?? "";
    const isWav = raw.subarray(0, 4).toString("ascii") === "RIFF";
    const tempDir = await mkdtemp(join(tmpdir(), "gerakkata-gemini-tts-"));
    try {
      const rawPath = join(tempDir, "raw.wav");
      if (isWav) {
        await writeFile(rawPath, raw);
      } else {
        const pcm = parsePcmFormat(mimeType);
        await writeFile(rawPath, wrapPcmAsWav(raw, pcm.sampleRate, pcm.channels));
      }
      const mp3Path = join(tempDir, "voice.mp3");
      await adjustVoiceAudio(rawPath, mp3Path, {
        ratePercent: request.ratePercent,
        pitchHz: request.pitchHz,
      });
      const durationMs = await probeDurationMs(mp3Path);
      const audio = await readFile(mp3Path);
      return {
        audio,
        format: "mp3",
        durationMs,
        wordTimings: estimateWordTimings(request.text, durationMs),
        providerId: this.id,
        voice: request.voice || GEMINI_CASUAL_VOICE,
      };
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  }
}
