import { db } from "../db";
import { renderJobs, projects, scenes } from "../db/schema";
import { eq, asc, and } from "drizzle-orm";

export interface RenderDbAdapter {
  getJob(jobId: string): Promise<any>;
  getProject(projectId: string): Promise<any>;
  getScenes(projectId: string): Promise<any[]>;
  updateScene(sceneId: string, data: { durationMs?: number; audioPath?: string; wordTimings?: any; image?: any }): Promise<void>;
  updateProgress(jobId: string, stage: string, progress: number, logs?: { lines: string[] }): Promise<{ count: number }>;
  assertRunning(jobId: string): Promise<void>;
  complete(jobId: string, outputPath: string): Promise<void>;
  fail(jobId: string, message: string): Promise<void>;
  getJobStatus(jobId: string): Promise<string | null>;
  getPronunciations(): Promise<any[]>;
}

import { httpDb } from "../../worker/http-db";

export function createHttpAdapter(): RenderDbAdapter {
  return {
    async getJob(jobId) {
      const res = await httpDb.getJob(jobId);
      return res.job;
    },
    async getProject(projectId) {
      const res = await httpDb.getProject(projectId);
      return res.project;
    },
    async getScenes(projectId) {
      const res = await httpDb.getScenes(projectId);
      return res.scenes ?? [];
    },
    async updateScene(sceneId, data) {
      await httpDb.updateScene(sceneId, data);
    },
    async updateProgress(jobId, stage, progress, logs) {
      await httpDb.updateProgress(jobId, stage, progress, logs);
      return { count: 1 };
    },
    async assertRunning(jobId) {
      await httpDb.assertRunning(jobId);
    },
    async complete(jobId, outputPath) {
      await httpDb.completeJob(jobId, outputPath);
    },
    async fail(jobId, message) {
      await httpDb.failJob(jobId, message);
    },
    async getJobStatus(jobId) {
      const res = await httpDb.getJob(jobId);
      return res.job?.status ?? null;
    },
    async getPronunciations() {
      const res = await httpDb.getPronunciations();
      return res.pronunciations ?? [];
    },
  };
}

export function createDrizzleAdapter(): RenderDbAdapter {
  return {
    async getJob(jobId) {
      return db.query.renderJobs.findFirst({ where: eq(renderJobs.id, jobId) });
    },
    async getProject(projectId) {
      return db.query.projects.findFirst({ where: eq(projects.id, projectId) });
    },
    async getScenes(projectId) {
      return db.query.scenes.findMany({ where: eq(scenes.projectId, projectId), orderBy: asc(scenes.order) });
    },
    async updateScene(sceneId, data) {
      const updateData: any = { updatedAt: new Date().toISOString() };
      if (data.durationMs !== undefined) updateData.durationMs = data.durationMs;
      if (data.audioPath !== undefined) updateData.audioPath = data.audioPath;
      if (data.wordTimings !== undefined) updateData.wordTimings = typeof data.wordTimings === "string" ? data.wordTimings : JSON.stringify(data.wordTimings);
      if (data.image !== undefined) updateData.image = typeof data.image === "string" ? data.image : JSON.stringify(data.image);
      await db.update(scenes).set(updateData).where(eq(scenes.id, sceneId));
    },
    async updateProgress(jobId, stage, progress, logs) {
      const data: any = { stage, progress: Math.min(100, Math.max(0, Math.round(progress))), updatedAt: new Date().toISOString() };
      if (logs) data.logs = JSON.stringify(logs);
      const result = await db.update(renderJobs).set(data).where(and(eq(renderJobs.id, jobId), eq(renderJobs.status, "running")));
      return { count: result.changes ?? 1 };
    },
    async assertRunning(jobId) {
      const job = await db.query.renderJobs.findFirst({ where: eq(renderJobs.id, jobId), columns: { status: true } });
      if (!job) throw new Error(`RenderJob not found: ${jobId}`);
      if (job.status !== "running") throw new Error("JobCanceledError");
    },
    async complete(jobId, outputPath) {
      const job = await db.query.renderJobs.findFirst({ where: eq(renderJobs.id, jobId) });
      if (!job) throw new Error(`RenderJob not found: ${jobId}`);
      const now = new Date().toISOString();
      await db.update(renderJobs).set({ status: "done", stage: "done", progress: 100, outputPath, finishedAt: now, updatedAt: now }).where(eq(renderJobs.id, jobId));
      await db.update(projects).set({ status: "done", updatedAt: now }).where(eq(projects.id, job.projectId));
    },
    async fail(jobId, message) {
      const job = await db.query.renderJobs.findFirst({ where: eq(renderJobs.id, jobId) });
      if (!job) throw new Error(`RenderJob not found: ${jobId}`);
      const now = new Date().toISOString();
      await db.update(renderJobs).set({ status: "failed", stage: "failed", error: message.slice(0, 1000), finishedAt: now, updatedAt: now }).where(eq(renderJobs.id, jobId));
      await db.update(projects).set({ status: "failed", updatedAt: now }).where(eq(projects.id, job.projectId));
    },
    async getJobStatus(jobId) {
      const job = await db.query.renderJobs.findFirst({ where: eq(renderJobs.id, jobId), columns: { status: true } });
      return job?.status ?? null;
    },
    async getPronunciations() {
      const { getPronunciations } = await import("../tts/pronunciation-store");
      return getPronunciations(db);
    },
  };
}
