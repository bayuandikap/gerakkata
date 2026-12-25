import type { z } from "zod";
import type { LLMProvider } from "../llm/provider";
import type { StoryboardRequest } from "./prompt";
import { StoryboardSchema, type Storyboard } from "./schema";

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
 * Call the LLM provider and validate its output with Zod. On invalid JSON or
 * schema failure, send the concrete validation issues back as feedback and retry.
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

    const parsed = StoryboardSchema.safeParse(json);
    if (!parsed.success) {
      lastError = `Schema validation failed: ${formatZodIssues(parsed.error)}`;
      feedback = `${lastError}. Fix every listed field and return the complete JSON object again.`;
      continue;
    }

    // Align top-level metadata with the user's request so the editor cannot drift.
    const storyboard: Storyboard = {
      ...parsed.data,
      language: request.language,
      aspectRatio: request.aspectRatio,
      style: request.style,
    };
    return { storyboard, attempts: attempt };
  }

  throw new Error(`Storyboard generation failed after ${maxAttempts} attempts: ${lastError}`);
}

export function validateStoryboardJson(raw: string): Storyboard {
  return StoryboardSchema.parse(JSON.parse(extractJson(raw)));
}
