import type { SceneImage } from "../storyboard/schema";

export type SceneImageDto = SceneImage;

export interface SceneDto {
  id: string;
  order: number;
  narration: string;
  onScreenText: Record<string, unknown>;
  templateId: string;
  visualParams: Record<string, unknown>;
  sfxCue: string;
  image?: SceneImageDto | null;
  durationMs: number | null;
  wordTimings: unknown;
}

export interface JobDto {
  id: string;
  status: string;
  stage: string;
  progress: number;
  quality: "test" | "full";
  aspectRatio: "9:16" | "16:9";
  error: string | null;
  outputPath: string | null;
  logs: unknown;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  videoUrl: string | null;
}

export interface ProjectDto {
  id: string;
  title: string;
  inputText: string;
  language: string;
  durationSec: number;
  aspectRatio: string;
  style: string;
  tone?: string;
  voice: string;
  musicVolume: number;
  sfxVolume: number;
  speechRate?: number;
  speechPitch?: number;
  sentencePauseMs?: number;
  scenePauseMs?: number;
  status: string;
  createdAt: string;
  updatedAt: string;
  scenes: SceneDto[];
  latestJob: JobDto | null;
  recentJobs: JobDto[];
}
