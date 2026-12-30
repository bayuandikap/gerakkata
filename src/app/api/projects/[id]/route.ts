import { NextResponse } from "next/server";
import { apiError } from "../../../../lib/api/errors";
import { PROJECT_INCLUDE, serializeProject } from "../../../../lib/api/serialize";
import { db } from "../../../../lib/db";
import { projects, scenes, renderJobs } from "../../../../lib/db/schema";
import { eq, asc, desc, inArray } from "drizzle-orm";
import { removeRenderFiles } from "../../../../lib/render/files";
import { UpdateProjectSchema, updateProjectStoryboard } from "../../../../lib/storyboard/project";

export const runtime = "nodejs";

type Context = { params: Promise<{ id: string }> };

async function loadProject(id: string) {
  const project = await db.query.projects.findFirst({ where: eq(projects.id, id) });
  if (!project) return null;
  const projectScenes = await db.query.scenes.findMany({
    where: eq(scenes.projectId, id),
    orderBy: asc(scenes.order),
  });
  const projectJobs = await db.query.renderJobs.findMany({
    where: eq(renderJobs.projectId, id),
    orderBy: desc(renderJobs.createdAt),
    limit: 5,
  });
  return { ...project, scenes: projectScenes, renderJobs: projectJobs };
}

export async function GET(_request: Request, context: Context) {
  try {
    const { id } = await context.params;
    const project = await loadProject(id);
    if (!project) return NextResponse.json({ error: "Proyek tidak ditemukan." }, { status: 404 });
    return NextResponse.json({ project: serializeProject(project as any) });
  } catch (error) {
    return apiError(error, 500);
  }
}

export async function PUT(request: Request, context: Context) {
  try {
    const { id } = await context.params;
    const update = UpdateProjectSchema.parse(await request.json());
    await updateProjectStoryboard(id, update);
    const project = await loadProject(id);
    if (!project) throw new Error("Proyek tidak ditemukan.");
    return NextResponse.json({ project: serializeProject(project as any) });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message === "Proyek tidak ditemukan.") return NextResponse.json({ error: message }, { status: 404 });
    return apiError(error, 400);
  }
}

export async function DELETE(_request: Request, context: Context) {
  try {
    const { id } = await context.params;
    const project = await db.query.projects.findFirst({ where: eq(projects.id, id) });
    if (!project) return NextResponse.json({ error: "Proyek tidak ditemukan." }, { status: 404 });

    const jobs = await db.query.renderJobs.findMany({
      where: eq(renderJobs.projectId, id),
      columns: { outputPath: true, status: true },
    });
    const active = jobs.find((j: any) => j.status === "queued" || j.status === "running");
    if (active) {
      return NextResponse.json(
        { error: "Proyek sedang dirender; batalkan render atau tunggu selesai sebelum menghapus." },
        { status: 409 },
      );
    }

    await db.delete(projects).where(eq(projects.id, id));
    const removedFiles = removeRenderFiles(jobs.map((job: any) => job.outputPath));
    return NextResponse.json({ ok: true, removedFiles });
  } catch (error) {
    return apiError(error, 400);
  }
}
