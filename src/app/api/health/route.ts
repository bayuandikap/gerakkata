import { NextResponse } from "next/server";
import { count, eq, desc } from "drizzle-orm";
import { db } from "../../../lib/db";
import { renderJobs } from "../../../lib/db/schema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const [queuedResult, runningResult, lastFinishedResult] = await Promise.all([
    db.select({ count: count() }).from(renderJobs).where(eq(renderJobs.status, "queued")),
    db.select({ count: count() }).from(renderJobs).where(eq(renderJobs.status, "running")),
    db.select({ finishedAt: renderJobs.finishedAt }).from(renderJobs).where(eq(renderJobs.status, "done")).orderBy(desc(renderJobs.finishedAt)).limit(1),
  ]);
  const queued = queuedResult[0]?.count ?? 0;
  const running = runningResult[0]?.count ?? 0;
  const lastFinished = lastFinishedResult[0]?.finishedAt ?? null;

  return NextResponse.json({
    ok: true,
    queued,
    running,
    lastFinishedAt: lastFinished ? new Date(lastFinished as string).toISOString() : null,
    workerHint: queued + running === 0 ? "idle" : "busy",
  });
}
