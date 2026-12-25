import { NextResponse } from "next/server";
import { apiError } from "../../../../lib/api/errors";
import { prisma } from "../../../../lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const job = await prisma.renderJob.findUnique({ where: { id } });
    if (!job) return NextResponse.json({ error: "Pekerjaan tidak ditemukan." }, { status: 404 });
    return NextResponse.json({
      job: {
        ...job,
        videoUrl: job.status === "done" && job.outputPath ? `/api/jobs/${job.id}/video` : null,
      },
    });
  } catch (error) {
    return apiError(error, 500);
  }
}
