import { describe, expect, it } from "vitest";
import { GeminiLLMProvider } from "../src/lib/llm/gemini";
import { formatLLMErrorForUser } from "../src/lib/llm/errors";
import type { StoryboardRequest } from "../src/lib/storyboard/prompt";

const REQUEST: StoryboardRequest = {
  inputText: "Tips hemat listrik di rumah",
  language: "id",
  durationSec: 30,
  aspectRatio: "9:16",
  style: "clean",
};

function okResponse(text = '{"ok":true}'): Response {
  return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function errorResponse(status: number): Response {
  return new Response(JSON.stringify({ error: { code: status, message: "UNAVAILABLE" } }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("GeminiLLMProvider transient error handling", () => {
  it("retries a 503 response on the same model and succeeds", async () => {
    const urls: string[] = [];
    const fetchImpl = (async (input: RequestInfo | URL) => {
      urls.push(String(input));
      return urls.length === 1 ? errorResponse(503) : okResponse();
    }) as typeof fetch;
    const provider = new GeminiLLMProvider("test-key", "primary", {
      fetchImpl,
      retryBaseDelayMs: 1,
      models: ["primary"],
    });

    const raw = await provider.generateStoryboard(REQUEST);

    expect(raw).toBe('{"ok":true}');
    expect(urls).toHaveLength(2);
    expect(urls[0]).toContain("/primary:generateContent");
  });

  it("falls back to the next model when the primary stays unavailable", async () => {
    const urls: string[] = [];
    const fetchImpl = (async (input: RequestInfo | URL) => {
      urls.push(String(input));
      if (String(input).includes("/primary:")) return errorResponse(503);
      return okResponse('{"fallback":true}');
    }) as typeof fetch;
    const provider = new GeminiLLMProvider("test-key", "primary", {
      fetchImpl,
      retryBaseDelayMs: 1,
      models: ["primary", "fallback"],
    });

    const raw = await provider.generateStoryboard(REQUEST);

    expect(raw).toBe('{"fallback":true}');
    expect(urls).toHaveLength(3);
    expect(urls[2]).toContain("/fallback:generateContent");
  });

  it("does not retry or fall back on a non-transient 400 error", async () => {
    const urls: string[] = [];
    const fetchImpl = (async (input: RequestInfo | URL) => {
      urls.push(String(input));
      return errorResponse(400);
    }) as typeof fetch;
    const provider = new GeminiLLMProvider("test-key", "primary", {
      fetchImpl,
      retryBaseDelayMs: 1,
      models: ["primary", "fallback"],
    });

    await expect(provider.generateStoryboard(REQUEST)).rejects.toThrow("Gemini API error 400");
    expect(urls).toHaveLength(1);
  });
});

describe("formatLLMErrorForUser for Gemini availability errors", () => {
  it("maps 503 high-demand errors to a clear Indonesian retry message", () => {
    const message = formatLLMErrorForUser(
      new Error('Gemini API error 503: {"error":{"status":"UNAVAILABLE"}}'),
    );
    expect(message).toContain("sedang sibuk");
    expect(message).toContain("Coba lagi");
  });
});
