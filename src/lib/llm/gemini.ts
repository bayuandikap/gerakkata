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

    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": this.apiKey,
      },
      body: JSON.stringify(body),
      signal: options.signal,
    });

    if (!response.ok) {
      const detail = (await response.text()).slice(0, 400);
      throw new Error(`Gemini API error ${response.status}: ${detail}`);
    }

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
