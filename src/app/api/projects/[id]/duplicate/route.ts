import { NextResponse } from "next/server";
import { apiError } from "../../../../../lib/api/errors";
import { serializeProject } from "../../../../../lib/api/serialize";
import { db } from "../../../../../lib/db";
import { projects, scenes, renderJobs } from "../../../../../lib/db/schema";
import { eq, asc, desc } from "drizzle-orm";
import { duplicateProject } from "../../../../../lib/storyboard/project";

export const runtime = "nodejs";

/** Duplicate a project's current saved storyboard into a fresh draft. */
export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const copy = await duplicateProject(id);
    const project = await db.query.projects.findFirst({ where: eq(projects.id, copy.id) });
    const projectScenes = await db.query.scenes.findMany({ where: eq(scenes.projectId, copy.id), orderBy: asc(scenes.order) });
    const projectJobs = await db.query.renderJobs.findMany({ where: eq(renderJobs.projectId, copy.id), orderBy: desc(renderJobs.createdAt), limit: 5 });
    const full = { ...project, scenes: projectScenes, renderJobs: projectJobs };
    return NextResponse.json({ project: serializeProject(full) }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message === "Proyek tidak ditemukan.") {
      return NextResponse.json({ error: message }, { status: 404 });
    }
    return apiError(error, 400);
  }
}
