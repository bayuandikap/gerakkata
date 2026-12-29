import {
  buildSceneRegeneratePrompt,
  buildUserPrompt,
  SCENE_SYSTEM_INSTRUCTION,
  SYSTEM_INSTRUCTION,
  type SceneRegenerateRequest,
  type StoryboardRequest,
} from "../storyboard/prompt";
import type { LLMGenerateOptions, LLMProvider } from "./provider";

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
export const DEFAULT_GEMINI_FALLBACK_MODEL = "gemini-3.5-flash";
const GEMINI_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";
const MAX_ATTEMPTS_PER_MODEL = 2;
const MAX_MODELS_PER_REQUEST = 3;
const REQUEST_TIMEOUT_MS = 20_000;
// Keep the whole call (including retries/fallbacks) below the 120 s UI timeout.
const TOTAL_DEADLINE_MS = 100_000;
const DEFAULT_RETRY_DELAY_MS = 500;
const RETRYABLE_STATUSES = new Set([404, 408, 429, 500, 502, 503, 504]);

export interface GeminiProviderOptions {
  fetchImpl?: typeof fetch;
  /** Base backoff between attempts; tests can lower this to keep runs fast. */
  retryBaseDelayMs?: number;
  /** Explicit ordered model list (defaults to the configured model plus a fallback). */
  models?: string[];
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Gemini free-tier provider using the official REST generateContent endpoint. */
export class GeminiLLMProvider implements LLMProvider {
  readonly id = "gemini";
  private readonly apiKey: string;
  private readonly model: string;
  private readonly fetchImpl: typeof fetch;
  private readonly retryBaseDelayMs: number;
  private readonly explicitModels?: string[];

  constructor(apiKey?: string, model?: string, options: GeminiProviderOptions = {}) {
    const key = apiKey ?? process.env.GEMINI_API_KEY;
    if (!key) {
      throw new Error(
        "GEMINI_API_KEY is not set. Create a free key at https://aistudio.google.com/apikey and add it to .env (never commit it).",
      );
    }
    this.apiKey = key;
    this.model = model ?? (process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL);
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.retryBaseDelayMs = options.retryBaseDelayMs ?? DEFAULT_RETRY_DELAY_MS;
    this.explicitModels = options.models;
  }

  private resolveModels(): string[] {
    if (this.explicitModels?.length) {
      return Array.from(new Set(this.explicitModels.map((item) => item.trim()).filter(Boolean)));
    }
    const configuredFallback = process.env.GEMINI_FALLBACK_MODEL?.trim();
    const primaryFallback =
      this.model === DEFAULT_GEMINI_FALLBACK_MODEL ? "gemini-flash-lite-latest" : DEFAULT_GEMINI_FALLBACK_MODEL;
    return Array.from(
      new Set(
        [this.model, configuredFallback, primaryFallback, "gemini-3.1-flash-lite"].filter(
          (item): item is string => Boolean(item),
        ),
      ),
    ).slice(0, MAX_MODELS_PER_REQUEST);
  }

  private async requestJson(
    systemInstruction: string,
    userPrompt: string,
    options: LLMGenerateOptions = {},
  ): Promise<string> {
    const body = JSON.stringify({
      system_instruction: { parts: [{ text: systemInstruction }] },
      contents: [{ role: "user", parts: [{ text: userPrompt }] }],
      generationConfig: {
        responseMimeType: "application/json",
        temperature: 0.7,
      },
    });
    const models = this.resolveModels();
    const deadline = Date.now() + TOTAL_DEADLINE_MS;
    let lastError: Error | null = null;

    modelLoop: for (let modelIndex = 0; modelIndex < models.length; modelIndex += 1) {
      const url = `${GEMINI_ENDPOINT}/${encodeURIComponent(models[modelIndex])}:generateContent`;
      for (let attempt = 0; attempt < MAX_ATTEMPTS_PER_MODEL; attempt += 1) {
        if (options.signal?.aborted) {
          throw new Error("Gemini API error 0: request was aborted");
        }
        const remainingMs = deadline - Date.now();
        if (remainingMs <= 0) break modelLoop;
        const timeoutSignal = AbortSignal.timeout(Math.min(REQUEST_TIMEOUT_MS, remainingMs));
        const signal = options.signal ? AbortSignal.any([options.signal, timeoutSignal]) : timeoutSignal;
        let response: Response;
        try {
          response = await this.fetchImpl(url, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": this.apiKey,
            },
            body,
            signal,
          });
        } catch (error) {
          if (options.signal?.aborted) {
            throw new Error("Gemini API error 0: request was aborted");
          }
          const reason = timeoutSignal.aborted
            ? "request timed out"
            : error instanceof Error
              ? error.message
              : String(error);
          lastError = new Error(`Gemini API error 0: ${reason}`);
          if (attempt < MAX_ATTEMPTS_PER_MODEL - 1) {
            await sleep(this.retryBaseDelayMs * 2 ** attempt);
          }
          continue;
        }

        if (!response.ok) {
          const detail = (await response.text()).slice(0, 400);
          lastError = new Error(`Gemini API error ${response.status}: ${detail}`);
          if (!RETRYABLE_STATUSES.has(response.status)) throw lastError;
          if (attempt < MAX_ATTEMPTS_PER_MODEL - 1) {
            await sleep(this.retryBaseDelayMs * 2 ** attempt);
          }
          continue;
        }

        const payload = (await response.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          promptFeedback?: { blockReason?: string };
        };
        if (payload.promptFeedback?.blockReason) {
          throw new Error(`Gemini blocked the request: ${payload.promptFeedback.blockReason}`);
        }
        const text =
          payload.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("") ?? "";
        if (!text.trim()) throw new Error("Gemini returned an empty response");
        return text;
      }
    }

    throw lastError ?? new Error("Gemini API error 0: no response from Gemini");
  }

  async generateStoryboard(request: StoryboardRequest, options: LLMGenerateOptions = {}): Promise<string> {
    return this.requestJson(SYSTEM_INSTRUCTION, buildUserPrompt(request, options.feedback), options);
  }

  async generateScene(request: SceneRegenerateRequest, options: LLMGenerateOptions = {}): Promise<string> {
    return this.requestJson(
      SCENE_SYSTEM_INSTRUCTION,
      buildSceneRegeneratePrompt(request, options.feedback),
      options,
    );
  }
}
