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

export const CreateProjectSchema = z.object({
  inputText: z.string().trim().min(3, "Ide terlalu pendek").max(4000, "Ide terlalu panjang"),
  durationSec: DurationSchema,
  aspectRatio: AspectRatioSchema,
  style: ThemeSchema,
  language: LanguageSchema.default("id"),
  voice: z.enum(["id-ID-GadisNeural", "id-ID-ArdiNeural"]).default("id-ID-GadisNeural"),
});

export const UpdateProjectSchema = z.object({
  title: z.string().trim().min(1, "Judul wajib diisi").max(120),
  scenes: z.array(SceneSchema).min(2, "Minimal 2 scene").max(12, "Maksimal 12 scene"),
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
    await tx.project.update({ where: { id: projectId }, data: { title: update.title } });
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
          visualParams: scene.visualParams as object,
          sfxCue: scene.sfxCue,
        },
      });
    }
    return tx.project.findUnique({ where: { id: projectId } });
  });
}
