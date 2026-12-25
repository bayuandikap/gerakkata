import type { StoryboardRequest } from "../storyboard/prompt";

export interface LLMGenerateOptions {
  /** Validation feedback from the previous attempt, used for self-correction. */
  feedback?: string;
  signal?: AbortSignal;
}

export interface LLMProvider {
  readonly id: string;
  /** Returns raw JSON text; validation and retries are handled by the storyboard service. */
  generateStoryboard(request: StoryboardRequest, options?: LLMGenerateOptions): Promise<string>;
}
