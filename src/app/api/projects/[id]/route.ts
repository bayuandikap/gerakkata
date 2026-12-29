import { NextResponse } from "next/server";
import { apiError } from "../../../../lib/api/errors";
import { PROJECT_INCLUDE, serializeProject } from "../../../../lib/api/serialize";
import { prisma } from "../../../../lib/db";
import { imageFileNameFrom, removeUnreferencedImageFiles } from "../../../../lib/images/storage";
import { removeRenderFiles } from "../../../../lib/render/files";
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
    const project = await prisma.project.findUnique({
      where: { id },
      include: {
        scenes: { select: { image: true } },
        renderJobs: { select: { outputPath: true } },
      },
    });
    if (!project) return NextResponse.json({ error: "Proyek tidak ditemukan." }, { status: 404 });
    const active = await prisma.renderJob.findFirst({
      where: { projectId: id, status: { in: ["queued", "running"] } },
      select: { id: true },
    });
    if (active) {
      return NextResponse.json(
        { error: "Proyek sedang dirender; batalkan render atau tunggu selesai sebelum menghapus." },
        { status: 409 },
      );
    }
    await prisma.project.delete({ where: { id } });
    const removedFiles = removeRenderFiles(project.renderJobs.map((job) => job.outputPath));
    await removeUnreferencedImageFiles(
      project.scenes.map((scene) => imageFileNameFrom(scene.image)),
      prisma,
    ).catch(() => undefined);
    return NextResponse.json({ ok: true, removedFiles });
  } catch (error) {
    return apiError(error, 400);
  }
}
