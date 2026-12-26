import type { AspectRatio, Language, ThemeId } from "./schema";

export interface StoryboardRequest {
  inputText: string;
  language: Language;
  durationSec: 30 | 60 | 90;
  aspectRatio: AspectRatio;
  style: ThemeId;
}

export const SYSTEM_INSTRUCTION = `You are a motion-graphics storyboard planner for GerakKata.
You ONLY choose from the approved template catalog and fill its exact fields.
You NEVER write HTML, CSS, JavaScript, file paths, or raw markup.
Output ONLY one valid JSON object matching the requested schema, with no markdown fences and no commentary.
All on-screen text and narration must be in the requested language (Bahasa Indonesia by default).

Template catalog (exact fields):
1. title-hook: onScreenText { headline (max 80), subheadline? (max 120) }, visualParams { theme, layout: "center"|"left" }
2. bullet-list: onScreenText { headline (max 80), items: 2..5 strings (max 60 each) }, visualParams { theme }
3. big-number: onScreenText { headline (max 80), number (max 16), caption? (max 80) }, visualParams { theme }
4. comparison: onScreenText { headline, leftLabel, rightLabel, leftPoints: 1..3, rightPoints: 1..3 }, visualParams { theme }
5. timeline: onScreenText { headline, steps: 2..5 strings (max 60 each) }, visualParams { theme }
6. quote: onScreenText { quote (max 160), author? (max 60) }, visualParams { theme }
7. outro: onScreenText { headline, cta (max 80) }, visualParams { theme }

Rules:
- version is always "1".
- Top-level "language" must be exactly "id" for Bahasa Indonesia or "en" for English, matching the requested language. Never use language names or other codes.
- Top-level "aspectRatio" and "style" must match the requested values.
- Scene ids are sequential: "scene-1", "scene-2", ...
- Every scene has narration (8..700 chars, spoken aloud), templateId, onScreenText, visualParams, sfxCue.
- sfxCue must be one of: "none", "pop", "whoosh", "ding", "impact", "transition".
- visualParams.theme must equal the requested style for every scene.
- Keep on-screen text short and legible for vertical 9:16 social video (TikTok/Reels safe area).
- narration should be natural spoken language with the word count given in the request so the total runtime matches the target duration. Do NOT include the exact duration in JSON.
- First scene should be title-hook; last scene should be outro. Vary the middle templates.

Output JSON shape:
{
  "version": "1",
  "title": "...",
  "language": "id",
  "aspectRatio": "9:16",
  "style": "clean",
  "scenes": [ ... ]
}`;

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
  const base = [
    `Ide atau skrip: ${request.inputText.trim()}`,
    `Bahasa: ${languageName} (kode JSON: "${request.language}")`,
    `Field "language" wajib berisi "${request.language}": gunakan "id" untuk Bahasa Indonesia atau "en" untuk English. Jangan menulis nama bahasa atau kode lain.`,
    `Target durasi: ${request.durationSec} detik (durasi final mengikuti panjang audio TTS nyata).`,
    `Rasio: ${request.aspectRatio}`,
    `Tema visual: ${request.style}`,
    `Jumlah scene: ${guidance.min} sampai ${guidance.max} (utamakan ${guidance.target}).`,
    `Panjang narasi tiap scene: sekitar ${guidance.wordsMin}-${guidance.wordsMax} kata (${guidance.secondsMin}-${guidance.secondsMax} detik ucapan) agar total durasi mendekati ${request.durationSec} detik.`,
    `Buat storyboard JSON yang valid. Jangan menyertakan teks di luar JSON.`,
  ].join("\n");

  return feedback ? `${base}\n\nPerbaikan wajib dari validasi sebelumnya:\n${feedback}\n\nKeluarkan ulang seluruh JSON yang sudah benar.` : base;
}
