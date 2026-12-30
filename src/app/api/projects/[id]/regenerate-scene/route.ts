import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "../../../../../lib/api/errors";
import { db } from "../../../../../lib/db";
import { projects } from "../../../../../lib/db/schema";
import { eq } from "drizzle-orm";
import { getLLMProvider } from "../../../../../lib/llm";
import { formatLLMErrorForUser } from "../../../../../lib/llm/errors";
import {
  SfxCueSchema,
  SceneImageSchema,
  TEMPLATE_IDS,
  ThemeSchema,
  DurationSchema,
  normalizeLanguage,
} from "../../../../../lib/storyboard/schema";
import { resolveTone, ToneSchema } from "../../../../../lib/storyboard/tone";
import { regenerateScene } from "../../../../../lib/storyboard/service";
import { enrichScenesWithImages } from "../../../../../lib/images/resolve";

export const runtime = "nodejs";

const RegenerateSceneBodySchema = z
  .object({
    templateId: z.enum(TEMPLATE_IDS),
    tone: ToneSchema.optional(),
    style: ThemeSchema.optional(),
    sceneIndex: z.number().int().min(1).max(12),
    sceneCount: z.number().int().min(2).max(12),
    narration: z.string().trim().min(8).max(700),
    onScreenText: z.record(z.string(), z.unknown()),
    visualParams: z.record(z.string(), z.unknown()).default({}),
    sfxCue: SfxCueSchema.default("none"),
    image: SceneImageSchema.optional(),
  })
  .strict();

/**
 * Regenerate one draft scene with the LLM. This endpoint never writes to the
 * database; the client receives the validated draft scene and marks the editor dirty.
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const project = await db.query.projects.findFirst({ where: eq(projects.id, id) });
    if (!project) return NextResponse.json({ error: "Proyek tidak ditemukan." }, { status: 404 });
    const body = RegenerateSceneBodySchema.parse(await request.json());

    const parsedStyle = ThemeSchema.safeParse(body.style ?? project.style);
    const parsedDuration = DurationSchema.safeParse(project.durationSec);
    const provider = getLLMProvider();
    const result = await regenerateScene(
      {
        inputText: project.inputText,
        title: project.title,
        language: normalizeLanguage(project.language, "id"),
        durationSec: parsedDuration.success ? parsedDuration.data : 60,
        style: parsedStyle.success ? parsedStyle.data : "clean",
        tone: resolveTone(body.tone ?? project.tone),
        templateId: body.templateId,
        sceneIndex: body.sceneIndex,
        sceneCount: body.sceneCount,
        narration: body.narration,
        onScreenText: body.onScreenText,
        visualParams: body.visualParams,
        sfxCue: body.sfxCue,
        image: body.image,
      },
      { provider, maxAttempts: 5 },
    );
    const regenerated =
      body.image &&
      result.scene.image?.query === body.image.query &&
      body.image.fileName
        ? { ...result.scene, image: body.image }
        : result.scene;
    const [sceneWithImage] = await enrichScenesWithImages([regenerated], project.title, {
      concurrency: 1,
    });
    return NextResponse.json({ scene: sceneWithImage, attempts: result.attempts });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("GEMINI_API_KEY")) {
      return NextResponse.json({ error: formatLLMErrorForUser(error) }, { status: 503 });
    }
    if (message.includes("Gemini API error") || message.includes("Gemini blocked")) {
      return NextResponse.json({ error: formatLLMErrorForUser(error) }, { status: 502 });
    }
    return apiError(error, 400);
  }
}
