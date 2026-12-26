import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "../../../../../lib/api/errors";
import { prisma } from "../../../../../lib/db";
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
    const project = await prisma.project.findUnique({
      where: { id },
      include: { scenes: { orderBy: { order: "asc" } } },
    });
    if (!project) return NextResponse.json({ error: "Proyek tidak ditemukan." }, { status: 404 });

    // Validate the stored storyboard before putting work on the queue.
    storyboardFromDb(project, project.scenes);
    const quality = await parseRenderQuality(request);

    const active = await prisma.renderJob.findFirst({
      where: { projectId: id, status: { in: ["queued", "running"] } },
    });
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
