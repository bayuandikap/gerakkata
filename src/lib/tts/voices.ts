/**
 * Indonesian voices actually offered by the configured free providers.
 * Edge's voice list endpoint returns exactly Gadis and Ardi for id-ID.
 * Google Translate's Indonesian voice is a single generic voice, exposed as
 * a distinct selectable voice so rendering can route to that provider.
 */
export const GOOGLE_TRANSLATE_VOICE = "id-ID-GoogleTranslate";

export const VOICE_IDS = [
  "id-ID-GadisNeural",
  "id-ID-ArdiNeural",
  GOOGLE_TRANSLATE_VOICE,
] as const;

export type VoiceId = (typeof VOICE_IDS)[number];

export interface VoiceOption {
  id: VoiceId;
  label: string;
  provider: "edge-tts" | "google-translate";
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
];

export const DEFAULT_VOICE: VoiceId = "id-ID-GadisNeural";

export function isKnownVoice(id: string): id is VoiceId {
  return (VOICE_IDS as readonly string[]).includes(id);
}

export function isGoogleTranslateVoice(id: string | undefined | null): boolean {
  return id === GOOGLE_TRANSLATE_VOICE;
}

export function voiceLabel(id: string): string {
  return VOICE_OPTIONS.find((voice) => voice.id === id)?.label ?? id;
}
