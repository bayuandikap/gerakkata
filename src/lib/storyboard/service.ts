import type { z } from "zod";
import type { LLMProvider } from "../llm/provider";
import {
  findBannedPhrases,
  narrationGuidance,
  type SceneRegenerateRequest,
  type StoryboardRequest,
} from "./prompt";
import { resolveStyleId } from "../styles/registry";
import { SceneSchema, StoryboardSchema, normalizeLanguage, type Scene, type Storyboard } from "./schema";

export interface GenerateStoryboardOptions {
  provider: LLMProvider;
  maxAttempts?: number;
}

export interface GenerateStoryboardResult {
  storyboard: Storyboard;
  attempts: number;
}

/** Remove optional markdown code fences around a JSON payload. */
export function extractJson(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1].trim() : trimmed;
}

function collectTextValues(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(collectTextValues);
  if (value && typeof value === "object") return Object.values(value as Record<string, unknown>).flatMap(collectTextValues);
  return [];
}

export function findStoryboardBannedPhrases(storyboard: Pick<Storyboard, "title" | "scenes">): string[] {
  const texts = [storyboard.title];
  for (const scene of storyboard.scenes) {
    texts.push(scene.narration, ...collectTextValues(scene.onScreenText));
  }
  return Array.from(new Set(texts.flatMap(findBannedPhrases)));
}

export function formatZodIssues(error: z.ZodError): string {
  return error.issues
    .slice(0, 8)
    .map((issue) => `${issue.path.map(String).join(".") || "(root)"}: ${issue.message}`)
    .join("; ");
}

/**
 * Accept "sceneId" as an alias for the strict scene "id" key returned by the
 * LLM, and drop the alias so per-scene Zod validation can pass.
 */
function normalizeSceneRecord(scene: unknown): unknown {
  if (scene === null || typeof scene !== "object" || Array.isArray(scene)) return scene;
  const { sceneId, ...rest } = scene as Record<string, unknown>;
  if (sceneId === undefined) return scene;
  return { ...rest, id: rest.id ?? sceneId };
}

/**
 * Normalize request-controlled top-level fields and scene id aliases returned
 * by the LLM before Zod validation, so language aliases, echoed metadata, or
 * "sceneId" keys never fail generation.
 */
export function normalizeStoryboardMetadata(json: unknown, request: StoryboardRequest): unknown {
  if (json === null || typeof json !== "object" || Array.isArray(json)) return json;
  const record = json as Record<string, unknown>;
  const style = resolveStyleId(request.style);
  const normalized: Record<string, unknown> = {
    ...record,
    language: normalizeLanguage(record.language, request.language),
    aspectRatio: request.aspectRatio,
    style,
  };
  if (Array.isArray(record.scenes)) {
    normalized.scenes = record.scenes.map(normalizeSceneRecord);
  }
  return normalized;
}

/** Approximate spoken runtime: edge-tts Indonesian at +0% is roughly 2 words/sec. */
export function estimateStoryboardDurationSec(storyboard: Pick<Storyboard, "scenes">): number {
  const GAP_SEC = 0.18;
  let seconds = 0;
  for (const scene of storyboard.scenes) {
    const words = scene.narration.trim().split(/\s+/).filter(Boolean).length;
    seconds += Math.max(1.5, words / 2) + GAP_SEC;
  }
  return Math.max(0, seconds - GAP_SEC);
}

/**
 * Call the LLM provider and validate its output with Zod. On invalid JSON,
 * schema failure, or narration far from the requested runtime, send concrete
 * feedback back to the provider and retry.
 */
export async function generateStoryboard(
  request: StoryboardRequest,
  options: GenerateStoryboardOptions,
): Promise<GenerateStoryboardResult> {
  const maxAttempts = Math.max(1, options.maxAttempts ?? 3);
  let feedback: string | undefined;
  let lastError = "No attempts made";

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const raw = await options.provider.generateStoryboard(request, { feedback });
    let json: unknown;
    try {
      json = JSON.parse(extractJson(raw));
    } catch (error) {
      lastError = `JSON parse error: ${(error as Error).message}`;
      feedback = `${lastError}. Return only one valid JSON object, no fences or extra text.`;
      continue;
    }

    const normalized = normalizeStoryboardMetadata(json, request);
    const parsed = StoryboardSchema.safeParse(normalized);
    if (!parsed.success) {
      lastError = `Schema validation failed: ${formatZodIssues(parsed.error)}`;
      feedback =
        `${lastError}. Fix every listed field; set "language" to "id" or "en" ` +
        `(requested "${request.language}"), "aspectRatio" to "${request.aspectRatio}", and "style" to "${request.style}". ` +
        `Every scene must use the key "id" (for example "scene-1"), not "sceneId". ` +
        `Return the complete JSON object again.`;
      continue;
    }

    // Align top-level metadata with the user's request so the editor cannot drift.
    const requestedStyle = resolveStyleId(request.style);
    const storyboard: Storyboard = {
      ...parsed.data,
      language: request.language,
      aspectRatio: request.aspectRatio,
      style: requestedStyle,
    };

    const banned = findStoryboardBannedPhrases(storyboard);
    if (banned.length > 0) {
      lastError = `Banned cliché phrases found: ${banned.join(", ")}`;
      feedback =
        `${lastError}. Rewrite every narration/on-screen line to remove those exact cliché phrases ` +
        `(${banned.join(", ")}) while keeping the same meaning, tone, and JSON schema. ` +
        `Return the complete corrected JSON object again.`;
      continue;
    }

    const estimatedSec = estimateStoryboardDurationSec(storyboard);
    const toleranceSec = request.durationSec * 0.15;
    if (Math.abs(estimatedSec - request.durationSec) > toleranceSec) {
      const guidance = narrationGuidance(request.durationSec);
      lastError = `Estimated narration duration is ${estimatedSec.toFixed(1)}s, target is ${request.durationSec}s (±15%)`;
      feedback =
        `${lastError}. Rewrite the narration so each scene has about ${guidance.wordsMin}-${guidance.wordsMax} words ` +
        `(about ${request.durationSec * 2} words total) and use around ${guidance.target} scenes (${guidance.min}-${guidance.max}), ` +
        `keeping all on-screen text short. Return the complete corrected JSON object again.`;
      continue;
    }
    return { storyboard, attempts: attempt };
  }

  throw new Error(`Storyboard generation failed after ${maxAttempts} attempts: ${lastError}`);
}

export function validateStoryboardJson(raw: string): Storyboard {
  return StoryboardSchema.parse(JSON.parse(extractJson(raw)));
}

export interface RegenerateSceneOptions {
  provider: LLMProvider;
  maxAttempts?: number;
}

export interface RegenerateSceneResult {
  scene: Scene;
  attempts: number;
}

/**
 * Regenerate exactly one draft scene with the LLM, keeping its template and
 * validating the result with the shared per-scene Zod schema. Invalid JSON,
 * wrong template, schema errors, and cliché phrases are retried with feedback.
 */
export async function regenerateScene(
  request: SceneRegenerateRequest,
  options: RegenerateSceneOptions,
): Promise<RegenerateSceneResult> {
  const maxAttempts = Math.max(1, options.maxAttempts ?? 3);
  if (!options.provider.generateScene) {
    throw new Error("LLM provider tidak mendukung regenerasi satu scene.");
  }
  let feedback: string | undefined;
  let lastError = "Tidak ada percobaan.";

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const raw = await options.provider.generateScene(request, { feedback });
    let json: unknown;
    try {
      json = JSON.parse(extractJson(raw));
    } catch (error) {
      lastError = `JSON tidak valid: ${(error as Error).message}`;
      feedback = `${lastError}. Kembalikan hanya satu objek JSON scene yang valid tanpa teks lain.`;
      continue;
    }
    if (!json || typeof json !== "object" || Array.isArray(json)) {
      lastError = "Respons bukan objek JSON.";
      feedback = `${lastError} Kembalikan objek JSON berisi templateId, narration, onScreenText, visualParams, dan sfxCue.`;
      continue;
    }
    const record = json as Record<string, unknown>;
    if (record.templateId !== undefined && record.templateId !== request.templateId) {
      lastError = `templateId berubah menjadi "${String(record.templateId)}" (harus tetap "${request.templateId}")`;
      feedback = `${lastError}. Jangan ganti template; tulis ulang scene dengan template yang sama.`;
      continue;
    }
    const rawVisual =
      record.visualParams && typeof record.visualParams === "object" && !Array.isArray(record.visualParams)
        ? (record.visualParams as Record<string, unknown>)
        : {};
    const candidate = {
      id: `scene-${request.sceneIndex}`,
      templateId: request.templateId,
      narration: record.narration,
      onScreenText: record.onScreenText,
      visualParams: { ...rawVisual, theme: request.style },
      sfxCue: record.sfxCue ?? request.sfxCue,
      image: record.image ?? request.image,
    };
    const parsed = SceneSchema.safeParse(candidate);
    if (!parsed.success) {
      lastError = `Validasi schema gagal: ${formatZodIssues(parsed.error)}`;
      feedback =
        `${lastError}. Perbaiki field scene untuk template "${request.templateId}" persis seperti katalog. ` +
        `Kembalikan objek JSON scene yang sudah benar.`;
      continue;
    }

    const banned = [
      ...findBannedPhrases(parsed.data.narration),
      ...collectTextValues(parsed.data.onScreenText).flatMap(findBannedPhrases),
    ];
    if (banned.length > 0) {
      lastError = `Frasa klise terlarang: ${Array.from(new Set(banned)).join(", ")}`;
      feedback = `${lastError}. Ganti kalimatnya tanpa frasa klise tersebut dan pertahankan tone yang sama.`;
      continue;
    }

    return { scene: parsed.data, attempts: attempt };
  }

  throw new Error(`Regenerasi scene gagal setelah ${maxAttempts} percobaan: ${lastError}`);
}
