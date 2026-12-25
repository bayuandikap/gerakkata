/** Shape shared by project API routes and the client editor. */
export function serializeProject(project: {
  id: string;
  title: string;
  inputText: string;
  language: string;
  durationSec: number;
  aspectRatio: string;
  style: string;
  voice: string;
  status: string;
  createdAt: Date;
  updatedAt: Date;
  scenes: Array<{
    id: string;
    order: number;
    narration: string;
    onScreenText: unknown;
    templateId: string;
    visualParams: unknown;
    sfxCue: string;
    durationMs: number | null;
    wordTimings: unknown;
  }>;
  renderJobs: Array<{
    id: string;
    status: string;
    stage: string;
    progress: number;
    error: string | null;
    outputPath: string | null;
    logs: unknown;
    createdAt: Date;
    finishedAt: Date | null;
  }>;
}) {
  const latestJob = project.renderJobs[0] ?? null;
  return {
    id: project.id,
    title: project.title,
    inputText: project.inputText,
    language: project.language,
    durationSec: project.durationSec,
    aspectRatio: project.aspectRatio,
    style: project.style,
    voice: project.voice,
    status: project.status,
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
    scenes: [...project.scenes]
      .sort((a, b) => a.order - b.order)
      .map((scene) => ({
        id: scene.id,
        order: scene.order,
        narration: scene.narration,
        onScreenText: scene.onScreenText,
        templateId: scene.templateId,
        visualParams: scene.visualParams,
        sfxCue: scene.sfxCue,
        durationMs: scene.durationMs,
        wordTimings: scene.wordTimings,
      })),
    latestJob: latestJob
      ? {
          id: latestJob.id,
          status: latestJob.status,
          stage: latestJob.stage,
          progress: latestJob.progress,
          error: latestJob.error,
          outputPath: latestJob.outputPath,
          logs: latestJob.logs,
          createdAt: latestJob.createdAt.toISOString(),
          finishedAt: latestJob.finishedAt?.toISOString() ?? null,
          videoUrl: latestJob.status === "done" && latestJob.outputPath ? `/api/jobs/${latestJob.id}/video` : null,
        }
      : null,
  };
}

export const PROJECT_INCLUDE = {
  scenes: { orderBy: { order: "asc" as const } },
  renderJobs: { orderBy: { createdAt: "desc" as const }, take: 1 },
};
