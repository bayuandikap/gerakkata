import { NextResponse } from "next/server";
import { prisma } from "../../../lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Lightweight status endpoint for the UI: queue depth and last worker activity. */
export async function GET() {
  const [queued, running, lastFinished] = await Promise.all([
    prisma.renderJob.count({ where: { status: "queued" } }),
    prisma.renderJob.count({ where: { status: "running" } }),
    prisma.renderJob.findFirst({ where: { status: "done" }, orderBy: { finishedAt: "desc" }, select: { finishedAt: true } }),
  ]);
  return NextResponse.json({
    ok: true,
    queued,
    running,
    lastFinishedAt: lastFinished?.finishedAt?.toISOString() ?? null,
    workerHint: queued + running === 0 ? "idle" : "busy",
  });
}
