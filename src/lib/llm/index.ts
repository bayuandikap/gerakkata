import { GeminiLLMProvider } from "./gemini";
import type { LLMProvider } from "./provider";

export type LLMProviderName = "gemini";

export function getLLMProvider(name: LLMProviderName = "gemini"): LLMProvider {
  if (name === "gemini") return new GeminiLLMProvider();
  throw new Error(`Unknown LLM provider: ${name}`);
}

export type { LLMGenerateOptions, LLMProvider } from "./provider";
