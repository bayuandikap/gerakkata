import { NextResponse } from "next/server";
import { apiError } from "../../../../../lib/api/errors";
import { prisma } from "../../../../../lib/db";
import { cancelJob } from "../../../../../lib/jobs/queue";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Cancel a queued or running render job for the single-user UI. */
export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const result = await cancelJob(id);
    if (!result) return NextResponse.json({ error: "Pekerjaan tidak ditemukan." }, { status: 404 });
    if (!result.canceled) {
      return NextResponse.json(
        { error: "Pekerjaan ini sudah selesai dan tidak bisa dibatalkan.", job: result.job },
        { status: 409 },
      );
    }
    return NextResponse.json({ job: { ...result.job, videoUrl: null } });
  } catch (error) {
    return apiError(error, 400);
  }
}
