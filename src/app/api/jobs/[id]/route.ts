import { NextResponse } from "next/server";
import { apiError } from "../../../../lib/api/errors";
import { db } from "../../../../lib/db";
import { renderJobs } from "../../../../lib/db/schema";
import { eq } from "drizzle-orm";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const job = await db.query.renderJobs.findFirst({ where: eq(renderJobs.id, id) });
    if (!job) return NextResponse.json({ error: "Pekerjaan tidak ditemukan." }, { status: 404 });
    return NextResponse.json({
      job: {
        ...job,
        logs: typeof job.logs === "string" ? JSON.parse(job.logs) : job.logs,
        videoUrl: job.status === "done" && job.outputPath ? `/api/jobs/${job.id}/video` : null,
      },
    });
  } catch (error) {
    return apiError(error, 500);
  }
}
