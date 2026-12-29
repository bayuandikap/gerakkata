/**
 * M3 CLI: generate a Zod-validated storyboard from an idea or script.
 * Default provider: Gemini free tier (GEMINI_API_KEY required).
 * --demo uses a scripted stub provider to exercise JSON/Zod validation and retry offline.
 */
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { GeminiLLMProvider } from "../src/lib/llm/gemini";
import type { LLMProvider } from "../src/lib/llm/provider";
import type { StoryboardRequest } from "../src/lib/storyboard/prompt";
import { generateStoryboard } from "../src/lib/storyboard/service";
import { enrichStoryboardImages } from "../src/lib/images/resolve";
import { AspectRatioSchema, DurationSchema, LanguageSchema, ThemeSchema, type Storyboard } from "../src/lib/storyboard/schema";

function parseArgs(argv: string[]): { request: StoryboardRequest; demo: boolean } {
  const flags: Record<string, string> = {};
  const positional: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith("--")) {
      const [key, inline] = arg.slice(2).split("=");
      flags[key] = inline ?? argv[++i] ?? "";
    } else {
      positional.push(arg);
    }
  }
  const inputText = positional.join(" ").trim();
  if (!inputText) {
    throw new Error('Usage: npm run storyboard:generate -- "Ide atau skrip Anda" [--duration 60] [--demo]');
  }
  return {
    request: {
      inputText,
      durationSec: DurationSchema.parse(Number(flags.duration ?? 60)),
      aspectRatio: AspectRatioSchema.parse(flags.aspect ?? "9:16"),
      style: ThemeSchema.parse(flags.style ?? "clean"),
      language: LanguageSchema.parse(flags.lang ?? "id"),
    },
    demo: flags.demo === "true" || flags.demo === "",
  };
}

function buildDemoStoryboard(request: StoryboardRequest): Storyboard {
  const idea = request.inputText.slice(0, 60);
  return {
    version: "1",
    title: idea,
    language: request.language,
    aspectRatio: request.aspectRatio,
    style: request.style,
    scenes: [
      {
        id: "scene-1",
        templateId: "title-hook",
        narration: `${idea}. Mari kita bahas langkah demi langkah.`,
        onScreenText: { headline: idea, subheadline: "Ringkasan dalam beberapa detik" },
        visualParams: { theme: request.style, layout: "center" },
        sfxCue: "pop",
      },
      {
        id: "scene-2",
        templateId: "bullet-list",
        narration: "Ada tiga poin penting yang perlu diperhatikan sebelum memulai.",
        onScreenText: { headline: "Poin utama", items: ["Pahami dasarnya", "Mulai dari kecil", "Lakukan konsisten"] },
        visualParams: { theme: request.style },
        sfxCue: "none",
      },
      {
        id: "scene-3",
        templateId: "timeline",
        narration: "Ikuti urutan singkat ini agar hasilnya lebih teratur.",
        onScreenText: { headline: "Urutan langkah", steps: ["Siapkan", "Jalankan", "Evaluasi"] },
        visualParams: { theme: request.style },
        sfxCue: "whoosh",
      },
      {
        id: "scene-4",
        templateId: "outro",
        narration: "Coba terapkan satu langkah hari ini, lalu rasakan bedanya.",
        onScreenText: { headline: "Mulai sekarang", cta: "Simpan dan coba" },
        visualParams: { theme: request.style },
        sfxCue: "ding",
      },
    ],
  };
}

/** Offline demo provider: intentionally returns invalid JSON once to prove retry. */
class DemoLLMProvider implements LLMProvider {
  readonly id = "demo-stub";
  private attempt = 0;

  async generateStoryboard(request: StoryboardRequest): Promise<string> {
    this.attempt += 1;
    if (this.attempt === 1) return "{ invalid json demo";
    return JSON.stringify(buildDemoStoryboard(request), null, 2);
  }
}

async function main(): Promise<void> {
  const { request, demo } = parseArgs(process.argv.slice(2));
  const provider: LLMProvider = demo ? new DemoLLMProvider() : new GeminiLLMProvider();
  console.log(`[M3] Provider: ${provider.id} · ${request.durationSec}s · ${request.aspectRatio} · ${request.style}`);

  const generated = await generateStoryboard(request, { provider, maxAttempts: 3 });
  const { attempts } = generated;
  console.log(`[M3] Mencari gambar topik gratis untuk ${generated.storyboard.scenes.length} scene...`);
  const storyboard = await enrichStoryboardImages(generated.storyboard);
  const outDir = path.join(process.cwd(), "storage", "storyboards");
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, `${Date.now()}.json`);
  fs.writeFileSync(outPath, JSON.stringify(storyboard, null, 2), "utf8");

  console.log(`[M3] Valid storyboard in ${attempts} attempt(s): ${storyboard.scenes.length} scenes`);
  console.log(`[M3] Saved: ${outPath}`);
  for (const scene of storyboard.scenes) {
    console.log(`  ${scene.id} [${scene.templateId}] ${scene.narration}`);
  }
}

main().catch((error) => {
  console.error("[M3] Failed:", error instanceof Error ? error.message : error);
  process.exit(1);
});
