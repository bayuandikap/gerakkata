import { z } from "zod";
import type { PrismaClient } from "../../../generated/prisma/client";
import { prisma as defaultPrisma } from "../db";
import { clampAudioVolume, DEFAULT_MUSIC_VOLUME, DEFAULT_SFX_VOLUME } from "../media/audio-settings";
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
import {
  AspectRatioSchema,
  DurationSchema,
  LanguageSchema,
  SceneSchema,
  ThemeSchema,
  ToneSchema,
  type Scene,
} from "./schema";
import { DEFAULT_TONE, resolveTone } from "./tone";
import { storyboardFromDb, VoiceSchema, type DbProject, type DbScene } from "./project";

export const TRANSFER_FORMAT = "gerakkata.storyboard" as const;
export const TRANSFER_VERSION = 1 as const;

export const StoryboardTransferSchema = z
  .object({
    format: z.literal(TRANSFER_FORMAT),
    version: z.literal(TRANSFER_VERSION),
    title: z.string().trim().min(1, "Judul wajib diisi").max(120),
    inputText: z.string().trim().min(3, "Ide terlalu pendek").max(4000, "Ide terlalu panjang"),
    language: LanguageSchema,
    durationSec: DurationSchema,
    aspectRatio: AspectRatioSchema,
    style: ThemeSchema,
    tone: ToneSchema.default(DEFAULT_TONE),
    voice: VoiceSchema,
    musicVolume: z.number().min(0).max(1).default(DEFAULT_MUSIC_VOLUME),
    sfxVolume: z.number().min(0).max(1).default(DEFAULT_SFX_VOLUME),
    speechRate: z.number().int().min(MIN_SPEECH_RATE).max(MAX_SPEECH_RATE).default(DEFAULT_SPEECH_RATE),
    speechPitch: z.number().int().min(MIN_SPEECH_PITCH).max(MAX_SPEECH_PITCH).default(DEFAULT_SPEECH_PITCH),
    sentencePauseMs: z.number().int().min(MIN_SENTENCE_PAUSE_MS).max(MAX_SENTENCE_PAUSE_MS).default(DEFAULT_SENTENCE_PAUSE_MS),
    scenePauseMs: z.number().int().min(MIN_SCENE_PAUSE_MS).max(MAX_SCENE_PAUSE_MS).default(DEFAULT_SCENE_PAUSE_MS),
    scenes: z.array(SceneSchema).min(2, "Minimal 2 scene").max(12, "Maksimal 12 scene"),
  })
  .strict();

export type StoryboardTransfer = z.infer<typeof StoryboardTransferSchema>;

export interface TransferProjectSource extends DbProject {
  musicVolume: number;
  sfxVolume: number;
}

export type TransferSceneSource = DbScene;

/** Build a portable, validated JSON snapshot of a saved project storyboard. */
export function buildStoryboardTransfer(
  project: TransferProjectSource & { scenes: TransferSceneSource[] },
): StoryboardTransfer {
  const storyboard = storyboardFromDb(project, project.scenes);
  return StoryboardTransferSchema.parse({
    format: TRANSFER_FORMAT,
    version: TRANSFER_VERSION,
    title: storyboard.title,
    inputText: project.inputText,
    language: storyboard.language,
    durationSec: project.durationSec,
    aspectRatio: storyboard.aspectRatio,
    style: storyboard.style,
    tone: resolveTone(project.tone),
    voice: project.voice,
    musicVolume: clampAudioVolume(project.musicVolume, DEFAULT_MUSIC_VOLUME),
    sfxVolume: clampAudioVolume(project.sfxVolume, DEFAULT_SFX_VOLUME),
    ...clampSpeechSettings(project),
    scenes: storyboard.scenes,
  });
}

/** Parse an imported payload, normalize ordering/ids, and align scene themes with the project. */
export function parseStoryboardTransfer(value: unknown): StoryboardTransfer {
  const parsed = StoryboardTransferSchema.parse(value);
  const scenes: Scene[] = parsed.scenes.map((scene, index) => ({
    ...scene,
    id: `scene-${index + 1}`,
    visualParams: { ...scene.visualParams, theme: parsed.style },
  })) as Scene[];
  return { ...parsed, scenes };
}

/** Create a fresh draft project from a validated transfer without touching render history. */
export async function importStoryboardTransfer(
  transfer: StoryboardTransfer,
  db: PrismaClient = defaultPrisma,
) {
  const normalized = parseStoryboardTransfer(transfer);
  return db.$transaction(async (tx) => {
    const project = await tx.project.create({
      data: {
        title: normalized.title,
        inputText: normalized.inputText,
        language: normalized.language,
        durationSec: normalized.durationSec,
        aspectRatio: normalized.aspectRatio,
        style: normalized.style,
        tone: normalized.tone,
        voice: normalized.voice,
        musicVolume: normalized.musicVolume,
        sfxVolume: normalized.sfxVolume,
        speechRate: normalized.speechRate,
        speechPitch: normalized.speechPitch,
        sentencePauseMs: normalized.sentencePauseMs,
        scenePauseMs: normalized.scenePauseMs,
        status: "draft",
      },
    });
    for (let i = 0; i < normalized.scenes.length; i++) {
      const scene = normalized.scenes[i];
      await tx.scene.create({
        data: {
          projectId: project.id,
          order: i,
          narration: scene.narration,
          templateId: scene.templateId,
          onScreenText: scene.onScreenText as object,
          visualParams: scene.visualParams as object,
          sfxCue: scene.sfxCue,
          ...(scene.image ? { image: scene.image as object } : {}),
        },
      });
    }
    return project;
  });
}

/** Build a safe ASCII download filename for an exported storyboard. */
export function exportFilename(title: string): string {
  const slug = title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return `${slug || "proyek"}.gerakkata.json`;
}
