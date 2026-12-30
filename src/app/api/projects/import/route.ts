import { NextResponse } from "next/server";
import { apiError } from "../../../../lib/api/errors";
import { serializeProject } from "../../../../lib/api/serialize";
import { db } from "../../../../lib/db";
import { projects, scenes, renderJobs } from "../../../../lib/db/schema";
import { eq, asc, desc } from "drizzle-orm";
import { importStoryboardTransfer, parseStoryboardTransfer } from "../../../../lib/storyboard/transfer";

export const runtime = "nodejs";

/** Create a fresh draft project from an exported storyboard JSON payload. */
export async function POST(request: Request) {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Berkas bukan JSON yang valid." }, { status: 400 });
    }
    const transfer = parseStoryboardTransfer(body);
    const created = await importStoryboardTransfer(transfer);
    const project = await db.query.projects.findFirst({ where: eq(projects.id, created.id) });
    const projectScenes = await db.query.scenes.findMany({ where: eq(scenes.projectId, created.id), orderBy: asc(scenes.order) });
    const projectJobs = await db.query.renderJobs.findMany({ where: eq(renderJobs.projectId, created.id), orderBy: desc(renderJobs.createdAt), limit: 5 });
    const full = { ...project, scenes: projectScenes, renderJobs: projectJobs };
    return NextResponse.json({ project: serializeProject(full) }, { status: 201 });
  } catch (error) {
    return apiError(error, 400);
  }
}
