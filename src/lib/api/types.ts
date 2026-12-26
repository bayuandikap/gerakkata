export interface SceneDto {
  id: string;
  order: number;
  narration: string;
  onScreenText: Record<string, unknown>;
  templateId: string;
  visualParams: Record<string, unknown>;
  sfxCue: string;
  durationMs: number | null;
  wordTimings: unknown;
}

export interface JobDto {
  id: string;
  status: string;
  stage: string;
  progress: number;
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
  voice: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  scenes: SceneDto[];
  latestJob: JobDto | null;
  recentJobs: JobDto[];
}

export interface EditableScene {
  key: string;
  templateId: string;
  narration: string;
  onScreenText: Record<string, unknown>;
  visualParams: Record<string, unknown>;
  sfxCue: string;
}
