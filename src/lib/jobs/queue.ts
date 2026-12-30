import { eq, and, asc, desc, lt, inArray, sql } from "drizzle-orm";
import { db as globalDb } from "../db";
import { renderJobs, projects } from "../db/schema";
import { normalizeRenderQuality, type RenderQuality } from "../media/resolution";

export type JobStatus = "queued" | "running" | "done" | "failed" | "canceled";
export type JobStage = "queued" | "tts" | "render_scenes" | "compose" | "finalize" | "done" | "failed" | "canceled";

export class JobCanceledError extends Error {
  constructor(message = "Render dibatalkan oleh pengguna.") {
    super(message);
    this.name = "JobCanceledError";
  }
}

function D(dbInstance?: any) {
  return dbInstance ?? globalDb;
}

export async function enqueueRenderJob(
  projectId: string,
  options: { quality?: RenderQuality } = {},
  dbInstance?: any,
) {
  const d = D(dbInstance);
  const project = await d.query.projects.findFirst({ where: eq(projects.id, projectId) });
  if (!project) throw new Error(`Project not found: ${projectId}`);
  const quality = normalizeRenderQuality(options.quality);

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await d.insert(renderJobs).values({
    id,
    projectId,
    status: "queued",
    stage: "queued",
    progress: 0,
    quality,
    aspectRatio: project.aspectRatio,
    createdAt: now,
    updatedAt: now,
  });
  await d.update(projects).set({ status: "rendering", updatedAt: now }).where(eq(projects.id, projectId));

  return d.query.renderJobs.findFirst({ where: eq(renderJobs.id, id) });
}

export async function claimNextJob(dbInstance?: any) {
  const d = D(dbInstance);
  const candidate = await d.query.renderJobs.findFirst({
    where: eq(renderJobs.status, "queued"),
    orderBy: asc(renderJobs.createdAt),
  });
  if (!candidate) return null;

  await d
    .update(renderJobs)
    .set({ status: "running", stage: "tts", progress: 5, startedAt: new Date().toISOString(), error: null, updatedAt: new Date().toISOString() })
    .where(and(eq(renderJobs.id, candidate.id), eq(renderJobs.status, "queued")));

  const updated = await d.query.renderJobs.findFirst({ where: eq(renderJobs.id, candidate.id) });
  if (updated?.status !== "running") return null;
  return updated;
}

export async function updateJobProgress(
  jobId: string,
  stage: JobStage,
  progress: number,
  dbInstance?: any,
  logs?: { lines: string[] },
) {
  const d = D(dbInstance);
  const data: any = {
    stage,
    progress: Math.min(100, Math.max(0, Math.round(progress))),
    updatedAt: new Date().toISOString(),
  };
  if (logs) data.logs = JSON.stringify(logs);
  return d
    .update(renderJobs)
    .set(data)
    .where(and(eq(renderJobs.id, jobId), eq(renderJobs.status, "running")));
}

export async function assertJobRunning(jobId: string, dbInstance?: any): Promise<void> {
  const d = D(dbInstance);
  const job = await d.query.renderJobs.findFirst({
    where: eq(renderJobs.id, jobId),
    columns: { status: true },
  });
  if (!job) throw new Error(`RenderJob not found: ${jobId}`);
  if (job.status !== "running") throw new JobCanceledError();
}

export async function completeJob(jobId: string, outputPath: string, dbInstance?: any) {
  const d = D(dbInstance);
  const job = await d.query.renderJobs.findFirst({ where: eq(renderJobs.id, jobId) });
  if (!job) throw new Error(`RenderJob not found: ${jobId}`);
  if (job.status !== "running") throw new JobCanceledError();

  const now = new Date().toISOString();
  await d
    .update(renderJobs)
    .set({ status: "done", stage: "done", progress: 100, outputPath, finishedAt: now, updatedAt: now })
    .where(and(eq(renderJobs.id, jobId), eq(renderJobs.status, "running")));

  await d.update(projects).set({ status: "done", updatedAt: now }).where(eq(projects.id, job.projectId));

  return d.query.renderJobs.findFirst({ where: eq(renderJobs.id, jobId) });
}

export async function failJob(jobId: string, message: string, dbInstance?: any) {
  const d = D(dbInstance);
  const job = await d.query.renderJobs.findFirst({ where: eq(renderJobs.id, jobId) });
  if (!job) throw new Error(`RenderJob not found: ${jobId}`);
  if (job.status !== "queued" && job.status !== "running") return job;

  const now = new Date().toISOString();
  await d
    .update(renderJobs)
    .set({ status: "failed", stage: "failed", error: message.slice(0, 1000), finishedAt: now, updatedAt: now })
    .where(eq(renderJobs.id, jobId));
  await d.update(projects).set({ status: "failed", updatedAt: now }).where(eq(projects.id, job.projectId));

  return d.query.renderJobs.findFirst({ where: eq(renderJobs.id, jobId) });
}

export async function cancelJob(jobId: string, dbInstance?: any) {
  const d = D(dbInstance);
  const job = await d.query.renderJobs.findFirst({ where: eq(renderJobs.id, jobId) });
  if (!job) return null;
  if (job.status !== "queued" && job.status !== "running") {
    return { job, canceled: false };
  }

  const now = new Date().toISOString();
  await d
    .update(renderJobs)
    .set({ status: "canceled", stage: "canceled", error: "Dibatalkan oleh pengguna.", finishedAt: now, updatedAt: now })
    .where(eq(renderJobs.id, jobId));
  await d.update(projects).set({ status: "draft", updatedAt: now }).where(eq(projects.id, job.projectId));

  const updated = await d.query.renderJobs.findFirst({ where: eq(renderJobs.id, jobId) });
  return { job: updated, canceled: true };
}

export async function resetStaleJobs(dbInstance?: any) {
  const d = D(dbInstance);
  const stale = await d.query.renderJobs.findMany({
    where: eq(renderJobs.status, "running"),
  });
  const now = new Date().toISOString();
  for (const job of stale) {
    await d
      .update(renderJobs)
      .set({ status: "failed", stage: "failed", error: "Worker restarted before this job finished; please render again.", finishedAt: now, updatedAt: now })
      .where(eq(renderJobs.id, job.id));
    await d.update(projects).set({ status: "failed", updatedAt: now }).where(eq(projects.id, job.projectId));
  }
  return { count: stale.length };
}

export async function failStaleRunningJobs(staleAfterMs = 10 * 60 * 1000, dbInstance?: any) {
  const d = D(dbInstance);
  const cutoff = new Date(Date.now() - staleAfterMs).toISOString();
  const stale = await d.query.renderJobs.findMany({
    where: and(eq(renderJobs.status, "running"), lt(renderJobs.updatedAt, cutoff)),
  });
  for (const job of stale) {
    await failJob(job.id, "Render berhenti tanpa progres; silakan render ulang.", dbInstance);
  }
  return stale.length;
}

export async function failStaleQueuedJobs(staleAfterMs = 2 * 60 * 1000, dbInstance?: any) {
  const d = D(dbInstance);
  const running = await d.query.renderJobs.findMany({
    where: eq(renderJobs.status, "running"),
  });
  if (running.length > 0) return 0;

  const cutoff = new Date(Date.now() - staleAfterMs).toISOString();
  const stale = await d.query.renderJobs.findMany({
    where: and(eq(renderJobs.status, "queued"), lt(renderJobs.createdAt, cutoff)),
  });
  for (const job of stale) {
    await failJob(job.id, "Antrean tidak diproses worker; jalankan npm run worker lalu render ulang.", dbInstance);
  }
  return stale.length;
}

export async function recoverStaleJobs(dbInstance?: any) {
  const running = await failStaleRunningJobs(undefined, dbInstance);
  const queued = await failStaleQueuedJobs(undefined, dbInstance);
  return { running, queued };
}

export async function getJob(jobId: string, dbInstance?: any) {
  const d = D(dbInstance);
  return d.query.renderJobs.findFirst({ where: eq(renderJobs.id, jobId) });
}

export async function listJobsForProject(projectId: string, dbInstance?: any) {
  const d = D(dbInstance);
  return d.query.renderJobs.findMany({
    where: eq(renderJobs.projectId, projectId),
    orderBy: desc(renderJobs.createdAt),
  });
}
