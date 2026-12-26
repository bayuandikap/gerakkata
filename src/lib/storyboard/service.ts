import type { z } from "zod";
import type { LLMProvider } from "../llm/provider";
import { narrationGuidance, type StoryboardRequest } from "./prompt";
import { StoryboardSchema, normalizeLanguage, type Storyboard } from "./schema";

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

export function formatZodIssues(error: z.ZodError): string {
  return error.issues
    .slice(0, 8)
    .map((issue) => `${issue.path.map(String).join(".") || "(root)"}: ${issue.message}`)
    .join("; ");
}

/**
 * Normalize request-controlled top-level fields returned by the LLM before Zod
 * validation, so language aliases or echoed metadata never fail generation.
 */
export function normalizeStoryboardMetadata(json: unknown, request: StoryboardRequest): unknown {
  if (json === null || typeof json !== "object" || Array.isArray(json)) return json;
  const record = json as Record<string, unknown>;
  return {
    ...record,
    language: normalizeLanguage(record.language, request.language),
    aspectRatio: request.aspectRatio,
    style: request.style,
  };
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
        `Return the complete JSON object again.`;
      continue;
    }

    // Align top-level metadata with the user's request so the editor cannot drift.
    const storyboard: Storyboard = {
      ...parsed.data,
      language: request.language,
      aspectRatio: request.aspectRatio,
      style: request.style,
    };

    const estimatedSec = estimateStoryboardDurationSec(storyboard);
    const toleranceSec = request.durationSec * 0.1;
    if (Math.abs(estimatedSec - request.durationSec) > toleranceSec) {
      const guidance = narrationGuidance(request.durationSec);
      lastError = `Estimated narration duration is ${estimatedSec.toFixed(1)}s, target is ${request.durationSec}s (±10%)`;
      feedback =
        `${lastError}. Rewrite the narration so each scene has about ${guidance.wordsMin}-${guidance.wordsMax} words ` +
        `and use around ${guidance.target} scenes (${guidance.min}-${guidance.max}), keeping all on-screen text short. ` +
        `Return the complete corrected JSON object again.`;
      continue;
    }
    return { storyboard, attempts: attempt };
  }

  throw new Error(`Storyboard generation failed after ${maxAttempts} attempts: ${lastError}`);
}

export function validateStoryboardJson(raw: string): Storyboard {
  return StoryboardSchema.parse(JSON.parse(extractJson(raw)));
}
