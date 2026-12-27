import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "../../../../lib/api/errors";
import {
  clampSpeechSettings,
  MAX_SPEECH_PITCH,
  MAX_SPEECH_RATE,
  MIN_SPEECH_PITCH,
  MIN_SPEECH_RATE,
} from "../../../../lib/media/voice-settings";
import { synthesizeWithFallback, type TTSProviderName } from "../../../../lib/tts";
import { VoiceSchema } from "../../../../lib/storyboard/project";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const SAMPLE_TEXT = "Halo! Ini contoh suara Bahasa Indonesia yang jelas dan alami.";

const SampleSchema = z
  .object({
    voice: VoiceSchema.default("id-ID-GadisNeural"),
    ratePercent: z.number().min(MIN_SPEECH_RATE).max(MAX_SPEECH_RATE).optional(),
    pitchHz: z.number().min(MIN_SPEECH_PITCH).max(MAX_SPEECH_PITCH).optional(),
  })
  .strict();

/** Synthesize a short voice sample so the user can audition each offered voice. */
export async function POST(request: Request) {
  try {
    let raw: unknown = {};
    try {
      raw = await request.json();
    } catch {
      raw = {};
    }
    const body = SampleSchema.parse(raw);
    const speech = clampSpeechSettings({
      speechRate: body.ratePercent,
      speechPitch: body.pitchHz,
    });
    const preferred = (process.env.TTS_PROVIDER ?? "auto") as TTSProviderName;
    const result = await synthesizeWithFallback(
      {
        text: SAMPLE_TEXT,
        voice: body.voice,
        language: "id",
        ratePercent: speech.speechRate,
        pitchHz: speech.speechPitch,
      },
      preferred,
    );
    return new NextResponse(new Uint8Array(result.audio), {
      status: 200,
      headers: {
        "Content-Type": "audio/mpeg",
        "Content-Length": String(result.audio.length),
        "Cache-Control": "no-store",
        "X-TTS-Provider": result.providerId,
        "X-TTS-Duration-Ms": String(result.durationMs),
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("TTS") || message.includes("audio") || message.includes("fetch")) {
      return NextResponse.json(
        { error: `Contoh suara gagal dibuat. Periksa koneksi internet lalu coba lagi. (${message})` },
        { status: 502 },
      );
    }
    return apiError(error, 400);
  }
}
