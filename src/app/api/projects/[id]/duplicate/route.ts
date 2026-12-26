import { NextResponse } from "next/server";
import { apiError } from "../../../../../lib/api/errors";
import { PROJECT_INCLUDE, serializeProject } from "../../../../../lib/api/serialize";
import { prisma } from "../../../../../lib/db";
import { duplicateProject } from "../../../../../lib/storyboard/project";

export const runtime = "nodejs";

/** Duplicate a project's current saved storyboard into a fresh draft. */
export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const copy = await duplicateProject(id);
    const full = await prisma.project.findUniqueOrThrow({
      where: { id: copy.id },
      include: PROJECT_INCLUDE,
    });
    return NextResponse.json({ project: serializeProject(full) }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message === "Proyek tidak ditemukan.") {
      return NextResponse.json({ error: message }, { status: 404 });
    }
    return apiError(error, 400);
  }
}
