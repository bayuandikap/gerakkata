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
- Scene ids are sequential: "scene-1", "scene-2", ...
- Every scene has narration (8..700 chars, spoken aloud), templateId, onScreenText, visualParams, sfxCue.
- sfxCue must be one of: "none", "pop", "whoosh", "ding", "impact", "transition".
- visualParams.theme must equal the requested style for every scene.
- Keep on-screen text short and legible for vertical 9:16 social video (TikTok/Reels safe area).
- narration should be natural spoken language, about 10-18 words per scene (roughly 5-8 seconds of speech). Do NOT include the exact duration in JSON.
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

function sceneCountForDuration(durationSec: 30 | 60 | 90): { min: number; max: number; target: number } {
  if (durationSec === 30) return { min: 4, max: 5, target: 4 };
  if (durationSec === 90) return { min: 9, max: 12, target: 10 };
  return { min: 6, max: 9, target: 7 };
}

export function buildUserPrompt(request: StoryboardRequest, feedback?: string): string {
  const guidance = sceneCountForDuration(request.durationSec);
  const base = [
    `Ide atau skrip: ${request.inputText.trim()}`,
    `Bahasa: ${request.language === "id" ? "Bahasa Indonesia" : "English"}`,
    `Target durasi: ${request.durationSec} detik (durasi final mengikuti panjang audio TTS nyata).`,
    `Rasio: ${request.aspectRatio}`,
    `Tema visual: ${request.style}`,
    `Jumlah scene: ${guidance.min} sampai ${guidance.max} (target ${guidance.target}).`,
    `Buat storyboard JSON yang valid. Jangan menyertakan teks di luar JSON.`,
  ].join("\n");

  return feedback ? `${base}\n\nPerbaikan wajib dari validasi sebelumnya:\n${feedback}\n\nKeluarkan ulang seluruh JSON yang sudah benar.` : base;
}
