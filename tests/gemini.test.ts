import { afterEach, describe, expect, it, vi } from "vitest";
import { GeminiLLMProvider } from "../src/lib/llm/gemini";
import { formatLLMErrorForUser } from "../src/lib/llm/errors";
import type { StoryboardRequest } from "../src/lib/storyboard/prompt";

const REQUEST: StoryboardRequest = {
  inputText: "Tips hemat listrik di rumah",
  language: "id",
  durationSec: 60,
  aspectRatio: "9:16",
  style: "clean",
};

const OK_BODY = JSON.stringify({
  candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }],
});

describe("Gemini LLM provider retry", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("retries a busy 503 response and returns the next answer", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { code: 503, message: "This model is currently experiencing high demand" } }), {
          status: 503,
        }),
      )
      .mockResolvedValueOnce(new Response(OK_BODY, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const provider = new GeminiLLMProvider("test-key", "gemini-3.5-flash-lite");
    await expect(provider.generateStoryboard(REQUEST)).resolves.toBe('{"ok":true}');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not retry a client error such as 400", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ error: { code: 400, message: "bad request" } }), { status: 400 }));
    vi.stubGlobal("fetch", fetchMock);

    const provider = new GeminiLLMProvider("test-key", "gemini-3.5-flash-lite");
    await expect(provider.generateStoryboard(REQUEST)).rejects.toThrow("Gemini API error 400");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("maps busy and quota errors to short Indonesian messages", () => {
    expect(formatLLMErrorForUser(new Error("Gemini API error 503: high demand"))).toBe(
      "Gemini sedang sibuk. Coba lagi dalam beberapa detik.",
    );
    expect(formatLLMErrorForUser(new Error("Gemini API error 429: quota"))).toBe(
      "Kuota gratis Gemini sedang penuh. Tunggu sebentar, lalu coba lagi.",
    );
  });
});
