import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "../generated/prisma/client";
import {
  claimNextJob,
  completeJob,
  enqueueRenderJob,
  failJob,
  failStaleRunningJobs,
  resetStaleJobs,
  updateJobProgress,
} from "../src/lib/jobs/queue";

const MIGRATION = fs.readFileSync(
  path.join(process.cwd(), "prisma", "migrations", "20261225150947_init", "migration.sql"),
  "utf8",
);

let tempDir: string;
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
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "gerakkata-queue-"));
  const file = path.join(tempDir, "test.db");
  const sqlite = new DatabaseSync(file);
  sqlite.exec(MIGRATION);
  sqlite.close();
  db = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: `file:${file}` }) });
});

afterEach(async () => {
  await db.$disconnect();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("SQLite render job queue", () => {
  it("enqueues jobs FIFO and atomically claims them one at a time", async () => {
    const project = await createProject();
    const first = await enqueueRenderJob(project.id, db);
    await enqueueRenderJob(project.id, db);

    const claimed = await claimNextJob(db);
    expect(claimed?.id).toBe(first.id);
    expect(claimed?.status).toBe("running");
    expect(claimed?.stage).toBe("tts");

    const [a, b] = await Promise.all([claimNextJob(db), claimNextJob(db)]);
    expect([a, b].filter(Boolean)).toHaveLength(1);
    expect(await claimNextJob(db)).toBeNull();
  });

  it("updates progress, logs, and marks project done on completion", async () => {
    const project = await createProject();
    await enqueueRenderJob(project.id, db);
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
    const job = await enqueueRenderJob(project.id, db);
    await claimNextJob(db);
    await resetStaleJobs(db);
    const stale = await db.renderJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(stale.status).toBe("failed");
    expect(stale.error).toContain("Worker restarted");

    const second = await enqueueRenderJob(project.id, db);
    await failJob(second.id, "TTS gagal", db);
    const failed = await db.renderJob.findUniqueOrThrow({ where: { id: second.id } });
    expect(failed.error).toBe("TTS gagal");
    expect((await db.project.findUniqueOrThrow({ where: { id: project.id } })).status).toBe("failed");
  });

  it("fails abandoned running jobs after a stale timeout", async () => {
    const project = await createProject();
    const job = await enqueueRenderJob(project.id, db);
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
});
