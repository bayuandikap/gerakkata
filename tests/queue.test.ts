import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "../generated/prisma/client";
import {
  cancelJob,
  claimNextJob,
  completeJob,
  enqueueRenderJob,
  failJob,
  failStaleQueuedJobs,
  failStaleRunningJobs,
  JobCanceledError,
  recoverStaleJobs,
  resetStaleJobs,
  updateJobProgress,
} from "../src/lib/jobs/queue";
import { createTestDb, type TestDb } from "./helpers/test-db";

let testDb: TestDb;
let db: PrismaClient;

async function createProject(title = "Uji antrean") {
  return db.project.create({
    data: {
      title,
      inputText: "Satu ide untuk pengujian.",
      durationSec: 60,
      aspectRatio: "9:16",
      style: "clean",
      voice: "id-ID-GadisNeural",
    },
  });
}

beforeEach(() => {
  testDb = createTestDb("gerakkata-queue-");
  db = testDb.db;
});

afterEach(async () => {
  await testDb.cleanup();
});

describe("SQLite render job queue", () => {
  it("enqueues jobs FIFO and atomically claims them one at a time", async () => {
    const project = await createProject();
    const first = await enqueueRenderJob(project.id, {}, db);
    expect((await db.project.findUniqueOrThrow({ where: { id: project.id } })).status).toBe("rendering");
    await enqueueRenderJob(project.id, {}, db);

    const claimed = await claimNextJob(db);
    expect(claimed?.id).toBe(first.id);
    expect(claimed?.status).toBe("running");
    expect(claimed?.stage).toBe("tts");

    const [a, b] = await Promise.all([claimNextJob(db), claimNextJob(db)]);
    expect([a, b].filter(Boolean)).toHaveLength(1);
    expect(await claimNextJob(db)).toBeNull();
  });

  it("persists quality and aspect ratio snapshots on queued jobs", async () => {
    const project = await createProject();
    await db.project.update({
      where: { id: project.id },
      data: { aspectRatio: "16:9" },
    });
    const testJob = await enqueueRenderJob(project.id, { quality: "test" }, db);
    const fullJob = await enqueueRenderJob(project.id, { quality: "full" }, db);
    expect(testJob.quality).toBe("test");
    expect(fullJob.quality).toBe("full");
    expect(testJob.aspectRatio).toBe("16:9");
    expect(fullJob.aspectRatio).toBe("16:9");
    const claimed = await claimNextJob(db);
    expect(claimed?.id).toBe(testJob.id);
    expect(claimed?.quality).toBe("test");
    expect(claimed?.aspectRatio).toBe("16:9");
    const stored = await db.renderJob.findUniqueOrThrow({ where: { id: fullJob.id } });
    expect(stored.quality).toBe("full");
  });

  it("updates progress, logs, and marks project done on completion", async () => {
    const project = await createProject();
    await enqueueRenderJob(project.id, {}, db);
    const claimed = await claimNextJob(db);
    if (!claimed) throw new Error("Expected a claimed job");

    await updateJobProgress(claimed.id, "render_scenes", 55, db, { lines: ["Animasi 2/4"] });
    const updated = await db.renderJob.findUniqueOrThrow({ where: { id: claimed.id } });
    expect(updated.progress).toBe(55);
    expect(updated.stage).toBe("render_scenes");
    expect(updated.logs).toEqual({ lines: ["Animasi 2/4"] });

    await completeJob(claimed.id, "job.mp4", db);
    const done = await db.renderJob.findUniqueOrThrow({ where: { id: claimed.id } });
    expect(done.status).toBe("done");
    expect(done.progress).toBe(100);
    expect(done.outputPath).toBe("job.mp4");
    expect((await db.project.findUniqueOrThrow({ where: { id: project.id } })).status).toBe("done");
  });

  it("records failures and resets stale running jobs on worker restart", async () => {
    const project = await createProject();
    const job = await enqueueRenderJob(project.id, {}, db);
    await claimNextJob(db);
    const reset = await resetStaleJobs(db);
    expect(reset.count).toBe(1);
    const stale = await db.renderJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(stale.status).toBe("failed");
    expect(stale.error).toContain("Worker restarted");
    expect((await db.project.findUniqueOrThrow({ where: { id: project.id } })).status).toBe("failed");

    const second = await enqueueRenderJob(project.id, {}, db);
    await failJob(second.id, "TTS gagal", db);
    const failed = await db.renderJob.findUniqueOrThrow({ where: { id: second.id } });
    expect(failed.error).toBe("TTS gagal");
    expect((await db.project.findUniqueOrThrow({ where: { id: project.id } })).status).toBe("failed");
  });

  it("fails abandoned running jobs after a stale timeout", async () => {
    const project = await createProject();
    const job = await enqueueRenderJob(project.id, {}, db);
    await claimNextJob(db);
    await db.renderJob.update({
      where: { id: job.id },
      data: { updatedAt: new Date(Date.now() - 11 * 60 * 1000) },
    });
    const count = await failStaleRunningJobs(10 * 60 * 1000, db);
    expect(count).toBe(1);
    const failed = await db.renderJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(failed.status).toBe("failed");
    expect(failed.error).toContain("berhenti tanpa progres");
  });

  it("fails abandoned queued jobs when no worker is running, but keeps fresh or waiting ones", async () => {
    const busyProject = await createProject("Sedang dirender");
    const runningJob = await enqueueRenderJob(busyProject.id, {}, db);
    await claimNextJob(db);

    const waitingProject = await createProject("Menunggu");
    const waiting = await enqueueRenderJob(waitingProject.id, {}, db);
    await db.renderJob.update({
      where: { id: waiting.id },
      data: { createdAt: new Date(Date.now() - 3 * 60 * 1000) },
    });
    // While another job is running, queued work is waiting (not abandoned).
    expect(await failStaleQueuedJobs(2 * 60 * 1000, db)).toBe(0);
    expect((await db.renderJob.findUniqueOrThrow({ where: { id: waiting.id } })).status).toBe("queued");

    // Once the queue is idle, old queued jobs fail while fresh queued jobs stay.
    await cancelJob(runningJob.id, db);
    const freshProject = await createProject("Baru");
    const fresh = await enqueueRenderJob(freshProject.id, {}, db);
    expect(await failStaleQueuedJobs(2 * 60 * 1000, db)).toBe(1);
    const failed = await db.renderJob.findUniqueOrThrow({ where: { id: waiting.id } });
    expect(failed.status).toBe("failed");
    expect(failed.error).toContain("worker");
    expect((await db.project.findUniqueOrThrow({ where: { id: waitingProject.id } })).status).toBe("failed");
    expect((await db.renderJob.findUniqueOrThrow({ where: { id: fresh.id } })).status).toBe("queued");
  });

  it("recovers both stale running and stale queued jobs", async () => {
    const runningProject = await createProject("Running macet");
    const runningJob = await enqueueRenderJob(runningProject.id, {}, db);
    await claimNextJob(db);
    await db.renderJob.update({
      where: { id: runningJob.id },
      data: { updatedAt: new Date(Date.now() - 11 * 60 * 1000) },
    });
    const queuedProject = await createProject("Queued macet");
    const queuedJob = await enqueueRenderJob(queuedProject.id, {}, db);
    await db.renderJob.update({
      where: { id: queuedJob.id },
      data: { createdAt: new Date(Date.now() - 3 * 60 * 1000) },
    });
    const result = await recoverStaleJobs(db);
    expect(result).toEqual({ running: 1, queued: 1 });
    expect((await db.renderJob.findUniqueOrThrow({ where: { id: runningJob.id } })).status).toBe("failed");
    expect((await db.renderJob.findUniqueOrThrow({ where: { id: queuedJob.id } })).status).toBe("failed");
  });

  it("cancels a queued job immediately and removes it from the queue", async () => {
    const project = await createProject();
    const job = await enqueueRenderJob(project.id, {}, db);
    const result = await cancelJob(job.id, db);
    expect(result?.canceled).toBe(true);
    expect(result?.job.status).toBe("canceled");
    expect(result?.job.stage).toBe("canceled");
    expect(result?.job.finishedAt).toBeInstanceOf(Date);
    expect(await claimNextJob(db)).toBeNull();
    expect((await db.project.findUniqueOrThrow({ where: { id: project.id } })).status).toBe("draft");
  });

  it("cancels a running job and blocks further progress, completion, or failure", async () => {
    const project = await createProject();
    const job = await enqueueRenderJob(project.id, {}, db);
    await claimNextJob(db);
    const result = await cancelJob(job.id, db);
    expect(result?.canceled).toBe(true);
    expect(result?.job.status).toBe("canceled");

    const progress = await updateJobProgress(job.id, "compose", 80, db);
    expect(progress.count).toBe(0);
    await expect(completeJob(job.id, "late.mp4", db)).rejects.toBeInstanceOf(JobCanceledError);
    const afterFail = await failJob(job.id, "should not overwrite", db);
    expect(afterFail.status).toBe("canceled");
    const stored = await db.renderJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(stored.status).toBe("canceled");
    expect(stored.outputPath).toBeNull();
    expect(stored.error).toBe("Dibatalkan oleh pengguna.");
    expect((await db.project.findUniqueOrThrow({ where: { id: project.id } })).status).toBe("draft");
  });

  it("refuses to cancel a finished job", async () => {
    const project = await createProject();
    const job = await enqueueRenderJob(project.id, {}, db);
    await claimNextJob(db);
    await completeJob(job.id, "done.mp4", db);
    const result = await cancelJob(job.id, db);
    expect(result?.canceled).toBe(false);
    expect(result?.job.status).toBe("done");
  });
});
