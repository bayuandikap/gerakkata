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
import { GeminiTtsProvider } from "../../../../lib/tts/gemini-tts";
import { isGeminiTtsVoice } from "../../../../lib/tts/voices";
import { VoiceSchema } from "../../../../lib/storyboard/project";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const SAMPLE_TEXT = "Halo! Ini contoh suara Bahasa Indonesia yang jelas dan alami.";
export const SAMPLE_TEXT_CASUAL =
  "Eh, kamu udah coba bikin kopi tubruk sendiri belum? Gampang banget, lho. Cukup seduh kopi sama air panas, terus aduk deh.";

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
    const ttsRequest = {
      text: isGeminiTtsVoice(body.voice) ? SAMPLE_TEXT_CASUAL : SAMPLE_TEXT,
      voice: body.voice,
      language: "id",
      ratePercent: speech.speechRate,
      pitchHz: speech.speechPitch,
    };
    // Audition the Gemini voice directly so a missing key shows a clear error
    // instead of silently playing the Edge fallback used during renders.
    const result = isGeminiTtsVoice(body.voice)
      ? await new GeminiTtsProvider().synthesize(ttsRequest)
      : await synthesizeWithFallback(ttsRequest, preferred);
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
    if (message.includes("GEMINI_API_KEY")) {
      return NextResponse.json(
        { error: "GEMINI_API_KEY belum diatur di server. Simpan kunci Gemini agar suara Santai Jakarta bisa dipakai." },
        { status: 503 },
      );
    }
    if (message.includes("TTS") || message.includes("audio") || message.includes("fetch")) {
      return NextResponse.json(
        { error: `Contoh suara gagal dibuat. Periksa koneksi internet lalu coba lagi. (${message})` },
        { status: 502 },
      );
    }
    return apiError(error, 400);
  }
}
