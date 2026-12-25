import { EdgeTTSProvider } from "./edge-tts";
import type { TTSProvider, TTSRequest, TTSResult } from "./provider";
import { PiperTTSProvider } from "./piper";

export type TTSProviderName = "edge-tts" | "piper" | "auto";

export function getTTSProvider(name: TTSProviderName = "edge-tts"): TTSProvider {
  if (name === "piper") return new PiperTTSProvider();
  return new EdgeTTSProvider();
}

/** Default provider: edge-tts; optional offline fallback to Piper when configured. */
export async function synthesizeWithFallback(
  request: TTSRequest,
  preferred: TTSProviderName = "edge-tts",
): Promise<TTSResult> {
  if (preferred === "piper") return new PiperTTSProvider().synthesize(request);
  try {
    return await new EdgeTTSProvider().synthesize(request);
  } catch (error) {
    if (preferred === "auto" && process.env.PIPER_BIN && process.env.PIPER_MODEL) {
      return new PiperTTSProvider().synthesize(request);
    }
    throw error;
  }
}

export type { TTSProvider, TTSRequest, TTSResult } from "./provider";
