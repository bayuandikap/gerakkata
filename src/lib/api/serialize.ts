import { resolveStyleId } from "../styles/registry";
import type { JobDto } from "./types";

interface JobRecord {
  id: string;
  status: string;
  stage: string;
  progress: number;
  quality: string;
  aspectRatio: string;
  error: string | null;
  outputPath: string | null;
  logs: unknown;
  createdAt: Date | string;
  startedAt: Date | string | null;
  finishedAt: Date | string | null;
}

function toDate(v: unknown): Date {
  if (v instanceof Date) return v;
  return new Date(v as string);
}

function serializeJob(job: JobRecord): JobDto {
  return {
    id: job.id,
    status: job.status,
    stage: job.stage,
    progress: job.progress,
    quality: job.quality === "full" ? "full" : "test",
    aspectRatio: job.aspectRatio === "16:9" ? "16:9" : "9:16",
    error: job.error,
    outputPath: job.outputPath,
    logs: job.logs,
    createdAt: toDate(job.createdAt).toISOString(),
    startedAt: job.startedAt ? toDate(job.startedAt).toISOString() : null,
    finishedAt: job.finishedAt ? toDate(job.finishedAt).toISOString() : null,
    videoUrl: job.status === "done" && job.outputPath ? `/api/jobs/${job.id}/video` : null,
  };
}

/** Parse a JSON-encoded field without throwing; invalid strings pass through. */
function parseJsonField(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

/** Parse an image field without throwing; invalid strings become null. */
function parseImageField(value: unknown): unknown {
  if (value == null) return null;
  if (typeof value === "string") {
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  }
  return value;
}

/** Shape shared by project API routes and the client editor. */
export function serializeProject(project: {
  id: string;
  title: string;
  inputText: string;
  language: string;
  durationSec: number;
  aspectRatio: string;
  style: string;
  tone: string;
  voice: string;
  musicVolume: number;
  sfxVolume: number;
  speechRate: number;
  speechPitch: number;
  sentencePauseMs: number;
  scenePauseMs: number;
  status: string;
  createdAt: Date | string;
  updatedAt: Date | string;
  scenes: Array<{
    id: string;
    order: number;
    narration: string;
    onScreenText: unknown;
    templateId: string;
    visualParams: unknown;
    sfxCue: string;
    image: unknown;
    durationMs: number | null;
    wordTimings: unknown;
  }>;
  renderJobs: JobRecord[];
}) {
  const recentJobs = project.renderJobs.map(serializeJob);
  const latestJob = recentJobs[0] ?? null;
  return {
    id: project.id,
    title: project.title,
    inputText: project.inputText,
    language: project.language,
    durationSec: project.durationSec,
    aspectRatio: project.aspectRatio,
    style: resolveStyleId(project.style),
    tone: project.tone,
    voice: project.voice,
    musicVolume: project.musicVolume,
    sfxVolume: project.sfxVolume,
    speechRate: project.speechRate,
    speechPitch: project.speechPitch,
    sentencePauseMs: project.sentencePauseMs,
    scenePauseMs: project.scenePauseMs,
    status: project.status,
    createdAt: toDate(project.createdAt).toISOString(),
    updatedAt: toDate(project.updatedAt).toISOString(),
    scenes: [...project.scenes]
      .sort((a, b) => a.order - b.order)
      .map((scene) => ({
        id: scene.id,
        order: scene.order,
        narration: scene.narration,
        onScreenText: parseJsonField(scene.onScreenText),
        templateId: scene.templateId,
        visualParams: parseJsonField(scene.visualParams),
        sfxCue: scene.sfxCue,
        image: parseImageField(scene.image),
        durationMs: scene.durationMs,
        wordTimings: scene.wordTimings,
      })),
    latestJob,
    recentJobs,
  };
}

export const PROJECT_INCLUDE = {
  scenes: { orderBy: { order: "asc" as const } },
  renderJobs: { orderBy: { createdAt: "desc" as const }, take: 5 },
};
