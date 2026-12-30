import { eq, and, inArray, asc } from "drizzle-orm";
import { db } from "../db";
import { projects, scenes, renderJobs } from "../db/schema";
import {
  AspectRatioSchema,
  DurationSchema,
  LanguageSchema,
  SceneSchema,
  StoryboardSchema,
  ThemeSchema,
  ToneSchema,
  type Scene,
  type Storyboard,
} from "./schema";
import { z } from "zod";
import {
  DEFAULT_SCENE_PAUSE_MS,
  DEFAULT_SENTENCE_PAUSE_MS,
  DEFAULT_SPEECH_PITCH,
  DEFAULT_SPEECH_RATE,
  MAX_SCENE_PAUSE_MS,
  MAX_SENTENCE_PAUSE_MS,
  MAX_SPEECH_PITCH,
  MAX_SPEECH_RATE,
  MIN_SCENE_PAUSE_MS,
  MIN_SENTENCE_PAUSE_MS,
  MIN_SPEECH_PITCH,
  MIN_SPEECH_RATE,
  clampSpeechSettings,
} from "../media/voice-settings";
import { VOICE_IDS, VOICE_OPTIONS } from "../tts/voices";
import { resolveStyleId } from "../styles/registry";
import { DEFAULT_TONE, resolveTone } from "./tone";

export const VOICES = VOICE_OPTIONS.map(({ id, label }) => ({ id, label })) as ReadonlyArray<{
  id: string;
  label: string;
}>;

export const VoiceSchema = z.enum(VOICE_IDS);

export const CreateProjectSchema = z.object({
  inputText: z.string().trim().min(3, "Ide terlalu pendek").max(4000, "Ide terlalu panjang"),
  durationSec: DurationSchema,
  aspectRatio: AspectRatioSchema,
  style: ThemeSchema,
  language: LanguageSchema.default("id"),
  voice: VoiceSchema.default("id-ID-GadisNeural"),
  tone: ToneSchema.optional(),
  speechRate: z.number().int().min(MIN_SPEECH_RATE).max(MAX_SPEECH_RATE).optional(),
  speechPitch: z.number().int().min(MIN_SPEECH_PITCH).max(MAX_SPEECH_PITCH).optional(),
  sentencePauseMs: z.number().int().min(MIN_SENTENCE_PAUSE_MS).max(MAX_SENTENCE_PAUSE_MS).optional(),
  scenePauseMs: z.number().int().min(MIN_SCENE_PAUSE_MS).max(MAX_SCENE_PAUSE_MS).optional(),
});

export const UpdateProjectSchema = z.object({
  title: z.string().trim().min(1, "Judul wajib diisi").max(120),
  scenes: z.array(SceneSchema).min(2, "Minimal 2 scene").max(12, "Maksimal 12 scene"),
  musicVolume: z.number().min(0).max(1).optional(),
  sfxVolume: z.number().min(0).max(1).optional(),
  style: ThemeSchema.optional(),
  aspectRatio: AspectRatioSchema.optional(),
  voice: VoiceSchema.optional(),
  tone: ToneSchema.optional(),
  speechRate: z.number().int().min(MIN_SPEECH_RATE).max(MAX_SPEECH_RATE).optional(),
  speechPitch: z.number().int().min(MIN_SPEECH_PITCH).max(MAX_SPEECH_PITCH).optional(),
  sentencePauseMs: z.number().int().min(MIN_SENTENCE_PAUSE_MS).max(MAX_SENTENCE_PAUSE_MS).optional(),
  scenePauseMs: z.number().int().min(MIN_SCENE_PAUSE_MS).max(MAX_SCENE_PAUSE_MS).optional(),
});

export type CreateProjectInput = z.infer<typeof CreateProjectSchema>;
export type UpdateProjectInput = z.infer<typeof UpdateProjectSchema>;

export interface DbProject {
  id: string;
  title: string;
  inputText: string;
  language: string;
  durationSec: number;
  aspectRatio: string;
  style: string;
  tone?: string;
  voice: string;
  speechRate?: number;
  speechPitch?: number;
  sentencePauseMs?: number;
  scenePauseMs?: number;
  status: string;
}

export interface DbScene {
  id: string;
  order: number;
  narration: string;
  onScreenText: unknown;
  templateId: string;
  visualParams: unknown;
  sfxCue: string;
  image?: unknown;
  durationMs: number | null;
  audioPath: string | null;
  wordTimings: unknown;
}

function parseJsonField(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

function parseImageField(value: unknown): unknown {
  if (value == null) return undefined;
  if (typeof value === "string") {
    try {
      return JSON.parse(value);
    } catch {
      return undefined;
    }
  }
  return value;
}

export function storyboardFromDb(project: DbProject, scenes: DbScene[]): Storyboard {
  return StoryboardSchema.parse({
    version: "1",
    title: project.title,
    language: project.language,
    aspectRatio: project.aspectRatio,
    style: project.style,
    scenes: [...scenes]
      .sort((a, b) => a.order - b.order)
      .map((scene) => ({
        id: `scene-${scene.order + 1}`,
        templateId: scene.templateId,
        narration: scene.narration,
        onScreenText: parseJsonField(scene.onScreenText),
        visualParams: parseJsonField(scene.visualParams),
        sfxCue: scene.sfxCue,
        ...(parseImageField(scene.image) ? { image: parseImageField(scene.image) } : {}),
      })),
  });
}

export async function createProjectFromStoryboard(
  input: CreateProjectInput,
  storyboard: Storyboard,
  voice?: string,
) {
  const speech = clampSpeechSettings({
    speechRate: input.speechRate ?? DEFAULT_SPEECH_RATE,
    speechPitch: input.speechPitch ?? DEFAULT_SPEECH_PITCH,
    sentencePauseMs: input.sentencePauseMs ?? DEFAULT_SENTENCE_PAUSE_MS,
    scenePauseMs: input.scenePauseMs ?? DEFAULT_SCENE_PAUSE_MS,
  });
  const projectId = crypto.randomUUID();
  const now = new Date().toISOString();
  await db.insert(projects).values({
    id: projectId,
    title: storyboard.title,
    inputText: input.inputText,
    language: input.language,
    durationSec: input.durationSec,
    aspectRatio: input.aspectRatio,
    style: input.style,
    tone: resolveTone(input.tone),
    voice: voice ?? input.voice,
    speechRate: speech.speechRate,
    speechPitch: speech.speechPitch,
    sentencePauseMs: speech.sentencePauseMs,
    scenePauseMs: speech.scenePauseMs,
    status: "draft",
    createdAt: now,
    updatedAt: now,
  });

  for (let i = 0; i < storyboard.scenes.length; i++) {
    const scene: Scene = storyboard.scenes[i];
    await db.insert(scenes).values({
      id: crypto.randomUUID(),
      projectId,
      order: i,
      narration: scene.narration,
      templateId: scene.templateId,
      onScreenText: JSON.stringify(scene.onScreenText),
      visualParams: JSON.stringify({ ...scene.visualParams, theme: input.style }),
      sfxCue: scene.sfxCue,
      ...(scene.image ? { image: scene.image as object } : {}),
      createdAt: now,
      updatedAt: now,
    });
  }

  return db.query.projects.findFirst({ where: eq(projects.id, projectId) });
}

export function duplicateProjectTitle(title: string, existingTitles: string[]): string {
  const base = title.replace(/ \(salinan(?: \d+)?\)$/, "").trim() || "Proyek";
  const existing = new Set(existingTitles);
  for (let n = 1; ; n += 1) {
    const suffix = n === 1 ? " (salinan)" : ` (salinan ${n})`;
    const trimmedBase = base.slice(0, 120 - suffix.length).trimEnd() || "Proyek";
    const candidate = `${trimmedBase}${suffix}`;
    if (!existing.has(candidate)) return candidate;
  }
}

export async function duplicateProject(projectId: string) {
  const source = await db.query.projects.findFirst({
    where: eq(projects.id, projectId),
    with: { scenes: { orderBy: asc(scenes.order) } },
  });
  if (!source) throw new Error("Proyek tidak ditemukan.");

  const existing = await db.query.projects.findMany({ columns: { title: true } });
  const title = duplicateProjectTitle(
    source.title,
    existing.map((p: any) => p.title),
  );

  const newProjectId = crypto.randomUUID();
  const now = new Date().toISOString();
  await db.insert(projects).values({
    id: newProjectId,
    title,
    inputText: source.inputText,
    language: source.language,
    durationSec: source.durationSec,
    aspectRatio: source.aspectRatio,
    style: resolveStyleId(source.style),
    tone: source.tone,
    voice: source.voice,
    musicVolume: source.musicVolume,
    sfxVolume: source.sfxVolume,
    speechRate: source.speechRate,
    speechPitch: source.speechPitch,
    sentencePauseMs: source.sentencePauseMs,
    scenePauseMs: source.scenePauseMs,
    status: "draft",
    createdAt: now,
    updatedAt: now,
  });

  const sourceScenes = (source as any).scenes ?? [];
  for (const scene of sourceScenes) {
    await db.insert(scenes).values({
      id: crypto.randomUUID(),
      projectId: newProjectId,
      order: scene.order,
      narration: scene.narration,
      templateId: scene.templateId,
      onScreenText: typeof scene.onScreenText === "string" ? scene.onScreenText : JSON.stringify(scene.onScreenText),
      visualParams: typeof scene.visualParams === "string" ? scene.visualParams : JSON.stringify(scene.visualParams),
      sfxCue: scene.sfxCue,
      ...(scene.image ? { image: scene.image as object } : {}),
      createdAt: now,
      updatedAt: now,
    });
  }

  return db.query.projects.findFirst({ where: eq(projects.id, newProjectId) });
}

export async function updateProjectStoryboard(
  projectId: string,
  update: UpdateProjectInput,
) {
  const active = await db.query.renderJobs.findFirst({
    where: and(eq(renderJobs.projectId, projectId), inArray(renderJobs.status, ["queued", "running"])),
  });
  if (active) {
    throw new Error("Proyek sedang dirender; tunggu selesai sebelum mengubah storyboard.");
  }

  const existing = await db.query.projects.findFirst({
    where: eq(projects.id, projectId),
    columns: { style: true },
  });
  if (!existing) throw new Error("Proyek tidak ditemukan.");

  const nextStyle = resolveStyleId(update.style ?? existing.style);
  const now = new Date().toISOString();

  await db
    .update(projects)
    .set({
      title: update.title,
      ...(update.musicVolume !== undefined ? { musicVolume: update.musicVolume } : {}),
      ...(update.sfxVolume !== undefined ? { sfxVolume: update.sfxVolume } : {}),
      style: nextStyle,
      ...(update.aspectRatio !== undefined ? { aspectRatio: update.aspectRatio } : {}),
      ...(update.voice !== undefined ? { voice: update.voice } : {}),
      ...(update.tone !== undefined ? { tone: update.tone } : {}),
      ...(update.speechRate !== undefined ? { speechRate: update.speechRate } : {}),
      ...(update.speechPitch !== undefined ? { speechPitch: update.speechPitch } : {}),
      ...(update.sentencePauseMs !== undefined ? { sentencePauseMs: update.sentencePauseMs } : {}),
      ...(update.scenePauseMs !== undefined ? { scenePauseMs: update.scenePauseMs } : {}),
      updatedAt: now,
    })
    .where(eq(projects.id, projectId));

  // Delete existing scenes.
  await db.delete(scenes).where(eq(scenes.projectId, projectId));

  for (let i = 0; i < update.scenes.length; i++) {
    const scene = update.scenes[i];
    await db.insert(scenes).values({
      id: crypto.randomUUID(),
      projectId,
      order: i,
      narration: scene.narration,
      templateId: scene.templateId,
      onScreenText: JSON.stringify(scene.onScreenText),
      visualParams: JSON.stringify({ ...scene.visualParams, theme: nextStyle }),
      sfxCue: scene.sfxCue,
      ...(scene.image ? { image: scene.image as object } : {}),
      createdAt: now,
      updatedAt: now,
    });
  }

  return db.query.projects.findFirst({ where: eq(projects.id, projectId) });
}
