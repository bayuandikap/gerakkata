import { NextResponse } from "next/server";
import { apiError } from "../../../../lib/api/errors";
import { PROJECT_INCLUDE, serializeProject } from "../../../../lib/api/serialize";
import { prisma } from "../../../../lib/db";
import { UpdateProjectSchema, updateProjectStoryboard } from "../../../../lib/storyboard/project";

export const runtime = "nodejs";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: Context) {
  try {
    const { id } = await context.params;
    const project = await prisma.project.findUnique({ where: { id }, include: PROJECT_INCLUDE });
    if (!project) return NextResponse.json({ error: "Proyek tidak ditemukan." }, { status: 404 });
    return NextResponse.json({ project: serializeProject(project) });
  } catch (error) {
    return apiError(error, 500);
  }
}

export async function PUT(request: Request, context: Context) {
  try {
    const { id } = await context.params;
    const update = UpdateProjectSchema.parse(await request.json());
    await updateProjectStoryboard(id, update);
    const project = await prisma.project.findUniqueOrThrow({ where: { id }, include: PROJECT_INCLUDE });
    return NextResponse.json({ project: serializeProject(project) });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message === "Proyek tidak ditemukan.") return NextResponse.json({ error: message }, { status: 404 });
    return apiError(error, 400);
  }
}

export async function DELETE(_request: Request, context: Context) {
  try {
    const { id } = await context.params;
    const active = await prisma.renderJob.findFirst({
      where: { projectId: id, status: { in: ["queued", "running"] } },
    });
    if (active) {
      return NextResponse.json({ error: "Proyek sedang dirender; tidak bisa dihapus sekarang." }, { status: 409 });
    }
    await prisma.project.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(error, 400);
  }
}
