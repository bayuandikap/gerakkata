/**
 * Indonesian voices actually offered by the configured providers.
 * Edge's voice list endpoint returns exactly Gadis and Ardi for id-ID.
 * Google Translate's Indonesian voice is a single generic voice, exposed as
 * a distinct selectable voice so rendering can route to that provider.
 * Gemini TTS is exposed as a casual Jakarta voice with a style prompt; it
 * needs GEMINI_API_KEY and falls back to Edge on render when unavailable.
 */
export const GOOGLE_TRANSLATE_VOICE = "id-ID-GoogleTranslate";
export const GEMINI_CASUAL_VOICE = "id-ID-SantaiGemini";
export const GEMINI_SURABAYA_VOICE = "id-ID-SantaiSurabaya";
export const GEMINI_MALANG_VOICE = "id-ID-SantaiMalang";
export const GEMINI_BANDUNG_VOICE = "id-ID-SantaiBandung";
export const GEMINI_SEMARANG_VOICE = "id-ID-SantaiSemarang";
export const GEMINI_MEDAN_VOICE = "id-ID-SantaiMedan";
export const GEMINI_MAKASSAR_VOICE = "id-ID-SantaiMakassar";
export const GEMINI_BALI_VOICE = "id-ID-SantaiBali";

export const VOICE_IDS = [
  "id-ID-GadisNeural",
  "id-ID-ArdiNeural",
  GOOGLE_TRANSLATE_VOICE,
  GEMINI_CASUAL_VOICE,
  GEMINI_SURABAYA_VOICE,
  GEMINI_MALANG_VOICE,
  GEMINI_BANDUNG_VOICE,
  GEMINI_SEMARANG_VOICE,
  GEMINI_MEDAN_VOICE,
  GEMINI_MAKASSAR_VOICE,
  GEMINI_BALI_VOICE,
] as const;

export type VoiceId = (typeof VOICE_IDS)[number];

export interface VoiceOption {
  id: VoiceId;
  label: string;
  provider: "edge-tts" | "google-translate" | "gemini-tts";
  description: string;
  gender: "female" | "male";
}

export const VOICE_OPTIONS: VoiceOption[] = [
  {
    id: "id-ID-GadisNeural",
    label: "Gadis (perempuan)",
    provider: "edge-tts",
    description: "Microsoft Edge Neural · suara perempuan",
    gender: "female",
  },
  {
    id: "id-ID-ArdiNeural",
    label: "Ardi (laki-laki)",
    provider: "edge-tts",
    description: "Microsoft Edge Neural · suara laki-laki",
    gender: "male",
  },
  {
    id: GOOGLE_TRANSLATE_VOICE,
    label: "Google Translate (perempuan)",
    provider: "google-translate",
    description: "Google Translate TTS · suara perempuan",
    gender: "female",
  },
  {
    id: GEMINI_CASUAL_VOICE,
    label: "Santai Jakarta (Gemini, perempuan)",
    provider: "gemini-tts",
    description: "Gemini TTS · ngobrol santai khas Jakarta, butuh GEMINI_API_KEY (kuota gratis)",
    gender: "female",
  },
  {
    id: GEMINI_SURABAYA_VOICE,
    label: "Santai Surabaya (Gemini, perempuan)",
    provider: "gemini-tts",
    description: "Gemini TTS · ngobrol santai khas Surabaya, butuh GEMINI_API_KEY (kuota gratis)",
    gender: "female",
  },
  {
    id: GEMINI_MALANG_VOICE,
    label: "Santai Malang (Gemini, perempuan)",
    provider: "gemini-tts",
    description: "Gemini TTS · ngobrol santai khas Malang, butuh GEMINI_API_KEY (kuota gratis)",
    gender: "female",
  },
  {
    id: GEMINI_BANDUNG_VOICE,
    label: "Santai Bandung (Gemini, perempuan)",
    provider: "gemini-tts",
    description: "Gemini TTS · ngobrol santai khas Bandung, butuh GEMINI_API_KEY (kuota gratis)",
    gender: "female",
  },
  {
    id: GEMINI_SEMARANG_VOICE,
    label: "Santai Semarang (Gemini, perempuan)",
    provider: "gemini-tts",
    description: "Gemini TTS · ngobrol santai khas Semarang, butuh GEMINI_API_KEY (kuota gratis)",
    gender: "female",
  },
  {
    id: GEMINI_MEDAN_VOICE,
    label: "Santai Medan (Gemini, perempuan)",
    provider: "gemini-tts",
    description: "Gemini TTS · ngobrol santai khas Medan, butuh GEMINI_API_KEY (kuota gratis)",
    gender: "female",
  },
  {
    id: GEMINI_MAKASSAR_VOICE,
    label: "Santai Makassar (Gemini, perempuan)",
    provider: "gemini-tts",
    description: "Gemini TTS · ngobrol santai khas Makassar, butuh GEMINI_API_KEY (kuota gratis)",
    gender: "female",
  },
  {
    id: GEMINI_BALI_VOICE,
    label: "Santai Bali (Gemini, perempuan)",
    provider: "gemini-tts",
    description: "Gemini TTS · ngobrol santai khas Bali, butuh GEMINI_API_KEY (kuota gratis)",
    gender: "female",
  },
];

export const DEFAULT_VOICE: VoiceId = "id-ID-GadisNeural";

export function isKnownVoice(id: string): id is VoiceId {
  return (VOICE_IDS as readonly string[]).includes(id);
}

export function isGoogleTranslateVoice(id: string | undefined | null): boolean {
  return id === GOOGLE_TRANSLATE_VOICE;
}

export const GEMINI_VOICE_IDS = [
  GEMINI_CASUAL_VOICE,
  GEMINI_SURABAYA_VOICE,
  GEMINI_MALANG_VOICE,
  GEMINI_BANDUNG_VOICE,
  GEMINI_SEMARANG_VOICE,
  GEMINI_MEDAN_VOICE,
  GEMINI_MAKASSAR_VOICE,
  GEMINI_BALI_VOICE,
] as const;

export function isGeminiTtsVoice(id: string | undefined | null): boolean {
  return typeof id === "string" && (GEMINI_VOICE_IDS as readonly string[]).includes(id);
}

export function voiceLabel(id: string): string {
  return VOICE_OPTIONS.find((voice) => voice.id === id)?.label ?? id;
}

export function voiceDescription(id: string): string {
  return VOICE_OPTIONS.find((voice) => voice.id === id)?.description ?? "";
}
