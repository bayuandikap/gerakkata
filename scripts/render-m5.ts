/**
 * M5 CLI: one-command end-to-end render with all 7 templates, 3 themes, local
 * music and SFX. Generates a storyboard with Gemini (or reads a saved JSON with
 * --file), stores it in SQLite, then runs the same pipeline as the worker.
 *
 * Usage:
 *   npm run render:m5 -- "Tips hemat listrik di rumah" --duration 60 --style clean --quality full
 *   npm run render:m5 -- --file storage/storyboards/123.json --quality full
 */
import "dotenv/config";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { db } from "../src/lib/db";
import { renderJobs } from "../src/lib/db/schema";
import { eq } from "drizzle-orm";
import { enqueueRenderJob } from "../src/lib/jobs/queue";
import { getLLMProvider } from "../src/lib/llm";
import { processRenderJob } from "../src/lib/render/pipeline";
import { createProjectFromStoryboard } from "../src/lib/storyboard/project";
import {
  AspectRatioSchema,
  DurationSchema,
  LanguageSchema,
  StoryboardSchema,
  ThemeSchema,
  type Storyboard,
} from "../src/lib/storyboard/schema";
import { generateStoryboard } from "../src/lib/storyboard/service";
import { enrichStoryboardImages } from "../src/lib/images/resolve";
import { DEFAULT_VOICE, VOICE_IDS, isKnownVoice } from "../src/lib/tts/voices";

interface CliArgs {
  idea: string;
  file?: string;
  durationSec: 30 | 60 | 90;
  aspectRatio: "9:16" | "16:9";
  style: string;
  language: "id" | "en";
  voice: (typeof VOICE_IDS)[number];
  quality: "test" | "full";
}

function parseArgs(argv: string[]): CliArgs {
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
  const quality = flags.quality ?? "full";
  if (quality !== "test" && quality !== "full") {
    throw new Error(`--quality must be "test" or "full" (got ${quality})`);
  }
  const voice = flags.voice ?? DEFAULT_VOICE;
  if (!isKnownVoice(voice)) {
    throw new Error(`--voice must be one of ${VOICE_IDS.join(", ")} (got ${voice})`);
  }
  const args: CliArgs = {
    idea: positional.join(" ").trim(),
    file: flags.file,
    durationSec: DurationSchema.parse(Number(flags.duration ?? 60)),
    aspectRatio: AspectRatioSchema.parse(flags.aspect ?? "9:16"),
    style: ThemeSchema.parse(flags.style ?? "clean"),
    language: LanguageSchema.parse(flags.lang ?? "id"),
    voice,
    quality,
  };
  if (!args.idea && !args.file) {
    throw new Error('Usage: npm run render:m5 -- "Ide atau skrip Anda" [--duration 60] [--style clean] [--quality full]');
  }
  return args;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  fs.mkdirSync(path.join(process.cwd(), "storage", "storyboards"), { recursive: true });

  let storyboard: Storyboard;
  let inputText = args.idea;
  if (args.file) {
    storyboard = StoryboardSchema.parse(JSON.parse(fs.readFileSync(args.file, "utf8")));
    inputText = inputText || storyboard.title;
    // The saved storyboard is the source of truth for its own metadata.
    args.aspectRatio = storyboard.aspectRatio;
    args.style = storyboard.style;
    args.language = storyboard.language;
  } else {
    console.log(`[M5] Generating storyboard with Gemini (${args.durationSec}s, ${args.aspectRatio}, ${args.style})...`);
    const generated = await generateStoryboard(
      {
        inputText: args.idea,
        durationSec: args.durationSec,
        aspectRatio: args.aspectRatio,
        style: args.style,
        language: args.language,
      },
      { provider: getLLMProvider(), maxAttempts: 3 },
    );
    console.log(`[M5] Mencari gambar topik gratis untuk ${generated.storyboard.scenes.length} scene...`);
    storyboard = await enrichStoryboardImages(generated.storyboard);
    console.log(`[M5] Valid storyboard in ${generated.attempts} attempt(s): ${storyboard.scenes.length} scenes`);
  }

  const created = await createProjectFromStoryboard(
    {
      inputText: inputText.slice(0, 4000),
      durationSec: args.durationSec,
      aspectRatio: args.aspectRatio,
      style: args.style,
      language: args.language,
      voice: args.voice,
    },
    storyboard,
    args.voice,
  );
  const job = await enqueueRenderJob(created.id, { quality: args.quality });
  await db.update(renderJobs).set({ status: "running", stage: "tts", progress: 5, startedAt: new Date().toISOString(), updatedAt: new Date().toISOString() }).where(eq(renderJobs.id, job.id));

  console.log(`[M5] Project ${created.id} · job ${job.id} · quality ${args.quality}`);
  for (const scene of storyboard.scenes) {
    console.log(`  [${scene.templateId}] (${scene.sfxCue}) ${scene.narration}`);
  }

  const startedAt = Date.now();
  const filename = await processRenderJob(job.id);
  const finalPath = path.join(process.cwd(), "storage", "renders", filename);
  const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);

  const probe = execFileSync(
    "ffprobe",
    [
      "-v",
      "error",
      "-show_entries",
      "format=duration,size:stream=codec_name,width,height,r_frame_rate",
      "-of",
      "default=noprint_wrappers=1",
      finalPath,
    ],
    { encoding: "utf8" },
  ).trim();

  console.log(`[M5] Done in ${elapsedSec}s -> ${finalPath}`);
  console.log(probe.replaceAll("\n", " / "));
}

main()
  .catch((error) => {
    console.error("[M5] Failed:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {

  });
