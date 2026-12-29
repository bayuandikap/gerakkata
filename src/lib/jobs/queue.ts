import type { PrismaClient } from "../../../generated/prisma/client";
import { prisma as defaultPrisma } from "../db";
import { normalizeRenderQuality, type RenderQuality } from "../media/resolution";

export type JobStatus = "queued" | "running" | "done" | "failed" | "canceled";
export type JobStage = "queued" | "tts" | "render_scenes" | "compose" | "finalize" | "done" | "failed" | "canceled";

type Db = PrismaClient;

/** Thrown inside the render pipeline when a job has been canceled by the user. */
export class JobCanceledError extends Error {
  constructor(message = "Render dibatalkan oleh pengguna.") {
    super(message);
    this.name = "JobCanceledError";
  }
}

/** Put a new render job at the back of the SQLite queue. */
export async function enqueueRenderJob(
  projectId: string,
  options: { quality?: RenderQuality } = {},
  db: Db = defaultPrisma,
) {
  const project = await db.project.findUnique({ where: { id: projectId } });
  if (!project) throw new Error(`Project not found: ${projectId}`);
  const quality = normalizeRenderQuality(options.quality);
  return db.$transaction(async (tx) => {
    const job = await tx.renderJob.create({
      data: {
        projectId,
        status: "queued",
        stage: "queued",
        progress: 0,
        quality,
        aspectRatio: project.aspectRatio,
      },
    });
    await tx.project.update({ where: { id: projectId }, data: { status: "rendering" } });
    return job;
  });
}

/**
 * Atomically claim the oldest queued job. With a single worker process and a
 * conditional update inside a transaction, no job can be claimed twice.
 */
export async function claimNextJob(db: Db = defaultPrisma) {
  return db.$transaction(async (tx) => {
    const candidate = await tx.renderJob.findFirst({
      where: { status: "queued" },
      orderBy: { createdAt: "asc" },
    });
    if (!candidate) return null;
    const updated = await tx.renderJob.updateMany({
      where: { id: candidate.id, status: "queued" },
      data: { status: "running", stage: "tts", progress: 5, startedAt: new Date(), error: null },
    });
    if (updated.count !== 1) return null;
    return tx.renderJob.findUnique({ where: { id: candidate.id } });
  });
}

/** Only a running job accepts progress updates; canceled jobs stay untouched. */
export async function updateJobProgress(
  jobId: string,
  stage: JobStage,
  progress: number,
  db: Db = defaultPrisma,
  logs?: { lines: string[] },
) {
  return db.renderJob.updateMany({
    where: { id: jobId, status: "running" },
    data: {
      stage,
      progress: Math.min(100, Math.max(0, Math.round(progress))),
      ...(logs ? { logs } : {}),
    },
  });
}

/** Throw JobCanceledError as soon as the job left the `running` state. */
export async function assertJobRunning(jobId: string, db: Db = defaultPrisma): Promise<void> {
  const job = await db.renderJob.findUnique({ where: { id: jobId }, select: { status: true } });
  if (!job) throw new Error(`RenderJob not found: ${jobId}`);
  if (job.status !== "running") throw new JobCanceledError();
}

export async function completeJob(jobId: string, outputPath: string, db: Db = defaultPrisma) {
  return db.$transaction(async (tx) => {
    const updated = await tx.renderJob.updateMany({
      where: { id: jobId, status: "running" },
      data: {
        status: "done",
        stage: "done",
        progress: 100,
        outputPath,
        finishedAt: new Date(),
      },
    });
    if (updated.count !== 1) throw new JobCanceledError();
    const job = await tx.renderJob.findUniqueOrThrow({ where: { id: jobId } });
    await tx.project.update({ where: { id: job.projectId }, data: { status: "done" } });
    return job;
  });
}

export async function failJob(jobId: string, message: string, db: Db = defaultPrisma) {
  return db.$transaction(async (tx) => {
    const job = await tx.renderJob.findUnique({ where: { id: jobId } });
    if (!job) throw new Error(`RenderJob not found: ${jobId}`);
    if (job.status !== "queued" && job.status !== "running") return job;
    const updated = await tx.renderJob.update({
      where: { id: jobId },
      data: {
        status: "failed",
        stage: "failed",
        error: message.slice(0, 1000),
        finishedAt: new Date(),
      },
    });
    await tx.project.update({ where: { id: job.projectId }, data: { status: "failed" } });
    return updated;
  });
}

/**
 * Cancel a queued or running job. Queued jobs are canceled immediately; a
 * running job is marked canceled and the pipeline stops at its next checkpoint.
 */
export async function cancelJob(jobId: string, db: Db = defaultPrisma) {
  return db.$transaction(async (tx) => {
    const job = await tx.renderJob.findUnique({ where: { id: jobId } });
    if (!job) return null;
    if (job.status !== "queued" && job.status !== "running") {
      return { job, canceled: false };
    }
    const updated = await tx.renderJob.update({
      where: { id: jobId },
      data: {
        status: "canceled",
        stage: "canceled",
        error: "Dibatalkan oleh pengguna.",
        finishedAt: new Date(),
      },
    });
    await tx.project.update({ where: { id: job.projectId }, data: { status: "draft" } });
    return { job: updated, canceled: true };
  });
}

/** Called on worker startup: a crashed worker cannot leave a job stuck in `running`. */
export async function resetStaleJobs(db: Db = defaultPrisma) {
  return db.$transaction(async (tx) => {
    const stale = await tx.renderJob.findMany({
      where: { status: "running" },
      select: { id: true, projectId: true },
    });
    for (const job of stale) {
      await tx.renderJob.update({
        where: { id: job.id },
        data: {
          status: "failed",
          stage: "failed",
          error: "Worker restarted before this job finished; please render again.",
          finishedAt: new Date(),
        },
      });
      await tx.project.update({ where: { id: job.projectId }, data: { status: "failed" } });
    }
    return { count: stale.length };
  });
}

/**
 * Fail abandoned `running` jobs whose progress heartbeat stopped updating.
 * Called on every worker poll so a job claimed just before a worker died cannot
 * stay stuck forever even if no restart happens immediately.
 */
export async function failStaleRunningJobs(staleAfterMs = 10 * 60 * 1000, db: Db = defaultPrisma) {
  const cutoff = new Date(Date.now() - staleAfterMs);
  const stale = await db.renderJob.findMany({
    where: { status: "running", updatedAt: { lt: cutoff } },
    select: { id: true },
  });
  for (const job of stale) {
    await failJob(job.id, "Render berhenti tanpa progres; silakan render ulang.", db);
  }
  return stale.length;
}

/**
 * Fail `queued` jobs that no worker picked up within the timeout while the
 * queue is otherwise idle. This prevents a stopped worker from leaving the
 * Render button disabled forever. Queued jobs waiting behind an active running
 * job are left alone because the worker is clearly alive.
 */
export async function failStaleQueuedJobs(staleAfterMs = 2 * 60 * 1000, db: Db = defaultPrisma) {
  const running = await db.renderJob.count({ where: { status: "running" } });
  if (running > 0) return 0;
  const cutoff = new Date(Date.now() - staleAfterMs);
  const stale = await db.renderJob.findMany({
    where: { status: "queued", createdAt: { lt: cutoff } },
    select: { id: true },
  });
  for (const job of stale) {
    await failJob(
      job.id,
      "Antrean tidak diproses worker; jalankan npm run worker lalu render ulang.",
      db,
    );
  }
  return stale.length;
}

/**
 * Safety net used by the web app's health poll (and available to the worker) so
 * abandoned jobs never block the UI indefinitely, even when no worker is alive.
 */
export async function recoverStaleJobs(db: Db = defaultPrisma) {
  const running = await failStaleRunningJobs(undefined, db);
  const queued = await failStaleQueuedJobs(undefined, db);
  return { running, queued };
}

export async function getJob(jobId: string, db: Db = defaultPrisma) {
  return db.renderJob.findUnique({ where: { id: jobId } });
}

export async function listJobsForProject(projectId: string, db: Db = defaultPrisma) {
  return db.renderJob.findMany({
    where: { projectId },
    orderBy: { createdAt: "desc" },
  });
}
