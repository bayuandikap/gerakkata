import type { AspectRatio, Language, SfxCue, TemplateId, ThemeId, Tone } from "./schema";
import { toneMeta } from "./tone";

/** Cliché phrases that must not appear in generated narration or on-screen text. */
export const BANNED_PHRASES = [
  "Di era digital ini",
  "Mari kita bahas",
  "Tidak hanya itu",
  "Dengan demikian",
  "Kesimpulannya",
  "Pada akhirnya",
  "Game changer",
] as const;

/** Return any banned cliché phrases found in the text (case-insensitive). */
export function findBannedPhrases(text: string): string[] {
  const normalized = text.toLowerCase().replace(/\s+/g, " ");
  return BANNED_PHRASES.filter((phrase) => normalized.includes(phrase.toLowerCase()));
}

const BANNED_LIST_TEXT = BANNED_PHRASES.map((phrase) => `"${phrase}"`).join(", ");

const TEMPLATE_CATALOG = `Template catalog (exact fields):
1. title-hook: onScreenText { headline (max 80), subheadline? (max 120) }, visualParams { theme, layout: "center"|"left" }
2. bullet-list: onScreenText { headline (max 80), items: 2..5 strings (max 60 each) }, visualParams { theme }
3. big-number: onScreenText { headline (max 80), number (max 16), caption? (max 80) }, visualParams { theme }
4. comparison: onScreenText { headline, leftLabel, rightLabel, leftPoints: 1..3, rightPoints: 1..3 }, visualParams { theme }
5. timeline: onScreenText { headline, steps: 2..5 strings (max 60 each) }, visualParams { theme }
6. quote: onScreenText { quote (max 160), author? (max 60) }, visualParams { theme }
7. outro: onScreenText { headline, cta (max 80) }, visualParams { theme }

Every scene also has image { query (2-6 English keywords, max 100) }.`;

const IMAGE_QUERY_RULES = `Image query rules:
- Every scene MUST include "image": { "query": "..." }.
- Write image.query as 2-6 concrete English keywords describing a real photograph or illustration of that scene's specific topic (for example "coffee beans brewing", "air conditioner remote", "electricity meter").
- Vary image.query across scenes so adjacent scenes do not reuse the same visual.
- Avoid abstract words, text, typography, logos, brand names, and famous people; prefer objects, places, actions, and everyday situations that a free stock/encyclopedia image search can find.
- image.query is always English even when the narration and on-screen text are Indonesian.`;

const NATURAL_LANGUAGE_RULES = `Natural spoken-language rules:
- Write narration the way people actually talk, so a TTS voice reads it smoothly. For "id", use everyday Bahasa Indonesia (not translated-sounding or bureaucratic prose); for "en", use natural conversational English.
- Use short sentences (roughly 4-14 words), one idea per sentence, and punctuation that gives natural pauses.
- Vary sentence openings across scenes; do not reuse the same opening formula.
- Follow the requested tone strictly: santai (friendly, uses "kamu"), edukatif (patient, concrete, uses "kamu"), promosi (light call to action, concrete benefit, no hard-sell), or formal (polite, uses "Anda", still spoken and clear).
- NEVER use these cliché phrases or close variants (case-insensitive): ${BANNED_LIST_TEXT}.
- Do NOT invent facts, statistics, studies, surveys, quotes, names, sources, or numbers that are not present in the user's idea/script. If the idea has no numbers, do not add any. For big-number, use only a value stated in the idea or a short concrete label; never fabricate a statistic.
- For quote, do not attribute an invented quote to a real person or source; write an original line or leave author out/use "GerakKata".
- On-screen text is a short summary or keyword for the viewer, NOT a copy of the narration sentence. Never repeat the narration verbatim on screen.`;

export interface StoryboardRequest {
  inputText: string;
  language: Language;
  durationSec: 30 | 60 | 90;
  aspectRatio: AspectRatio;
  style: ThemeId;
  tone?: Tone;
}

export const SYSTEM_INSTRUCTION = `You are a motion-graphics storyboard planner for GerakKata.
You ONLY choose from the approved template catalog and fill its exact fields.
You NEVER write HTML, CSS, JavaScript, file paths, or raw markup.
Output ONLY one valid JSON object matching the requested schema, with no markdown fences and no commentary.
All on-screen text and narration must be in the requested language (Bahasa Indonesia by default).

${TEMPLATE_CATALOG}

Rules:
- version is always "1".
- Top-level "language" must be exactly "id" for Bahasa Indonesia or "en" for English, matching the requested language. Never use language names or other codes.
- Top-level "aspectRatio" and "style" must match the requested values.
- Scene ids are sequential: "scene-1", "scene-2", ...
- Every scene has narration (8..700 chars, spoken aloud), templateId, onScreenText, visualParams, sfxCue, image { query }.
- sfxCue must be one of: "none", "pop", "whoosh", "ding", "impact", "transition".
- visualParams.theme must equal the requested style for every scene.

${IMAGE_QUERY_RULES}
- Keep on-screen text short and legible for vertical 9:16 social video (TikTok/Reels safe area).
- narration should be natural spoken language with the word count given in the request so the total runtime matches the target duration. Do NOT include the exact duration in JSON.
- First scene should be title-hook; last scene should be outro. Vary the middle templates.

${NATURAL_LANGUAGE_RULES}

Output JSON shape:
{
  "version": "1",
  "title": "...",
  "language": "id",
  "aspectRatio": "9:16",
  "style": "clean",
  "scenes": [ ... ]
}`;

export const SCENE_SYSTEM_INSTRUCTION = `You are a single-scene script editor for GerakKata.
You rewrite ONLY one scene of an existing storyboard, keeping its exact template and tone.
You NEVER write HTML, CSS, JavaScript, file paths, or raw markup.
Output ONLY one valid JSON object for that one scene, with no markdown fences and no commentary.
All on-screen text and narration must be in the requested language (Bahasa Indonesia by default).

${TEMPLATE_CATALOG}

Rules:
- Keep the requested templateId unchanged.
- Output shape: { "templateId": "...", "narration": "...", "onScreenText": { ...fields for that template... }, "visualParams": { "theme": "...", "layout"?: ... }, "sfxCue": "...", "image": { "query": "..." } }.
- narration must be 8..700 chars, spoken aloud, and match the requested tone and rough word budget for one scene.
- sfxCue must be one of: "none", "pop", "whoosh", "ding", "impact", "transition".
- visualParams.theme must equal the requested style; title-hook may include layout "center" or "left".
- onScreenText must use ONLY the exact keys allowed for the requested template.

${IMAGE_QUERY_RULES}

${NATURAL_LANGUAGE_RULES}`;

export interface SceneCountRange {
  min: number;
  max: number;
  target: number;
}

export function sceneCountForDuration(durationSec: 30 | 60 | 90): SceneCountRange {
  if (durationSec === 30) return { min: 4, max: 5, target: 4 };
  if (durationSec === 90) return { min: 9, max: 12, target: 10 };
  return { min: 6, max: 9, target: 7 };
}

export interface NarrationGuidance extends SceneCountRange {
  wordsMin: number;
  wordsMax: number;
  secondsMin: number;
  secondsMax: number;
}

/**
 * Edge TTS Indonesian at +0% speaks roughly 2 words per second, so the per-scene
 * word budget is derived from the requested total duration and target scene count.
 */
export function narrationGuidance(durationSec: 30 | 60 | 90): NarrationGuidance {
  const range = sceneCountForDuration(durationSec);
  const avgSec = durationSec / range.target;
  const words = Math.round(avgSec * 2);
  return {
    ...range,
    wordsMin: Math.max(6, words - 2),
    wordsMax: words + 2,
    secondsMin: Math.max(3, Math.round((avgSec - 1.5) * 10) / 10),
    secondsMax: Math.round((avgSec + 1) * 10) / 10,
  };
}

export function buildUserPrompt(request: StoryboardRequest, feedback?: string): string {
  const guidance = narrationGuidance(request.durationSec);
  const languageName = request.language === "id" ? "Bahasa Indonesia" : "English";
  const tone = toneMeta(request.tone);
  const base = [
    `Ide atau skrip: ${request.inputText.trim()}`,
    `Bahasa: ${languageName} (kode JSON: "${request.language}")`,
    `Field "language" wajib berisi "${request.language}": gunakan "id" untuk Bahasa Indonesia atau "en" untuk English. Jangan menulis nama bahasa atau kode lain.`,
    `Target durasi: ${request.durationSec} detik (durasi final mengikuti panjang audio TTS nyata).`,
    `Rasio: ${request.aspectRatio}`,
    `Tema visual: ${request.style}`,
    `Tone: ${tone.label} — ${tone.instruction}`,
    `Gaya bahasa: Bahasa Indonesia lisan sehari-hari, kalimat pendek, pembuka bervariasi, dan hindari frasa klise: ${BANNED_LIST_TEXT}.`,
    `Jangan mengarang fakta, statistik, studi, kutipan, nama, sumber, atau angka yang tidak ada di ide/skrip. Teks di layar adalah ringkasan singkat, bukan salinan narasi.`,
    `Jumlah scene: ${guidance.min} sampai ${guidance.max} (utamakan ${guidance.target}).`,
    `Panjang narasi tiap scene: sekitar ${guidance.wordsMin}-${guidance.wordsMax} kata (${guidance.secondsMin}-${guidance.secondsMax} detik ucapan) agar total durasi mendekati ${request.durationSec} detik.`,
    `Buat storyboard JSON yang valid. Jangan menyertakan teks di luar JSON.`,
  ].join("\n");

  return feedback ? `${base}\n\nPerbaikan wajib dari validasi sebelumnya:\n${feedback}\n\nKeluarkan ulang seluruh JSON yang sudah benar.` : base;
}

export interface SceneRegenerateRequest {
  inputText: string;
  title: string;
  language: Language;
  durationSec: 30 | 60 | 90;
  style: ThemeId;
  tone?: Tone;
  templateId: TemplateId;
  /** 1-based position in the storyboard, used only for context and the word budget. */
  sceneIndex: number;
  sceneCount: number;
  narration: string;
  onScreenText: unknown;
  visualParams: unknown;
  sfxCue: SfxCue;
  image?: unknown;
}

export function sceneWordBudget(request: Pick<SceneRegenerateRequest, "durationSec" | "sceneCount">): {
  wordsMin: number;
  wordsMax: number;
} {
  const sceneSec = request.durationSec / Math.max(1, request.sceneCount);
  const words = Math.max(8, Math.round(sceneSec * 2));
  return { wordsMin: Math.max(6, words - 2), wordsMax: words + 3 };
}

export function buildSceneRegeneratePrompt(request: SceneRegenerateRequest, feedback?: string): string {
  const tone = toneMeta(request.tone);
  const languageName = request.language === "id" ? "Bahasa Indonesia" : "English";
  const budget = sceneWordBudget(request);
  const base = [
    `Tulis ulang HANYA scene ${request.sceneIndex} dari ${request.sceneCount}.`,
    `Template tetap: ${request.templateId} (jangan ganti template).`,
    `Judul proyek: ${request.title}`,
    `Ide atau skrip asli: ${request.inputText.trim()}`,
    `Bahasa: ${languageName} (kode JSON: "${request.language}")`,
    `Field "language" wajib berisi "${request.language}": gunakan "id" untuk Bahasa Indonesia atau "en" untuk English.`,
    `Tema visual: ${request.style}. visualParams.theme wajib "${request.style}".`,
    `Tone: ${tone.label} — ${tone.instruction}`,
    `Gaya bahasa: Bahasa Indonesia lisan sehari-hari, kalimat pendek, pembuka bervariasi, dan hindari frasa klise: ${BANNED_LIST_TEXT}.`,
    `Jangan mengarang fakta, statistik, studi, kutipan, nama, sumber, atau angka yang tidak ada di ide/skrip. Teks di layar adalah ringkasan singkat, bukan salinan narasi.`,
    `Panjang narasi scene ini sekitar ${budget.wordsMin}-${budget.wordsMax} kata agar durasi seimbang.`,
    `Scene saat ini (gunakan sebagai konteks, jangan menyalin mentah-mentah): ${JSON.stringify({
      templateId: request.templateId,
      narration: request.narration,
      onScreenText: request.onScreenText,
      visualParams: request.visualParams,
      sfxCue: request.sfxCue,
      image: request.image,
    })}`,
    `Wajib sertakan field "image": { "query": "..." } berisi 2-6 kata kunci bahasa Inggris yang konkret tentang topik visual scene ini (bukan teks di layar).`,
    `Keluarkan hanya satu objek JSON scene yang valid tanpa teks lain.`,
  ].join("\n");
  return feedback ? `${base}\n\nPerbaikan wajib dari validasi sebelumnya:\n${feedback}\n\nKeluarkan ulang objek JSON scene yang sudah benar.` : base;
}
