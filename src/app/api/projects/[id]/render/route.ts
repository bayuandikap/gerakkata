import { NextResponse } from "next/server";
import { apiError } from "../../../../../lib/api/errors";
import { prisma } from "../../../../../lib/db";
import { enqueueRenderJob } from "../../../../../lib/jobs/queue";
import { storyboardFromDb } from "../../../../../lib/storyboard/project";

export const runtime = "nodejs";

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const project = await prisma.project.findUnique({
      where: { id },
      include: { scenes: { orderBy: { order: "asc" } } },
    });
    if (!project) return NextResponse.json({ error: "Proyek tidak ditemukan." }, { status: 404 });

    // Validate the stored storyboard before putting work on the queue.
    storyboardFromDb(project, project.scenes);

    const active = await prisma.renderJob.findFirst({
      where: { projectId: id, status: { in: ["queued", "running"] } },
    });
    if (active) {
      return NextResponse.json(
        { error: "Masih ada render yang berjalan untuk proyek ini.", jobId: active.id },
        { status: 409 },
      );
    }

    const job = await enqueueRenderJob(id);
    return NextResponse.json(
      { job: { ...job, videoUrl: null } },
      { status: 202 },
    );
  } catch (error) {
    return apiError(error, 400);
  }
}
