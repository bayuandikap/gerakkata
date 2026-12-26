import type { PrismaClient } from "../../../generated/prisma/client";
import { prisma as defaultPrisma } from "../db";
import {
  AspectRatioSchema,
  DurationSchema,
  LanguageSchema,
  SceneSchema,
  StoryboardSchema,
  ThemeSchema,
  type Scene,
  type Storyboard,
} from "./schema";
import { z } from "zod";

export const VOICES = [
  { id: "id-ID-GadisNeural", label: "Gadis (perempuan)" },
  { id: "id-ID-ArdiNeural", label: "Ardi (laki-laki)" },
] as const;

export const VoiceSchema = z.enum(["id-ID-GadisNeural", "id-ID-ArdiNeural"]);

export const CreateProjectSchema = z.object({
  inputText: z.string().trim().min(3, "Ide terlalu pendek").max(4000, "Ide terlalu panjang"),
  durationSec: DurationSchema,
  aspectRatio: AspectRatioSchema,
  style: ThemeSchema,
  language: LanguageSchema.default("id"),
  voice: VoiceSchema.default("id-ID-GadisNeural"),
});

export const UpdateProjectSchema = z.object({
  title: z.string().trim().min(1, "Judul wajib diisi").max(120),
  scenes: z.array(SceneSchema).min(2, "Minimal 2 scene").max(12, "Maksimal 12 scene"),
  musicVolume: z.number().min(0).max(1).optional(),
  sfxVolume: z.number().min(0).max(1).optional(),
  style: ThemeSchema.optional(),
  aspectRatio: AspectRatioSchema.optional(),
  voice: VoiceSchema.optional(),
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
  voice: string;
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
  durationMs: number | null;
  audioPath: string | null;
  wordTimings: unknown;
}

/** Reconstruct and Zod-validate a Storyboard from Project + Scene DB rows. */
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
        onScreenText: scene.onScreenText,
        visualParams: scene.visualParams,
        sfxCue: scene.sfxCue,
      })),
  });
}

/** Create a Project and its ordered Scenes atomically from a validated storyboard. */
export async function createProjectFromStoryboard(
  input: CreateProjectInput,
  storyboard: Storyboard,
  voice?: string,
  db: PrismaClient = defaultPrisma,
) {
  return db.$transaction(async (tx) => {
    const project = await tx.project.create({
      data: {
        title: storyboard.title,
        inputText: input.inputText,
        language: input.language,
        durationSec: input.durationSec,
        aspectRatio: input.aspectRatio,
        style: input.style,
        voice: voice ?? input.voice,
        status: "draft",
      },
    });

    for (let i = 0; i < storyboard.scenes.length; i++) {
      const scene: Scene = storyboard.scenes[i];
      await tx.scene.create({
        data: {
          projectId: project.id,
          order: i,
          narration: scene.narration,
          templateId: scene.templateId,
          onScreenText: scene.onScreenText as object,
          visualParams: scene.visualParams as object,
          sfxCue: scene.sfxCue,
        },
      });
    }
    return project;
  });
}

/** Build a unique " (salinan)" title within the 120-character project limit. */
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

/** Copy a project and its storyboard into a fresh draft without render history. */
export async function duplicateProject(projectId: string, db: PrismaClient = defaultPrisma) {
  return db.$transaction(async (tx) => {
    const source = await tx.project.findUnique({
      where: { id: projectId },
      include: { scenes: { orderBy: { order: "asc" } } },
    });
    if (!source) throw new Error("Proyek tidak ditemukan.");
    const existing = await tx.project.findMany({ select: { title: true } });
    const title = duplicateProjectTitle(
      source.title,
      existing.map((project) => project.title),
    );
    return tx.project.create({
      data: {
        title,
        inputText: source.inputText,
        language: source.language,
        durationSec: source.durationSec,
        aspectRatio: source.aspectRatio,
        style: source.style,
        voice: source.voice,
        musicVolume: source.musicVolume,
        sfxVolume: source.sfxVolume,
        status: "draft",
        scenes: {
          create: source.scenes.map((scene) => ({
            order: scene.order,
            narration: scene.narration,
            templateId: scene.templateId,
            onScreenText: scene.onScreenText as object,
            visualParams: scene.visualParams as object,
            sfxCue: scene.sfxCue,
          })),
        },
      },
    });
  });
}

/** Replace title + scenes atomically; refuse edits while a render job is active. */
export async function updateProjectStoryboard(
  projectId: string,
  update: UpdateProjectInput,
  db: PrismaClient = defaultPrisma,
) {
  return db.$transaction(async (tx) => {
    const active = await tx.renderJob.findFirst({
      where: { projectId, status: { in: ["queued", "running"] } },
    });
    if (active) {
      throw new Error("Proyek sedang dirender; tunggu selesai sebelum mengubah storyboard.");
    }
    const existing = await tx.project.findUnique({ where: { id: projectId }, select: { style: true } });
    if (!existing) throw new Error("Proyek tidak ditemukan.");
    const nextStyle = update.style ?? existing.style;
    await tx.project.update({
      where: { id: projectId },
      data: {
        title: update.title,
        ...(update.musicVolume !== undefined ? { musicVolume: update.musicVolume } : {}),
        ...(update.sfxVolume !== undefined ? { sfxVolume: update.sfxVolume } : {}),
        ...(update.style !== undefined ? { style: update.style } : {}),
        ...(update.aspectRatio !== undefined ? { aspectRatio: update.aspectRatio } : {}),
        ...(update.voice !== undefined ? { voice: update.voice } : {}),
      },
    });
    await tx.scene.deleteMany({ where: { projectId } });
    for (let i = 0; i < update.scenes.length; i++) {
      const scene = update.scenes[i];
      await tx.scene.create({
        data: {
          projectId,
          order: i,
          narration: scene.narration,
          templateId: scene.templateId,
          onScreenText: scene.onScreenText as object,
          visualParams: { ...scene.visualParams, theme: nextStyle } as object,
          sfxCue: scene.sfxCue,
        },
      });
    }
    return tx.project.findUnique({ where: { id: projectId } });
  });
}
