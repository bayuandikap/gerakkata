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
const GEMINI_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";
/** Delays before retrying a busy (429) or overloaded (5xx) Gemini response. */
const GEMINI_RETRY_DELAYS_MS = [1000, 2000, 4000, 6000];

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Gemini free-tier provider using the official REST generateContent endpoint. */
export class GeminiLLMProvider implements LLMProvider {
  readonly id = "gemini";
  private readonly apiKey: string;
  private readonly model: string;

  constructor(apiKey?: string, model?: string) {
    const key = apiKey ?? process.env.GEMINI_API_KEY;
    if (!key) {
      throw new Error(
        "GEMINI_API_KEY is not set. Create a free key at https://aistudio.google.com/apikey and add it to .env (never commit it).",
      );
    }
    this.apiKey = key;
    this.model = model ?? process.env.GEMINI_MODEL ?? DEFAULT_GEMINI_MODEL;
  }

  private async requestJson(
    systemInstruction: string,
    userPrompt: string,
    options: LLMGenerateOptions = {},
  ): Promise<string> {
    const url = `${GEMINI_ENDPOINT}/${encodeURIComponent(this.model)}:generateContent`;
    const body = {
      system_instruction: { parts: [{ text: systemInstruction }] },
      contents: [{ role: "user", parts: [{ text: userPrompt }] }],
      generationConfig: {
        responseMimeType: "application/json",
        temperature: 0.7,
      },
    };

    // Free tier is rate-limited and the model can be briefly overloaded, so
    // retry 429/5xx and network errors with backoff before giving up.
    let response: Response | null = null;
    let lastFailure = "";
    for (let attempt = 0; attempt <= GEMINI_RETRY_DELAYS_MS.length; attempt += 1) {
      try {
        response = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": this.apiKey,
          },
          body: JSON.stringify(body),
          signal: options.signal,
        });
      } catch (error) {
        response = null;
        if (options.signal?.aborted || attempt === GEMINI_RETRY_DELAYS_MS.length) throw error;
        await sleep(GEMINI_RETRY_DELAYS_MS[attempt]);
        continue;
      }
      if (response.ok) break;
      const detail = (await response.text()).slice(0, 400);
      lastFailure = `Gemini API error ${response.status}: ${detail}`;
      const retryable = response.status === 429 || response.status >= 500;
      if (!retryable || attempt === GEMINI_RETRY_DELAYS_MS.length) throw new Error(lastFailure);
      response = null;
      await sleep(GEMINI_RETRY_DELAYS_MS[attempt]);
    }
    if (!response?.ok) throw new Error(lastFailure || "Gemini API error: no response");

    const payload = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      promptFeedback?: { blockReason?: string };
    };
    if (payload.promptFeedback?.blockReason) {
      throw new Error(`Gemini blocked the request: ${payload.promptFeedback.blockReason}`);
    }
    const text = payload.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("") ?? "";
    if (!text.trim()) throw new Error("Gemini returned an empty response");
    return text;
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
