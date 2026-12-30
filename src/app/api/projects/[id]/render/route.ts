import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "../../../../../lib/api/errors";
import { db } from "../../../../../lib/db";
import { projects, scenes, renderJobs } from "../../../../../lib/db/schema";
import { eq, asc, inArray } from "drizzle-orm";
import { enqueueRenderJob } from "../../../../../lib/jobs/queue";
import {
  normalizeRenderQuality,
  RenderQualitySchema,
  type RenderQuality,
} from "../../../../../lib/media/resolution";
import { storyboardFromDb } from "../../../../../lib/storyboard/project";

export const runtime = "nodejs";

const RenderRequestSchema = z.object({ quality: RenderQualitySchema.optional() }).strict();

async function parseRenderQuality(request: Request): Promise<RenderQuality> {
  const text = await request.text();
  if (!text.trim()) return normalizeRenderQuality(undefined);
  const body = RenderRequestSchema.parse(JSON.parse(text));
  return normalizeRenderQuality(body.quality);
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const project = await db.query.projects.findFirst({ where: eq(projects.id, id) });
    if (project) {
      const projectScenes = await db.query.scenes.findMany({ where: eq(scenes.projectId, id), orderBy: asc(scenes.order) });
      (project as any).scenes = projectScenes;
    }
    if (!project) return NextResponse.json({ error: "Proyek tidak ditemukan." }, { status: 404 });

    // Validate the stored storyboard before putting work on the queue.
    storyboardFromDb(project, project.scenes);
    const quality = await parseRenderQuality(request);

    const activeJobs = await db.query.renderJobs.findMany({ where: eq(renderJobs.projectId, id) });
    const active = activeJobs.find((j: any) => j.status === "queued" || j.status === "running");
    if (active) {
      return NextResponse.json(
        { error: "Masih ada render yang berjalan untuk proyek ini.", jobId: active.id },
        { status: 409 },
      );
    }

    const job = await enqueueRenderJob(id, { quality });
    return NextResponse.json(
      { job: { ...job, videoUrl: null } },
      { status: 202 },
    );
  } catch (error) {
    return apiError(error, 400);
  }
}
