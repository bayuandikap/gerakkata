import { z } from "zod";

/** Project narration tone. Kept free of server-only imports so the client UI can use it. */
export const ToneSchema = z.enum(["santai", "edukatif", "promosi", "formal"]);
export type Tone = z.infer<typeof ToneSchema>;
export const DEFAULT_TONE: Tone = "santai";

export interface ToneMeta {
  id: Tone;
  label: string;
  description: string;
  instruction: string;
}

/** Tone presets for script generation and single-scene regeneration. */
export const TONE_META: Record<Tone, ToneMeta> = {
  santai: {
    id: "santai",
    label: "Santai",
    description: "Ngobrol akrab seperti ke teman, pakai kamu, kata santai (gak, udah, banget), kalimat pendek.",
    instruction:
      "Gaya santai: seperti ngobrol akrab dengan teman. Pakai kata ganti \"kamu\", bahasa sehari-hari seperti \"gak\", \"udah\", \"banget\", \"kayak\", \"gimana\", \"bikin\", dan partikel \"ya\", \"kan\", \"sih\", \"deh\" secukupnya agar terdengar lisan, kalimat pendek, dan tetap jelas. Jangan berlebihan. Hindari bahasa birokrasi atau istilah teknis yang tidak perlu.",
  },
  edukatif: {
    id: "edukatif",
    label: "Edukatif",
    description: "Menjelaskan dengan sabar, langkah jelas, tanpa menggurui.",
    instruction:
      "Gaya edukatif: jelaskan dengan sabar dan runtut memakai kalimat pendek, berikan contoh konkret yang hanya bersumber dari ide atau skrip pengguna. Pakai \"kamu\", jangan menggurui, dan jangan menambah fakta atau angka baru.",
  },
  promosi: {
    id: "promosi",
    label: "Promosi",
    description: "Ajakan ringan dengan manfaat konkret, tanpa hard-sell.",
    instruction:
      "Gaya promosi: sampaikan manfaat konkret dan ajakan ringan dengan bahasa lisan yang wajar. Hindari hard-sell, klaim berlebihan, janji hasil instan, dan angka atau testimoni karangan. Pakai \"kamu\" atau ajakan langsung yang sopan.",
  },
  formal: {
    id: "formal",
    label: "Formal",
    description: "Rapi dan sopan, pakai Anda, tetap enak didengar.",
    instruction:
      "Gaya formal: rapi, sopan, dan jelas untuk audiens umum. Pakai \"Anda\", kalimat pendek dan efektif, tanpa basa-basi berlebihan, tetapi tetap terdengar alami saat dibacakan (bukan bahasa dokumen).",
  },
};

export const TONE_OPTIONS: ToneMeta[] = [
  TONE_META.santai,
  TONE_META.edukatif,
  TONE_META.promosi,
  TONE_META.formal,
];

export function resolveTone(value: unknown): Tone {
  const parsed = ToneSchema.safeParse(value);
  return parsed.success ? parsed.data : DEFAULT_TONE;
}

export function toneMeta(value: unknown): ToneMeta {
  return TONE_META[resolveTone(value)];
}
