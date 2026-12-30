import { NextResponse } from "next/server";
import { db } from "../../../lib/db";
import { renderJobs, projects, scenes, appSettings } from "../../../lib/db/schema";
import { eq, asc, and, inArray } from "drizzle-orm";
import { updateJobProgress, completeJob, failJob, resetStaleJobs, failStaleRunningJobs } from "../../../lib/jobs/queue";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { action } = body;

    switch (action) {
      case "claim": {
        const candidate = await db.query.renderJobs.findFirst({
          where: eq(renderJobs.status, "queued"),
          orderBy: asc(renderJobs.createdAt),
        });
        if (!candidate) return NextResponse.json({ job: null });

        await db
          .update(renderJobs)
          .set({ status: "running", stage: "tts", progress: 5, startedAt: new Date().toISOString(), error: null, updatedAt: new Date().toISOString() })
          .where(and(eq(renderJobs.id, candidate.id), eq(renderJobs.status, "queued")));

        const updated = await db.query.renderJobs.findFirst({ where: eq(renderJobs.id, candidate.id) });
        if (updated?.status !== "running") return NextResponse.json({ job: null });

        const project = await db.query.projects.findFirst({ where: eq(projects.id, updated.projectId) });
        const projectScenes = await db.query.scenes.findMany({ where: eq(scenes.projectId, updated.projectId), orderBy: asc(scenes.order) });

        return NextResponse.json({ job: updated, project, scenes: projectScenes });
      }

      case "progress": {
        const { jobId, stage, progress, logs } = body;
        const data: any = { stage, progress: Math.min(100, Math.max(0, Math.round(progress))), updatedAt: new Date().toISOString() };
        if (logs) data.logs = JSON.stringify(logs);
        const result = await db.update(renderJobs).set(data).where(and(eq(renderJobs.id, jobId), eq(renderJobs.status, "running")));
        return NextResponse.json({ ok: true, count: 1 });
      }

      case "complete": {
        const { jobId, outputPath } = body;
        const job = await db.query.renderJobs.findFirst({ where: eq(renderJobs.id, jobId) });
        if (!job || job.status !== "running") return NextResponse.json({ error: "not running" }, { status: 409 });
        const now = new Date().toISOString();
        await db.update(renderJobs).set({ status: "done", stage: "done", progress: 100, outputPath, finishedAt: now, updatedAt: now }).where(eq(renderJobs.id, jobId));
        await db.update(projects).set({ status: "done", updatedAt: now }).where(eq(projects.id, job.projectId));
        return NextResponse.json({ ok: true });
      }

      case "fail": {
        const { jobId, message } = body;
        const job = await db.query.renderJobs.findFirst({ where: eq(renderJobs.id, jobId) });
        if (!job) return NextResponse.json({ error: "not found" }, { status: 404 });
        if (job.status !== "queued" && job.status !== "running") return NextResponse.json({ ok: true });
        const now = new Date().toISOString();
        await db.update(renderJobs).set({ status: "failed", stage: "failed", error: (message ?? "").slice(0, 1000), finishedAt: now, updatedAt: now }).where(eq(renderJobs.id, jobId));
        await db.update(projects).set({ status: "failed", updatedAt: now }).where(eq(projects.id, job.projectId));
        return NextResponse.json({ ok: true });
      }

      case "assert-running": {
        const { jobId } = body;
        const job = await db.query.renderJobs.findFirst({ where: eq(renderJobs.id, jobId), columns: { status: true } });
        if (!job) return NextResponse.json({ running: false });
        return NextResponse.json({ running: job.status === "running" });
      }

      case "reset-stale": {
        const result = await resetStaleJobs();
        return NextResponse.json(result);
      }

      case "fail-stale-running": {
        const count = await failStaleRunningJobs(body.staleAfterMs);
        return NextResponse.json({ count });
      }

      case "get-job": {
        const { jobId } = body;
        const job = await db.query.renderJobs.findFirst({ where: eq(renderJobs.id, jobId) });
        return NextResponse.json({ job });
      }

      case "get-project": {
        const { projectId } = body;
        const project = await db.query.projects.findFirst({ where: eq(projects.id, projectId) });
        return NextResponse.json({ project });
      }

      case "get-scenes": {
        const { projectId } = body;
        const projectScenes = await db.query.scenes.findMany({ where: eq(scenes.projectId, projectId), orderBy: asc(scenes.order) });
        return NextResponse.json({ scenes: projectScenes });
      }

      case "get-pronunciations": {
        const settings = await db.query.appSettings.findFirst({ where: eq(appSettings.key, "pronunciations") });
        const value = settings?.value ? JSON.parse(settings.value) : [];
        return NextResponse.json({ pronunciations: value });
      }

      case "update-scene": {
        const { sceneId, durationMs, audioPath, wordTimings } = body;
        await db.update(scenes).set({ durationMs, audioPath, wordTimings: typeof wordTimings === "string" ? wordTimings : JSON.stringify(wordTimings), updatedAt: new Date().toISOString() }).where(eq(scenes.id, sceneId));
        return NextResponse.json({ ok: true });
      }

      default:
        return NextResponse.json({ error: "unknown action" }, { status: 400 });
    }
  } catch (error: any) {
    return NextResponse.json({ error: error?.message ?? String(error) }, { status: 500 });
  }
}
